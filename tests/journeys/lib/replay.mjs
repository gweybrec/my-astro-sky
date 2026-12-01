// Recorded answers for the outside services a scenario needs (astrometry.net, SkyBoT, TNS, MPC, GitHub, elevation…),
// so that a journey never reaches the network and every run sees the same answers.
//
// A rules file is JSON: { "rules": [ rule, … ] }, read in order, the first match answers. A rule:
//   name       for the log
//   method     "GET" | "POST" (any when left out)
//   url        the start of the address ("https://nova.astrometry.net/api/login"), or
//   urlRegex   a regular expression on the whole address
//   bodyIncludes  a text the request's body must contain (a text body only)
//   responses  [ answer, … ]: the first call gets the first answer, the next the next one; the last one repeats
// An answer: { status = 200, headers = {}, and one of json | text | file | terrarium } (`file` is relative to the rules
// file; its bytes are sent as they are; `terrarium` is an elevation tile made here, see terrariumTile). `"offline":
// true` instead answers as if the network were down.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/**
 * A 256 × 256 elevation tile in the Terrarium encoding (elevation = R × 256 + G + B / 256 − 32768), as the AWS
 * elevation tiles serve: `{ elevationM, slopeM }` is the height at the tile's top edge and how much it rises to its
 * bottom edge (southwards), so every tile repeats one slope and the horizon has a shape. Made here: no picture file.
 */
export function terrariumTile({ elevationM = 140, slopeM = 0 } = {}) {
  const size = 256;
  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const e = elevationM + (slopeM * y) / (size - 1) + 32768;
    const r = Math.floor(e / 256);
    const g = Math.floor(e) % 256;
    const b = Math.round((e - Math.floor(e)) * 256) % 256;
    const row = y * (1 + size * 3);
    for (let x = 0; x < size; x++) raw.set([r, g, b], row + 1 + x * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', zlib.deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

/**
 * Reads one or more rules files (an array, or one string with the paths separated by the system's path list
 * separator, `;` on Windows) and returns one matcher over all their rules, in that order.
 */
export function loadReplay(rulesPaths) {
  const list = Array.isArray(rulesPaths)
    ? rulesPaths
    : rulesPaths.split(path.delimiter).filter(Boolean);
  const rules = list.flatMap((rulesPath) => {
    const parsed = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    // A file named by a rule is relative to the rules file that holds it.
    return (parsed.rules ?? []).map((rule) => ({ ...rule, dir: path.dirname(rulesPath) }));
  });
  return createReplay(rules, (file, rule) => fs.readFileSync(path.resolve(rule.dir ?? '.', file)));
}

/**
 * The matcher: `answer({ method, url, body })` returns `{ rule, status, headers, body }` (body a Uint8Array), or
 * `{ rule, offline: true }`, or `null` when no rule matches. `readFile(relativePath, rule)` gives a file's bytes.
 */
export function createReplay(rules, readFile) {
  const calls = rules.map(() => 0);
  const compiled = rules.map((rule) => {
    if (!Array.isArray(rule.responses) || rule.responses.length === 0)
      throw new Error(`replay rule "${rule.name ?? rule.url}" has no responses`);
    return { ...rule, regex: rule.urlRegex ? new RegExp(rule.urlRegex) : null };
  });

  function matches(rule, request) {
    if (rule.method && rule.method !== request.method) return false;
    if (rule.regex ? !rule.regex.test(request.url) : !request.url.startsWith(rule.url ?? '\0'))
      return false;
    if (rule.bodyIncludes !== undefined) {
      if (typeof request.body !== 'string' || !request.body.includes(rule.bodyIncludes))
        return false;
    }
    return true;
  }

  function answer(request) {
    const index = compiled.findIndex((rule) => matches(rule, request));
    if (index === -1) return null;
    const rule = compiled[index];
    const response = rule.responses[Math.min(calls[index], rule.responses.length - 1)];
    calls[index] += 1;
    const name = rule.name ?? rule.url ?? rule.urlRegex;
    if (response.offline) return { rule: name, offline: true };
    const headers = { ...(response.headers ?? {}) };
    let body;
    if (response.json !== undefined) {
      body = new TextEncoder().encode(JSON.stringify(response.json));
      headers['content-type'] ??= 'application/json';
    } else if (response.text !== undefined) {
      body = new TextEncoder().encode(response.text);
      headers['content-type'] ??= 'text/plain; charset=utf-8';
    } else if (response.file !== undefined) {
      body = new Uint8Array(readFile(response.file, rule));
    } else if (response.terrarium !== undefined) {
      body = terrariumTile(response.terrarium);
      headers['content-type'] ??= 'image/png';
    } else {
      body = new Uint8Array(0);
    }
    return { rule: name, status: response.status ?? 200, headers, body };
  }

  return {
    answer,
    calls: () => compiled.map((rule, i) => ({ name: rule.name ?? rule.url, calls: calls[i] })),
  };
}
