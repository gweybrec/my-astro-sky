import { execFile } from 'child_process';
import { promisify } from 'util';
import { promises as fsp, existsSync } from 'fs';
import os from 'os';
import path from 'path';
import {
  readSeizaOutput,
  seizaArgs,
  SEIZA_TIMEOUT_MS,
  type SeizaHints,
} from '@myastrosky/core/seiza';
import type { PlateSolveResult } from '@myastrosky/core/types';
import { SOLVER_DIR } from './server-paths.js';
import { placeSolverInput } from './solver-input.js';
import { msg } from './messages.js';
import type { ServerLang } from './messages.js';

const execFileAsync = promisify(execFile);

const PROGRAM = path.join(
  SOLVER_DIR,
  process.platform === 'win32' ? 'seiza-solver.exe' : 'seiza-solver',
);
const STARS = path.join(SOLVER_DIR, 'gaia-stars.bin');

/** Whether this copy of the app has the solver and its star file: only the published installers do (docs/dev/distribution.md). */
export function isSeizaIncluded(): boolean {
  return existsSync(PROGRAM) && existsSync(STARS);
}

/**
 * Solves the picture at `inputPath` (an upload on disk, moved into a temporary folder; `ext` is its real extension).
 * Its reference points are in the pixels of the photo as shown: Seiza applies the orientation of a JPEG itself.
 */
export async function solveWithSeiza(
  inputPath: string,
  ext: string,
  hints: SeizaHints,
  lang: ServerLang,
  signal?: AbortSignal,
): Promise<PlateSolveResult> {
  if (!isSeizaIncluded()) return { success: false, error: msg.seiza.notIncluded(lang) };
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'seiza-'));
  try {
    const photo = path.join(temp, `input${ext}`);
    await placeSolverInput(inputPath, photo);
    let output: string;
    try {
      const run = await execFileAsync(PROGRAM, seizaArgs(photo, STARS, temp, hints), {
        timeout: SEIZA_TIMEOUT_MS,
        windowsHide: true,
        signal,
      });
      output = run.stdout;
    } catch (err) {
      if (signal?.aborted) {
        throw Object.assign(new Error('SOLVE_CANCELED'), { code: 'SOLVE_CANCELED' });
      }
      // It prints why before it stops with an error.
      output = (err as { stdout?: string }).stdout || `error=${(err as Error).message}`;
    }
    const answer = readSeizaOutput(output, photo);
    if (answer.kind === 'solved') {
      return { success: true, correspondences: answer.correspondences };
    }
    return answer.kind === 'unsolved'
      ? { success: false, error: msg.seiza.noSolution(lang) }
      : { success: false, error: msg.seiza.failed(lang), diagnostics: answer.detail };
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
}
