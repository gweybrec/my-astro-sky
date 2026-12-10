// PreToolUse guard: the user's real photos (`test-photos/`) are for local debugging only. They never go into test
// data and never leave this machine. Refuses:
// - a shell command naming test-photos that also sends something over the network (curl, wget, Invoke-WebRequest,
//   Invoke-RestMethod, scp, sftp, rsync, gh, an http(s) address other than this machine's);
// - any MCP tool call naming test-photos (artifacts, docs and the like publish what they are given), except the
//   Playwright browser, which drives the local app;
// - test code or journey data (tests/**/*.ts|mjs|js|json) given a quoted path to test-photos.
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let event = {};
  try {
    event = JSON.parse(input);
  } catch {
    process.exit(0);
  }
  const tool = String(event.tool_name ?? '');
  const args = event.tool_input ?? {};
  const text = JSON.stringify(args);
  if (!/test-photos/i.test(text)) process.exit(0);

  const refuse = (why) => {
    process.stderr.write(
      `Refused: ${why}. The photos in test-photos/ are the user's real photos, for local debugging only: never in ` +
        'test data, never uploaded anywhere (root CLAUDE.md, hard rule).\n',
    );
    process.exit(2);
  };

  if (tool === 'Bash' || tool === 'PowerShell') {
    const command = String(args.command ?? '');
    const remote = /https?:\/\/(?!(localhost|127\.0\.0\.1|\[::1\])[:/])/i.test(command);
    const sender =
      /\b(curl|wget|scp|sftp|rsync|gh|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|Start-BitsTransfer)\b/i.test(
        command,
      );
    if (remote || sender)
      refuse('this command names test-photos and sends something over the network');
    process.exit(0);
  }
  if (tool.startsWith('mcp__')) {
    if (tool.startsWith('mcp__playwright__')) process.exit(0);
    refuse(`${tool} would receive a file or path from test-photos`);
  }
  if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit') {
    const file = String(args.file_path ?? '').replace(/\\/g, '/');
    const content = String(args.content ?? args.new_string ?? '');
    if (/\/tests\/.*\.(ts|mjs|js|json)$/i.test(file) && /['"`][^'"`\n]*test-photos/i.test(content))
      refuse('test code or test data would read a file from test-photos');
  }
  process.exit(0);
});
