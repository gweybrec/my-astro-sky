/* global document -- used inside the page, by addInitScript */
// Opens a started scenario in the installed Chrome (playwright-core: nothing is downloaded): the page's clock starts at
// the scenario's date, its storage holds the scenario's entries, and any request it makes outside the scenario's own
// server is refused and noted.
import { controlsScript } from './coverage.mjs';
import { UI_TEXTS } from './ui-texts.mjs';
import { SetupError } from './launch.mjs';

export const DESKTOP_SIZE = { width: 1400, height: 900 };
export const PHONE_SIZES = {
  portrait: { width: 412, height: 915 },
  landscape: { width: 915, height: 412 },
};

// The server answers 429 beyond 300 API calls a minute from one address (server/routes/shared.ts, API_LIMIT; not
// in Electron). Each fresh page makes a dozen calls, so pages are opened only while the last minute has room.
const API_ROOM = 220;
const apiCalls = [];
async function waitForApiRoom() {
  for (;;) {
    const since = Date.now() - 60_000;
    while (apiCalls.length && apiCalls[0] < since) apiCalls.shift();
    if (apiCalls.length < API_ROOM) return;
    await new Promise((resolve) => setTimeout(resolve, apiCalls[0] - since + 50));
  }
}

/** Starts Chrome (BROWSER_CHANNEL, default "chrome"); `headed` shows its window. */
export async function launchBrowser({ headed = false } = {}) {
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new SetupError('playwright-core is not installed: run npm install.');
  }
  const channel = process.env.BROWSER_CHANNEL || 'chrome';
  try {
    return await chromium.launch({ channel, headless: !headed });
  } catch (err) {
    throw new SetupError(`Chrome (${channel}) could not start: ${err.message.split('\n')[0]}`);
  }
}

/**
 * A new page on `url` for the started scenario `run`: `size` (DESKTOP_SIZE by default), `storage` added to the
 * scenario's own entries, `phone` sets the system bars a phone has. Returns `{ page, context, refused }`, `refused`
 * being the outside addresses the page asked for.
 */
export async function openPage(
  browser,
  run,
  { url, size = DESKTOP_SIZE, storage = {}, phone = false, coverage = false } = {},
) {
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
    locale: 'fr-FR',
  });
  const own = [
    new URL(run.apiUrl).origin,
    run.phoneUrl ? new URL(run.phoneUrl).origin : null,
  ].filter(Boolean);
  const refused = [];
  await context.route('**/*', (route) => {
    const target = route.request().url();
    if (
      target.startsWith('data:') ||
      target.startsWith('blob:') ||
      own.some((o) => target.startsWith(o))
    )
      return route.continue();
    refused.push(target);
    return route.abort('blockedbyclient');
  });
  // The list of controls on screen, for the coverage of controls (lib/coverage.mjs).
  await context.addInitScript(controlsScript(UI_TEXTS));
  const entries = { ...run.storage, ...storage };
  await context.addInitScript(
    ({ entries: e, phone: p }) => {
      if (sessionStorage.getItem('__journeys_storage_set')) return;
      sessionStorage.setItem('__journeys_storage_set', '1');
      for (const [k, v] of Object.entries(e)) localStorage.setItem(k, v);
      if (p) {
        document.documentElement.style.setProperty('--safe-top', '24px');
        document.documentElement.style.setProperty('--safe-bottom', '24px');
      }
    },
    { entries, phone },
  );
  await waitForApiRoom();
  const page = await context.newPage();
  page.on('request', (req) => {
    if (own.some((o) => req.url().startsWith(`${o}/api/`))) apiCalls.push(Date.now());
  });
  // Calls to the scenario's own server that failed: they explain a state reached without its data.
  const serverFailures = [];
  page.on('response', (res) => {
    if (res.status() >= 400 && own.some((o) => res.url().startsWith(o)))
      serverFailures.push(`${res.status()} ${res.request().method()} ${res.url()}`);
  });
  page.on('requestfailed', (req) => {
    if (own.some((o) => req.url().startsWith(o)))
      serverFailures.push(`failed (${req.failure()?.errorText}) ${req.method()} ${req.url()}`);
  });
  if (run.clock) {
    // The page's clock starts at the scenario's date and runs on (timers and animation frames go on as usual).
    await page.clock.install({ time: new Date(run.clock) });
    await page.clock.resume();
  }
  // The code coverage of the page, from its first script (stopped by the caller: page.coverage.stopJSCoverage()).
  if (coverage) await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.goto(url ?? (phone ? run.phoneUrl : run.desktopUrl), { waitUntil: 'load' });
  // The app loads its data after the page: wait until it has (a click on a photo needs the photos).
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
  return { page, context, refused, serverFailures };
}
