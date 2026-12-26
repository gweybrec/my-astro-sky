// @vitest-environment node
/** server/seiza.ts: running the solver shipped with the app; the program itself is never started. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const run = vi.hoisted(() => vi.fn());
vi.mock('child_process', () => ({ execFile: vi.fn(), default: { execFile: vi.fn() } }));
vi.mock('util', async (original) => ({
  ...(await original<typeof import('util')>()),
  promisify: () => run,
}));
const dir = vi.hoisted(() => ({ solver: '' }));
vi.mock('../../server/server-paths', () => ({
  get SOLVER_DIR() {
    return dir.solver;
  },
}));

dir.solver = fs.mkdtempSync(path.join(os.tmpdir(), 'seiza-test-'));
const { isSeizaIncluded, solveWithSeiza } = await import('../../server/seiza');
const program = path.join(
  dir.solver,
  process.platform === 'win32' ? 'seiza-solver.exe' : 'seiza-solver',
);
const stars = path.join(dir.solver, 'gaia-stars.bin');
const hints = { ra: 83.6, dec: 22, scales: [1, 2] };
const SOLVED =
  'solved=1\nwidth=1000\nheight=800\ncrpix1=500\ncrpix2=400\ncrval1=83.6\ncrval2=22\n' +
  'cd1_1=-0.0003\ncd1_2=0\ncd2_1=0\ncd2_2=-0.0003\n';

const upload = () => {
  const file = path.join(dir.solver, 'upload.part');
  fs.writeFileSync(file, 'photo');
  return file;
};
const solve = (signal?: AbortSignal) => solveWithSeiza(upload(), '.jpg', hints, 'en', signal);

describe('solveWithSeiza', () => {
  beforeEach(() => {
    run.mockReset();
    fs.writeFileSync(program, '');
    fs.writeFileSync(stars, '');
  });
  afterAll(() => fs.rmSync(dir.solver, { recursive: true, force: true }));

  it('is not included when the program or its star file is missing, and then runs nothing', async () => {
    expect(isSeizaIncluded()).toBe(true);
    fs.rmSync(stars);
    expect(isSeizaIncluded()).toBe(false);
    expect((await solve()).success).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('gives the photo and the hints, and removes its temporary folder', async () => {
    let photo = '';
    run.mockImplementation(async (cmd: string, args: string[]) => {
      photo = args[0];
      expect(cmd).toBe(program);
      expect(fs.readFileSync(photo, 'utf8')).toBe('photo');
      expect([args[1], ...args.slice(3)]).toEqual([stars, '83.6', '22', '1,2']);
      return { stdout: SOLVED };
    });
    const result = await solve();
    expect(result.success).toBe(true);
    expect(result.correspondences!.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.dirname(photo))).toBe(false);
  });

  it('keeps why the program stopped, but not for a photo it did not find', async () => {
    run.mockResolvedValue({ stdout: 'solved=0\nerror=no match\n' });
    const notFound = await solve();
    expect(notFound.success).toBe(false);
    expect(notFound.diagnostics).toBeUndefined();
    run.mockRejectedValue(Object.assign(new Error('exit 1'), { stdout: 'error=bad header\n' }));
    expect(await solve()).toMatchObject({ success: false, diagnostics: 'bad header' });
  });

  it('says so when the solve is cancelled', async () => {
    const abort = new AbortController();
    run.mockImplementation(async () => {
      abort.abort();
      throw new Error('aborted');
    });
    await expect(solve(abort.signal)).rejects.toMatchObject({ code: 'SOLVE_CANCELED' });
  });
});
