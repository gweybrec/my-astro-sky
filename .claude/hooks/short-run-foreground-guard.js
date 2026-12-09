// PreToolUse guard (Bash, PowerShell): a command that ends within the 10-minute foreground limit runs in the
// foreground. Refuses run_in_background for the checks (npm run verify, test, lint, format, typecheck, build; npx
// vitest, eslint, prettier, tsc, vue-tsc), unless the same command also starts a long run (journeys, a git commit whose
// hook replays them). Only long runs go to the background, with their 30-minute status check (long-run-status-guard.js).
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let tool = {};
  try {
    tool = JSON.parse(input).tool_input ?? {};
  } catch {
    process.exit(0);
  }
  const command = String(tool.command ?? '');
  if (!tool.run_in_background) process.exit(0);
  const short =
    /\bnpm\s+(run\s+)?(verify|test|lint(:fix)?|format(:check)?|typecheck(:[\w-]+)?|build)\b/.test(
      command,
    ) || /\bnpx\s+(vitest|eslint|prettier|tsc|vue-tsc)\b/.test(command);
  const long = /\bjourneys\b|\bgit\b[^|;&\n]*\bcommit\b|electron:make/.test(command);
  if (short && !long) {
    process.stderr.write(
      'Refused: this check ends within the 10-minute foreground limit. Run it in the foreground (timeout up to ' +
        '600000 ms): no background run, no Monitor, no status check.\n',
    );
    process.exit(2);
  }
  process.exit(0);
});
