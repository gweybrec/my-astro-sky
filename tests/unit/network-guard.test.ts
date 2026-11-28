// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  createHostCheck,
  hostCheckEnabled,
  hostName,
  isAllowedHost,
  isLocalCaller,
  isLoopbackAddress,
  parseAllowedHosts,
  requireLocalCaller,
} from '../../server/network-guard';

const NONE = new Set<string>();

function fakeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    contentType: '',
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    type(t: string) {
      res.contentType = t;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('hostName', () => {
  it('drops the port, the IPv6 brackets and the case', () => {
    expect(hostName('LocalHost:3001')).toBe('localhost');
    expect(hostName('[::1]:3001')).toBe('::1');
    expect(hostName('192.168.1.5')).toBe('192.168.1.5');
    expect(hostName(' sky.example.org ')).toBe('sky.example.org');
  });
});

describe('parseAllowedHosts', () => {
  it('splits, trims, lower-cases and drops ports and empty entries', () => {
    expect([...parseAllowedHosts(' Sky.Example.org, club.lan:3001 ,,')]).toEqual([
      'sky.example.org',
      'club.lan',
    ]);
    expect(parseAllowedHosts(undefined).size).toBe(0);
  });
});

describe('isAllowedHost', () => {
  it('accepts this computer under any port', () => {
    for (const h of ['localhost:3001', '127.0.0.1:5173', '[::1]:3001', 'app.localhost']) {
      expect(isAllowedHost(h, NONE)).toBe(true);
    }
  });

  it('accepts an IP address (a DNS-rebinding page cannot send one)', () => {
    expect(isAllowedHost('192.168.1.5:3002', NONE)).toBe(true);
    expect(isAllowedHost('[fe80::1]:3002', NONE)).toBe(true);
  });

  it('refuses another name unless it is listed', () => {
    expect(isAllowedHost('evil.example:3001', NONE)).toBe(false);
    expect(isAllowedHost('localhost.evil.example', NONE)).toBe(false);
    expect(isAllowedHost('sky.example.org', parseAllowedHosts('sky.example.org'))).toBe(true);
  });

  it('refuses a request without a Host header', () => {
    expect(isAllowedHost(undefined, NONE)).toBe(false);
  });
});

describe('hostCheckEnabled', () => {
  it('always runs in the desktop app and in development', () => {
    expect(hostCheckEnabled({ NODE_ENV: 'production' }, true)).toBe(true);
    expect(hostCheckEnabled({}, false)).toBe(true);
  });

  it('runs in production only once ALLOWED_HOSTS lists a name', () => {
    expect(hostCheckEnabled({ NODE_ENV: 'production' }, false)).toBe(false);
    expect(hostCheckEnabled({ NODE_ENV: 'production', ALLOWED_HOSTS: 'sky.org' }, false)).toBe(
      true,
    );
  });
});

describe('createHostCheck', () => {
  const run = (host: string | undefined, path: string, enabled = true) => {
    const req = { headers: { host }, path } as unknown as Request;
    const res = fakeRes();
    const next = vi.fn();
    createHostCheck({ enabled, allowed: NONE })(req, res as unknown as Response, next);
    return { res, next };
  };

  it('lets an allowed host through', () => {
    const { res, next } = run('localhost:3001', '/api/photos');
    expect(next).toHaveBeenCalled();
    expect(res.body).toBeUndefined();
  });

  it('answers an API request from another name with 403 HOST_NOT_ALLOWED', () => {
    const { res, next } = run('evil.example', '/api/photos');
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ code: 'HOST_NOT_ALLOWED' });
  });

  it('answers a page request with plain text', () => {
    const { res } = run('evil.example', '/');
    expect(res.statusCode).toBe(403);
    expect(res.contentType).toBe('text/plain');
  });

  it('lets everything through when disabled', () => {
    expect(run('evil.example', '/api/photos', false).next).toHaveBeenCalled();
  });
});

describe('isLoopbackAddress', () => {
  it('knows this computer in IPv4, IPv6 and mapped form', () => {
    for (const a of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) {
      expect(isLoopbackAddress(a)).toBe(true);
    }
  });

  it('refuses any other address', () => {
    for (const a of ['192.168.1.5', '::ffff:10.0.0.2', 'fe80::1', '', undefined]) {
      expect(isLoopbackAddress(a)).toBe(false);
    }
  });
});

describe('isLocalCaller / requireLocalCaller', () => {
  const req = (ip: string, headers: Record<string, string> = {}, trustProxy = false) =>
    ({
      ip,
      socket: { remoteAddress: ip },
      headers,
      app: { get: (name: string) => (name === 'trust proxy' ? trustProxy : undefined) },
    }) as unknown as Request;
  const server = { isElectron: false, allowRemote: false };

  it('accepts this computer and refuses another one', () => {
    expect(isLocalCaller(req('127.0.0.1'), server)).toBe(true);
    expect(isLocalCaller(req('192.168.1.5'), server)).toBe(false);
  });

  it('refuses a forwarded request from an untrusted proxy on this computer', () => {
    expect(isLocalCaller(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.9' }), server)).toBe(
      false,
    );
    expect(isLocalCaller(req('127.0.0.1', { forwarded: 'for=203.0.113.9' }), server)).toBe(false);
  });

  it('trusts the address a trusted proxy names', () => {
    const viaProxy = { 'x-forwarded-for': '127.0.0.1' };
    expect(isLocalCaller(req('127.0.0.1', viaProxy, true), server)).toBe(true);
    expect(isLocalCaller(req('203.0.113.9', viaProxy, true), server)).toBe(false);
  });

  it('accepts anyone in the desktop app or when the server allows remote callers', () => {
    expect(isLocalCaller(req('192.168.1.5'), { ...server, isElectron: true })).toBe(true);
    expect(isLocalCaller(req('192.168.1.5'), { ...server, allowRemote: true })).toBe(true);
  });

  it('answers a remote caller with 403 REMOTE_SOLVER_SETTINGS_REFUSED', () => {
    const res = fakeRes();
    const next = vi.fn();
    requireLocalCaller(server)(req('10.0.0.2'), res as unknown as Response, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ code: 'REMOTE_SOLVER_SETTINGS_REFUSED' });
  });
});
