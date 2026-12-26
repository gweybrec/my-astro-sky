// Solving a photo on the phone with Seiza, through the app's Android plugin (SeizaPlugin.java), which runs the solver
// packed in the app with its star file; an app built without them has no solver. In a browser (`npm run mobile:dev`, the
// journeys), the server the app talks to runs it.

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  createFileSink,
  type CapacitorFilesystem,
} from '@myastrosky/backend-local/capacitor-blob-store';
import {
  loadServerSettings,
  pollLocalSolveJob,
  submitLocalSolveJob,
} from '@myastrosky/app-state/api';
import { reportError } from '@myastrosky/core/platform/error-hook';
import {
  readSeizaOutput,
  SEIZA_TIMEOUT_MS,
  type SeizaAnswer,
  type SeizaHints,
} from '@myastrosky/core/seiza';

export interface SeizaPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  solve(options: {
    photo: string;
    ra: string;
    dec: string;
    scales: string;
    timeoutMs: number;
  }): Promise<{ output: string }>;
}

export interface PhoneSolver {
  isAvailable(): Promise<boolean>;
  solve(photo: File, hints: SeizaHints): Promise<SeizaAnswer>;
}

const Seiza = registerPlugin<SeizaPlugin>('Seiza');

/** The bytes of a photo written to its file at a time. */
const PIECE_BYTES = 4 * 1024 * 1024;

const nativeSolver: PhoneSolver = {
  async isAvailable() {
    try {
      return (await Seiza.isAvailable()).available;
    } catch (error) {
      reportError('seiza-native.isAvailable', error);
      return false;
    }
  },

  async solve(photo, hints) {
    // The solver reads a file, and knows its format by its extension.
    const extension = /\.[^.]+$/.exec(photo.name)?.[0].toLowerCase() ?? '.jpg';
    const path = `solve-${crypto.randomUUID()}${extension}`;
    const directory = Directory.Cache;
    try {
      const sink = createFileSink(Filesystem as unknown as CapacitorFilesystem, directory, path);
      for (let at = 0; at < photo.size; at += PIECE_BYTES) {
        await sink.append(new Uint8Array(await photo.slice(at, at + PIECE_BYTES).arrayBuffer()));
      }
      await sink.close();
      const { uri } = await Filesystem.getUri({ path, directory });
      const { output } = await Seiza.solve({
        photo: uri,
        ra: String(hints.ra),
        dec: String(hints.dec),
        scales: hints.scales.join(','),
        timeoutMs: SEIZA_TIMEOUT_MS,
      });
      return readSeizaOutput(output, path);
    } finally {
      await Filesystem.deleteFile({ path, directory }).catch(() => undefined);
    }
  },
};

/** How often the server is asked whether it has finished, in a browser. */
const POLL_MS = 1000;

const serverSolver: PhoneSolver = {
  isAvailable: async () => (await loadServerSettings()).seizaIncluded,

  async solve(photo, hints) {
    const { jobId } = await submitLocalSolveJob('/api/solve-seiza', photo, hints);
    for (;;) {
      const { status, result, error } = await pollLocalSolveJob('/api/solve-seiza', jobId);
      if (status === 'success' && result?.correspondences)
        return { kind: 'solved', correspondences: result.correspondences };
      if (status === 'failed' || status === 'canceled')
        return result && !result.diagnostics
          ? { kind: 'unsolved' }
          : { kind: 'error', detail: result?.diagnostics ?? error ?? status };
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  },
};

const ownSolver = () => (Capacitor.isNativePlatform() ? nativeSolver : serverSolver);
let solver: PhoneSolver | null = null;
export const phoneSolver = (): PhoneSolver => solver ?? ownSolver();

/** Replaces the solver (tests); null puts the app's own back. */
export function setPhoneSolver(next: PhoneSolver | null): void {
  solver = next;
}
