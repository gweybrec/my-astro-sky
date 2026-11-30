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
// An answer: { status = 200, headers = {}, and one of json | text | file } (`file` is relative to the rules file;
// its bytes are sent as they are). `"offline": true` instead answers as if the network were down.
import fs from 'node:fs';
import path from 'node:path';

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
