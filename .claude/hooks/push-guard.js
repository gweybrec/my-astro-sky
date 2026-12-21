// PreToolUse guard (Bash, PowerShell): Claude may push only its own branches, claude/*, and only once the user agrees.
// A git push naming only claude/* branches asks the user; any other push (another branch, no branch named, --all,
// --mirror, --tags) is refused. Replaces a plain `deny` rule, which would also refuse claude/* (a deny wins over ask).
import { pathToFileURL } from 'node:url';

const ALLOWED_PREFIX = 'claude/';
// Options of git push that take a value as the next word.
const VALUED = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
// Options that push more than the branches named.
const PUSHES_ALL = new Set(['--all', '--mirror', '--tags', '--branches']);

/** The words of one shell command, quotes removed (enough for git commands). */
function words(segment) {
  return [...segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/** The arguments after `push` of each git push in the command line (one list per push). */
export function gitPushes(command) {
  const pushes = [];
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const w = words(segment);
    // git as the command itself, after any VAR=value words (not a word of `echo git push`).
    const git = w.findIndex((x) => !/^\w+=/.test(x));
    if (git === -1 || !/(^|[/\\])git(\.exe)?$/.test(w[git])) continue;
    // git's own options before the subcommand: -C <dir>, -c <k=v>, --flags.
    let i = git + 1;
    while (i < w.length && w[i].startsWith('-')) i += w[i] === '-C' || w[i] === '-c' ? 2 : 1;
    if (w[i] === 'push') pushes.push(w.slice(i + 1));
  }
  return pushes;
}

/** The branch a refspec writes to on the remote: the part after ':', without '+' and refs/heads/. */
function destination(refspec) {
  const dest = refspec.includes(':') ? refspec.slice(refspec.indexOf(':') + 1) : refspec;
  return dest.replace(/^\+/, '').replace(/^refs\/heads\//, '');
}

/** 'ask' when the push names only claude/* branches, else the reason it is refused. */
export function judgePush(args) {
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    // A redirection (2>&1, > out.log, <in) is the shell's, not a branch.
    if (/^\d*[<>]/.test(a)) {
      if (/^\d*[<>]+&?$/.test(a)) i++;
      continue;
    }
    if (PUSHES_ALL.has(a)) return `${a} pushes more than claude/* branches`;
    if (VALUED.has(a)) i++;
    else if (!a.startsWith('-')) positional.push(a);
  }
  const refspecs = positional.slice(1); // the first is the remote
  if (refspecs.length === 0)
    return 'no branch named: name the claude/* branch (git push -u origin claude/…)';
  const other = refspecs.find((r) => !destination(r).startsWith(ALLOWED_PREFIX));
  return other ? `${other} is not a claude/* branch` : 'ask';
}

/** The decision for a whole command line: null when it pushes nothing. */
export function decide(command) {
  const pushes = gitPushes(command);
  if (pushes.length === 0) return null;
  for (const args of pushes) {
    const verdict = judgePush(args);
    if (verdict !== 'ask') return { decision: 'deny', reason: verdict };
  }
  return { decision: 'ask', reason: 'Push to a claude/* branch: the user agrees first.' };
}

function main(input) {
  let command = '';
  try {
    command = JSON.parse(input).tool_input?.command ?? '';
  } catch {
    process.exit(0);
  }
  const verdict = decide(command);
  if (!verdict) process.exit(0);
  if (verdict.decision === 'deny') {
    process.stderr.write(
      `Refused: Claude pushes only claude/* branches, named in the command (${verdict.reason}). Ask the user.\n`,
    );
    process.exit(2);
  }
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: verdict.reason,
      },
    }),
  );
  process.exit(0);
}

// Only run when invoked directly (stdin is the PreToolUse payload); stay silent on import for the tests.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  let input = '';
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => main(input));
}
