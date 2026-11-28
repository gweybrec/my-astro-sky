import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import {
  DEFAULT_SERVER_PORT,
  DESKTOP_APP_PORT,
  listenOn,
  LOOPBACK_HOST,
  resolveServerHost,
  resolveServerPort,
} from '../../server/ports';

describe('resolveServerPort', () => {
  it('defaults to the development port, not the desktop app port', () => {
    expect(resolveServerPort({}, false)).toBe(DEFAULT_SERVER_PORT);
    expect(DEFAULT_SERVER_PORT).not.toBe(DESKTOP_APP_PORT);
  });

  it('refuses the desktop app port to a development server', () => {
    expect(() => resolveServerPort({ PORT: String(DESKTOP_APP_PORT) }, false)).toThrow(
      /reserved for the installed MyAstroSky app/,
    );
  });

  it('gives the desktop app port to the desktop app and to a production deployment', () => {
    expect(resolveServerPort({ PORT: String(DESKTOP_APP_PORT) }, true)).toBe(DESKTOP_APP_PORT);
    expect(
      resolveServerPort({ PORT: String(DESKTOP_APP_PORT), NODE_ENV: 'production' }, false),
    ).toBe(DESKTOP_APP_PORT);
  });

  it('takes another port as given and rejects a malformed one', () => {
    expect(resolveServerPort({ PORT: '4000' }, false)).toBe(4000);
    expect(() => resolveServerPort({ PORT: 'abc' }, false)).toThrow(/whole number/);
    expect(() => resolveServerPort({ PORT: '70000' }, false)).toThrow(/whole number/);
  });
});

describe('resolveServerHost', () => {
  it('keeps the desktop app on this computer, whatever HOST says', () => {
    expect(resolveServerHost({ HOST: '0.0.0.0', NODE_ENV: 'production' }, true)).toBe(
      LOOPBACK_HOST,
    );
  });

  it('keeps a development server on this computer unless HOST says otherwise', () => {
    expect(resolveServerHost({}, false)).toBe(LOOPBACK_HOST);
    expect(resolveServerHost({ HOST: ' 0.0.0.0 ' }, false)).toBe('0.0.0.0');
  });

  it('listens on every address in a production deployment (Docker) unless HOST says otherwise', () => {
    expect(resolveServerHost({ NODE_ENV: 'production' }, false)).toBe('0.0.0.0');
    expect(resolveServerHost({ NODE_ENV: 'production', HOST: '127.0.0.1' }, false)).toBe(
      '127.0.0.1',
    );
  });
});

describe('listenOn', () => {
  const servers: http.Server[] = [];
  const app = {
    listen: (port: number, host: string) => http.createServer().listen(port, host),
  };

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
  });

  it('resolves once listening', async () => {
    const server = await listenOn(app, 0, LOOPBACK_HOST);
    servers.push(server);
    expect(server.listening).toBe(true);
    expect((server.address() as { address: string }).address).toBe(LOOPBACK_HOST);
  });

  it('rejects when another server already holds the port, instead of carrying on', async () => {
    const first = await listenOn(app, 0, LOOPBACK_HOST);
    servers.push(first);
    const { port } = first.address() as { port: number };
    await expect(listenOn(app, port, LOOPBACK_HOST)).rejects.toThrow(
      `Port ${port} is already used`,
    );
  });
});
