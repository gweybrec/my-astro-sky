import net from 'node:net';
import type { Request, RequestHandler } from 'express';

/**
 * Who may talk to this server. No route asks for a login, so two checks stand in for one:
 * - the `Host` header must name this computer, an IP address, or a name in `ALLOWED_HOSTS`. A web
 *   page that points its own domain name at this computer (DNS rebinding) sends that domain name,
 *   so it is refused;
 * - what runs a program or chooses which one a solve runs (the solver probes and paths) answers
 *   callers on this computer only.
 */

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1']);

/** The host name of a `Host` header, lower-cased, without its port or IPv6 brackets. */
export function hostName(header: string): string {
  const value = header.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value : value.slice(1, end);
  }
  const colon = value.indexOf(':');
  return colon === -1 ? value : value.slice(0, colon);
}

/** The names listed in `ALLOWED_HOSTS` (comma-separated), lower-cased. */
export function parseAllowedHosts(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((name) => hostName(name))
      .filter(Boolean),
  );
}

/** Whether a `Host` header may reach this server: this computer, any IP address, or an allowed name. */
export function isAllowedHost(header: string | undefined, allowed: ReadonlySet<string>): boolean {
  if (!header) return false;
  const name = hostName(header);
  if (LOOPBACK_NAMES.has(name) || name.endsWith('.localhost')) return true;
  // A DNS-rebinding page always uses a domain name; an address typed by the user cannot be one.
  if (net.isIP(name)) return true;
  return allowed.has(name);
}

/** Whether a socket's address is this computer (IPv4, IPv6, or IPv4 mapped into IPv6). */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const ip = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  return ip === '::1' || (net.isIPv4(ip) && ip.startsWith('127.'));
}

export interface HostCheckOptions {
  /** False skips the check (a production deployment with no `ALLOWED_HOSTS`, for compatibility). */
  enabled: boolean;
  allowed: ReadonlySet<string>;
}

/** Whether the Host check runs: always, except in a production deployment that lists no names. */
export function hostCheckEnabled(
  env: { NODE_ENV?: string; ALLOWED_HOSTS?: string },
  isElectron: boolean,
): boolean {
  if (isElectron) return true;
  return env.NODE_ENV !== 'production' || parseAllowedHosts(env.ALLOWED_HOSTS).size > 0;
}

/** Refuses, with 403 `HOST_NOT_ALLOWED`, a request whose `Host` header is not allowed. */
export function createHostCheck(options: HostCheckOptions): RequestHandler {
  return (req, res, next) => {
    if (!options.enabled || isAllowedHost(req.headers.host, options.allowed)) {
      next();
      return;
    }
    const message =
      `Host "${hostName(req.headers.host ?? '')}" is not allowed. ` +
      'Add it to ALLOWED_HOSTS to reach this server under that name.';
    if (req.path.startsWith('/api/')) {
      res.status(403).json({ error: message, code: 'HOST_NOT_ALLOWED' });
    } else {
      res.status(403).type('text/plain').send(message);
    }
  };
}

export interface LocalCallerOptions {
  /** The desktop app listens on this computer only, so every caller is local. */
  isElectron: boolean;
  /** `ALLOW_REMOTE_SOLVER_SETTINGS=1`: a self-hosted server whose admin works from another machine. */
  allowRemote: boolean;
}

/** Whether a request may run or choose a program: it comes from this computer, or the server allows it. */
export function isLocalCaller(
  req: Pick<Request, 'ip' | 'socket' | 'headers' | 'app'>,
  options: LocalCallerOptions,
): boolean {
  if (options.isElectron || options.allowRemote) return true;
  // A browser on this computer sends no forwarding header; a reverse proxy on this computer does,
  // and without TRUST_PROXY its every visitor would look local.
  const forwarded = !!(req.headers?.['x-forwarded-for'] || req.headers?.forwarded);
  if (forwarded && !req.app?.get('trust proxy')) return false;
  // `req.ip` is the client behind a trusted reverse proxy (TRUST_PROXY), else the socket's address.
  return isLoopbackAddress(req.ip ?? req.socket.remoteAddress);
}

/** The 403 body for a request that may only come from this computer. */
export const REMOTE_REFUSED_BODY = {
  error:
    'Only a browser on the computer that runs this server may test or change the solver programs ' +
    '(set ALLOW_REMOTE_SOLVER_SETTINGS=1 to allow it).',
  code: 'REMOTE_SOLVER_SETTINGS_REFUSED',
} as const;

/** Refuses, with 403 `REMOTE_SOLVER_SETTINGS_REFUSED`, a request that does not come from this computer. */
export function requireLocalCaller(options: LocalCallerOptions): RequestHandler {
  return (req, res, next) => {
    if (isLocalCaller(req, options)) {
      next();
      return;
    }
    res.status(403).json(REMOTE_REFUSED_BODY);
  };
}
