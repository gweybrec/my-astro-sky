import { describe, it, expect, vi } from 'vitest';
import { probeAstap, probeSolveField, probeDataDir } from '../../server/probe-utils';
import type { ExecAsync, ReadDir } from '../../server/probe-utils';
import fs from 'fs';
import os from 'os';
import path from 'path';

// ─── probeAstap ───────────────────────────────────────────────────────────────

describe('probeAstap', () => {
  it('returns ok with first 2 lines of output on rc=0', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({
      stdout:
        'ASTAP astrometric solver version CLI-2026.02.09\n(C) 2018, 2025 by Han Kleijn.\nExtra line that should be discarded.\n',
      stderr: '',
    });
    const result = await probeAstap('/opt/astap/astap_cli', false, exec);
    expect(result).toEqual({
      ok: true,
      output: 'ASTAP astrometric solver version CLI-2026.02.09\n(C) 2018, 2025 by Han Kleijn.',
    });
  });

  it('handles output with exactly 1 line gracefully', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: 'ASTAP v1\n', stderr: '' });
    const result = await probeAstap('/opt/astap/astap_cli', false, exec);
    expect(result).toMatchObject({ ok: true, output: 'ASTAP v1' });
  });

  it('calls exec with the bare path and no args (non-WSL)', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: 'ASTAP v1', stderr: '' });
    await probeAstap('/usr/bin/astap_cli', false, exec);
    expect(exec).toHaveBeenCalledWith('/usr/bin/astap_cli', [], { timeout: 5_000 });
  });

  it('wraps the command with wsl when useWSL=true', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: 'ASTAP v1', stderr: '' });
    await probeAstap('/opt/astap/astap_cli', true, exec);
    expect(exec).toHaveBeenCalledWith('wsl', ['/opt/astap/astap_cli'], { timeout: 5_000 });
  });

  it('returns error with code and output when exec rejects (rc!=0)', async () => {
    const err = Object.assign(new Error('process exited with code 1'), {
      code: 1,
      stdout: '',
      stderr: 'Segmentation fault',
    });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeAstap('/opt/astap/astap_cli', false, exec);
    expect(result).toEqual({ ok: false, code: 1, stdout: '', stderr: 'Segmentation fault' });
  });

  it('returns code=-1 on ENOENT', async () => {
    const err = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeAstap('/missing/astap_cli', false, exec);
    expect(result).toMatchObject({ ok: false, code: -1 });
  });

  it('returns error without calling exec when path is empty', async () => {
    const exec = vi.fn<ExecAsync>();
    const result = await probeAstap('', false, exec);
    expect(result).toEqual({ ok: false, code: -1, stdout: '', stderr: '' });
    expect(exec).not.toHaveBeenCalled();
  });

  it('returns error without calling exec when path is whitespace only', async () => {
    const exec = vi.fn<ExecAsync>();
    const result = await probeAstap('   ', false, exec);
    expect(result.ok).toBe(false);
    expect(exec).not.toHaveBeenCalled();
  });
});

// ─── probeSolveField ──────────────────────────────────────────────────────────

describe('probeSolveField', () => {
  it('returns ok with version on rc=0', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: '0.89\n', stderr: '' });
    const result = await probeSolveField('/usr/bin/solve-field', false, exec);
    expect(result).toEqual({ ok: true, version: '0.89' });
  });

  it('calls exec with --version arg (non-WSL)', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: '0.89', stderr: '' });
    await probeSolveField('/usr/bin/solve-field', false, exec);
    expect(exec).toHaveBeenCalledWith('/usr/bin/solve-field', ['--version'], { timeout: 5_000 });
  });

  it('wraps the command with wsl when useWSL=true', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: '0.89', stderr: '' });
    await probeSolveField('/usr/bin/solve-field', true, exec);
    expect(exec).toHaveBeenCalledWith('wsl', ['/usr/bin/solve-field', '--version'], {
      timeout: 5_000,
    });
  });

  it('returns error when exec rejects (binary not found)', async () => {
    const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT', stdout: '', stderr: '' });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeSolveField('/usr/bin/solve-field', false, exec);
    expect(result).toMatchObject({ ok: false, code: -1 });
  });

  it('returns error with stdout/stderr when rc!=0', async () => {
    const err = Object.assign(new Error('exited 1'), {
      code: 1,
      stdout: 'usage: solve-field ...',
      stderr: 'error: bad arg',
    });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeSolveField('/usr/bin/solve-field', false, exec);
    expect(result).toEqual({
      ok: false,
      code: 1,
      stdout: 'usage: solve-field ...',
      stderr: 'error: bad arg',
    });
  });

  it('returns error without calling exec when path is empty', async () => {
    const exec = vi.fn<ExecAsync>();
    const result = await probeSolveField('', false, exec);
    expect(result.ok).toBe(false);
    expect(exec).not.toHaveBeenCalled();
  });
});

// ─── probeDataDir ─────────────────────────────────────────────────────────────

describe('probeDataDir', () => {
  const noReadDir = vi.fn<ReadDir>();

  it('reads the folder directly without WSL, running no program', async () => {
    const exec = vi.fn<ExecAsync>();
    const readDir = vi.fn<ReadDir>().mockResolvedValue(['index-4200.fits', 'index-4201.fits']);
    const result = await probeDataDir('C:\\astro" & calc', false, exec, readDir);
    expect(readDir).toHaveBeenCalledWith('C:\\astro" & calc');
    expect(exec).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, output: 'index-4200.fits\nindex-4201.fits\n' });
  });

  it('lists a real folder', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-dir-'));
    try {
      fs.writeFileSync(path.join(dir, 'index-4200.fits'), '');
      const result = await probeDataDir(dir, false, vi.fn<ExecAsync>(), (d) =>
        fs.promises.readdir(d),
      );
      expect(result).toEqual({ ok: true, output: 'index-4200.fits\n' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns code=-1 for a missing folder', async () => {
    const result = await probeDataDir(
      path.join(os.tmpdir(), 'no-such-probe-dir-' + Date.now()),
      false,
      vi.fn<ExecAsync>(),
      (d) => fs.promises.readdir(d),
    );
    expect(result).toMatchObject({ ok: false, code: -1 });
  });

  it('returns code=1 with the message when the folder cannot be read', async () => {
    const readDir = vi
      .fn<ReadDir>()
      .mockRejectedValue(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }));
    const result = await probeDataDir('/root', false, vi.fn<ExecAsync>(), readDir);
    expect(result).toEqual({ ok: false, code: 1, output: 'EACCES: permission denied' });
  });

  it('calls wsl ls -1 with useWSL=true', async () => {
    const exec = vi.fn<ExecAsync>().mockResolvedValue({ stdout: 'index-4200.fits\n', stderr: '' });
    const result = await probeDataDir('/mnt/d/astro', true, exec, noReadDir);
    expect(exec).toHaveBeenCalledWith('wsl', ['ls', '-1', '/mnt/d/astro'], { timeout: 5_000 });
    expect(noReadDir).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, output: 'index-4200.fits\n' });
  });

  it('returns error with combined output on rc!=0 (WSL)', async () => {
    const err = Object.assign(new Error('ls failed'), {
      code: 1,
      stdout: '',
      stderr: 'ls: /missing: No such file or directory',
    });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeDataDir('/missing', true, exec, noReadDir);
    expect(result).toMatchObject({ ok: false, code: 1 });
    expect((result as any).output).toContain('No such file or directory');
  });

  it('returns error with code=-1 on ENOENT (WSL not installed)', async () => {
    const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    const exec = vi.fn<ExecAsync>().mockRejectedValue(err);
    const result = await probeDataDir('/some/dir', true, exec, noReadDir);
    expect(result).toMatchObject({ ok: false, code: -1 });
  });

  it('returns error without reading anything when dir is empty', async () => {
    const exec = vi.fn<ExecAsync>();
    const readDir = vi.fn<ReadDir>();
    const result = await probeDataDir('', false, exec, readDir);
    expect(result.ok).toBe(false);
    expect(exec).not.toHaveBeenCalled();
    expect(readDir).not.toHaveBeenCalled();
  });
});
