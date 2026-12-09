// Stop hook: a background command still running needs a 30-minute status check, and the user is told it is on.
//
// The user's rule: "During a long run give me a short progress status about every 30 minutes, so the conversation's
// cache does not expire: watch it with a Monitor that prints the progress every ~25-30 minutes." A status only helps
// as a message in the conversation: a Monitor wakes Claude at its events and at its expiry (at most 30 minutes), so
// Claude posts the status then. A long run is one that can exceed the 10-minute foreground limit (whole journeys, a
// commit whose hook replays them); a check that ends sooner (verify, tests, lint, a build) runs in the foreground
// (short-run-foreground-guard.js refuses it in the background).
//
// Here, a "long run" is ANY command Claude started in the background (Bash or PowerShell with run_in_background) whose
// "finished" notice has not arrived: no list of commands, no guess about how long it takes. When Claude stops:
//
//   1. a background command is running and no Monitor is running → BLOCKED: set up the 30-minute check;
//   2. a Monitor was started since the user's last message, and the reply does not say so ("30 min" / "30-minute"
//      in the final text) → BLOCKED: tell the user the 30-minute check is on;
//   3. nothing in the background → nothing asked.
//
// It reads the conversation's record (transcript_path of the Stop payload, JSON lines). Starts: a tool_use with
// run_in_background (Bash/PowerShell) or named Monitor, and its tool_result naming the task ID ("…in background with
// ID: <id>." / "Monitor started (task <id>, …"). Ends: a <task-notification> for that ID whose <status> is not
// "running", a TaskStop of that ID, a Monitor past its timeout_ms, or a background command older than 12 hours.
//
// Blocking convention for a Stop hook: exit 2 with the reason on stderr. FAIL-OPEN: any unexpected error → exit 0.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const STALE_MS = 12 * 60 * 60 * 1000;
const TOLD_RE = /30[\s-]?min/i;

/** Text of a record's message content (string, or the text blocks of an array). */
function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text')
    .map((b) => b.text)
    .join('\n');
}

/** Whether a user record is a message the user typed (not a tool result or a background notice). */
function isUserTyped(rec) {
  if (rec.type !== 'user' || !rec.message) return false;
  const c = rec.message.content;
  if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) return false;
  const text = textOf(c).trim();
  return text !== '' && !text.startsWith('<task-notification>');
}

export function check(records, now = Date.now()) {
  const starts = new Map(); // tool_use id → { kind, at, timeoutMs }
  const tasks = new Map(); // task id → { kind, at, timeoutMs, ended }
  let lastUserIdx = -1;
  let lastText = '';

  records.forEach((rec, i) => {
    const at = Date.parse(rec.timestamp) || now;
    if (isUserTyped(rec)) lastUserIdx = i;
    const content = rec.message && rec.message.content;
    if (rec.type === 'assistant' && Array.isArray(content)) {
      const text = textOf(content);
      if (text.trim()) lastText = text;
      for (const b of content) {
        if (!b || b.type !== 'tool_use') continue;
        if (b.name === 'Monitor') {
          starts.set(b.id, {
            kind: 'monitor',
            at,
            idx: i,
            timeoutMs: Number(b.input?.timeout_ms) || 300000,
          });
        } else if ((b.name === 'Bash' || b.name === 'PowerShell') && b.input?.run_in_background) {
          starts.set(b.id, { kind: 'run', at, idx: i, command: String(b.input.command || '') });
        } else if (b.name === 'TaskStop') {
          const id = b.input?.task_id || b.input?.id;
          if (id && tasks.has(id)) tasks.get(id).ended = true;
        }
      }
    }
    if (rec.type === 'user' && Array.isArray(content)) {
      for (const b of content) {
        if (!b || b.type !== 'tool_result' || !starts.has(b.tool_use_id)) continue;
        const result = typeof b.content === 'string' ? b.content : textOf(b.content);
        const m =
          result.match(/in background with ID: ([A-Za-z0-9_-]+)/) ||
          result.match(/Monitor started \(task ([A-Za-z0-9_-]+)/);
        if (m) tasks.set(m[1], { ...starts.get(b.tool_use_id), ended: false });
      }
    }
    // A background notice may sit in a user record or in a queued one: read it from the whole record.
    const raw = rec.type === 'user' || rec.type === 'queue-operation' ? JSON.stringify(rec) : '';
    for (const m of raw.matchAll(
      /<task-id>([A-Za-z0-9_-]+)<\/task-id>[\s\S]*?<status>([a-z_]+)<\/status>/g,
    )) {
      if (tasks.has(m[1]) && m[2] !== 'running') tasks.get(m[1]).ended = true;
    }
  });

  const running = [...tasks.values()].filter((t) => {
    if (t.ended) return false;
    if (t.kind === 'monitor') return now - t.at < t.timeoutMs;
    return now - t.at < STALE_MS;
  });
  const runs = running.filter((t) => t.kind === 'run');
  const monitors = running.filter((t) => t.kind === 'monitor');

  if (runs.length && !monitors.length) {
    const list = runs.map((r) => `  - ${r.command.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n');
    return (
      'A background command is still running and no 30-minute status check is on:\n' +
      list +
      '\nSet up the check now (a Monitor that reports progress within 30 minutes and when the command ends), then ' +
      'tell the user in your reply that the 30-minute status check is on.'
    );
  }
  const startedSinceUser = [...tasks.values()].some(
    (t) => t.kind === 'monitor' && t.idx > lastUserIdx,
  );
  if (startedSinceUser && !TOLD_RE.test(lastText)) {
    return (
      'You started a status check during this reply but did not tell the user. Say plainly in your reply that the ' +
      '30-minute status check is on, and for which run.'
    );
  }
  return null;
}

async function main() {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const payload = JSON.parse(input || '{}');
  if (!payload.transcript_path) return;
  const records = readFileSync(payload.transcript_path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return {};
      }
    });
  const reason = check(records);
  if (reason) {
    process.stderr.write(reason + '\n');
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(() => process.exit(0));
}
