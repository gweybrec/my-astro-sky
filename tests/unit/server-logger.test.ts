import { describe, it, expect, vi, beforeEach } from 'vitest';

// Reset the module between tests so each test gets a fresh logger state.
// vi.isolateModules is used to prevent the singleton from leaking across tests.

describe('server/logger', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('calls the installed logger function with the given category and error', async () => {
    const { installLogger, logServerError } = await import('../../server/logger');
    const stub = vi.fn();
    installLogger(stub);

    const err = new Error('db connection failed');
    logServerError('server_unhandled_error', err, { route: '/api/photos' });

    expect(stub).toHaveBeenCalledOnce();
    expect(stub).toHaveBeenCalledWith(
      'server_unhandled_error',
      err,
      { route: '/api/photos' },
      { code: 'INTERNAL_ERROR', ref: expect.stringMatching(/^[0-9A-Z]{4}$/) },
    );
  });

  it('passes context as undefined when not provided', async () => {
    const { installLogger, logServerError } = await import('../../server/logger');
    const stub = vi.fn();
    installLogger(stub);

    const err = new Error('oops');
    logServerError('some_category', err);

    expect(stub).toHaveBeenCalledWith('some_category', err, undefined, expect.anything());
  });

  it('returns the ticket it logged, and never throws when the logger does', async () => {
    const { installLogger, logServerError } = await import('../../server/logger');
    installLogger(() => {
      throw new Error('disk full');
    });
    const ticket = logServerError('cat', new Error('x'));
    expect(ticket.code).toBe('INTERNAL_ERROR');
    expect(ticket.ref).toMatch(/^[0-9A-Z]{4}$/);
  });

  it('falls back to console.error when no logger has been installed', async () => {
    const { logServerError } = await import('../../server/logger');
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logServerError('fallback_category', new Error('fallback'));

    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("writes no folder or file name of the user to the console, nor in the error's causes", async () => {
    const { logServerError } = await import('../../server/logger');
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cause = new Error(
      "EACCES: permission denied, mkdir '/home/jean/Astro photos/Nuit d'été'",
    );
    const err = new Error("ENOENT: open '/srv/uploads/Ciel de Paul.myastrosky'", { cause });

    logServerError('import_failed', err, { detail: 'read /data/M31 final.fits' });

    const text = consoleSpy.mock.calls.flat().join('\n');
    for (const word of ['jean', 'Astro', 'Nuit', 'été', 'Ciel', 'Paul', 'M31', 'final'])
      expect(text).not.toContain(word);
    expect(text).toContain("ENOENT: open '[file].myastrosky'");
    expect(text).toContain("mkdir '[path]'");
    expect(text).toContain('read [file].fits');
    consoleSpy.mockRestore();
  });

  it('uses the most recently installed logger when installLogger is called multiple times', async () => {
    const { installLogger, logServerError } = await import('../../server/logger');
    const first = vi.fn();
    const second = vi.fn();
    installLogger(first);
    installLogger(second);

    logServerError('cat', new Error('x'));

    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
