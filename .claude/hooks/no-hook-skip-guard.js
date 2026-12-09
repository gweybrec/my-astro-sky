// PreToolUse guard (Bash, PowerShell): only the user may skip the pre-commit journeys (scripts/pre-commit.mjs).
// Refuses a git commit with --no-verify / -n, and any command that changes or overrides core.hooksPath.
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let command = '';
  try {
    command = JSON.parse(input).tool_input?.command ?? '';
  } catch {
    process.exit(0);
  }
  const skipsCommitHook =
    /\bgit\b[^|;&\n]*\bcommit\b[^|;&\n]*(--no-verify\b|\s-[a-zA-Z]*n[a-zA-Z]*\b)/.test(command);
  const movesHooks = /core\.hooksPath/i.test(command) && !/--get\b/.test(command);
  if (skipsCommitHook || movesHooks) {
    process.stderr.write(
      'Refused: the pre-commit journeys may be skipped by the user only (git commit --no-verify, typed by them). ' +
        'Commit normally and let the hook run, or ask the user.\n',
    );
    process.exit(2);
  }
  process.exit(0);
});
