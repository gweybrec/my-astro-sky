// Serves one scenario until Enter or Ctrl+C: npm run journeys:serve -- <scenario> [--phone]
// With no scenario, lists them. Prints the addresses to open, the clock and the ids the seed made.
import readline from 'node:readline';
import { SetupError } from './lib/launch.mjs';
import { loadScenario, scenarioNames, startScenario } from './lib/start.mjs';

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith('--'));
const phone = args.includes('--phone');

if (!name) {
  console.log('Scenarios:');
  for (const n of scenarioNames())
    console.log(`  ${n.padEnd(18)} ${(await loadScenario(n)).description ?? ''}`);
  console.log('\nnpm run journeys:serve -- <scenario> [--phone]');
  process.exit(0);
}

let run;
try {
  run = await startScenario(name, { phone, log: (line) => console.log(line) });
} catch (err) {
  console.error(err instanceof SetupError ? err.message : err);
  process.exit(err instanceof SetupError ? 2 : 1);
}

console.log(`\nScenario "${run.scenario}": ${run.description ?? ''}`);
console.log(
  `Clock of the server: ${run.clock} (the browser keeps its own unless a journey sets it)`,
);
console.log(`Desktop app: ${run.desktopUrl}`);
if (run.phoneUrl) console.log(`Phone app:   ${run.phoneUrl}`);
console.log(`Ids: ${JSON.stringify(run.ids)}`);
console.log('\nPress Enter or Ctrl+C to stop.');

let stopped = false;
const stop = async () => {
  if (stopped) return;
  stopped = true;
  await run.stop();
  console.log('Stopped; the temporary data is deleted.');
  process.exit(0);
};
process.on('SIGINT', stop);
readline.createInterface({ input: process.stdin }).once('line', stop);
