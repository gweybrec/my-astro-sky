# CLAUDE.md — `tests/`

Auto-loaded when you touch a file under `tests/`. Cross-cutting rules stay in the root
`CLAUDE.md`.

## Unit Tests

The test suite uses **Vitest 5** + **happy-dom**. Tests live under `tests/` (mainly `tests/unit/`, plus `tests/components/`). Run with `npm test`. To count the test files: `git ls-files 'tests/**/*.test.ts' | wc -l`.

### Testing rule

Before finishing any edit to a `.ts` file in `src/` or `server/`, check `tests/unit/` for a matching test file (e.g. editing `src/affine.ts` → look for `tests/unit/affine.test.ts`). Update or add tests for any changed or new logic. Skip files explicitly excluded in `vitest.config.ts` — they are listed there with comments explaining why (DOM-only, fetch-only, entry points).

A PostToolUse hook (`.claude/hooks/vitest-on-ts-edit.js`) runs `npx vitest run` automatically after any Edit or Write to `src/**/*.ts` or `server/**/*.ts`, so regressions surface immediately.

### Vue component tests

Use `@vue/test-utils` `mount` (not `@testing-library/vue`). Content rendered through a `<Teleport>` lands on `document.body`, not inside the wrapper — query `document.body` for it.

### Fixtures in `tests/fixtures/`

- `solve-field/LDN1235.wcs` and `M1_CCD_siril.wcs` — real WCS files from local solve-field runs
- `astrometry/10796000-*.json` and `10796000-wcs.fits` — real data from nova.astrometry.net job 10796000 (M13 field)
- `tiff-builders.ts` / `fits-builders.ts` — synthetic TIFF/FITS file builders for `server/raw-decode/` decoder tests (not `.test.ts`, so not collected as a suite)
- `skybot/ngc4438-conesearch.json` — real IMCCE SkyBoT response (top 25 nearest of 1273, trimmed) for a 3′ cone at the `NGC4438-CCD_(18799) 1999 JZ73.fit` test photo's field/epoch; includes asteroid 18799 at rank 1 — the asteroid-identification regression fixture
- `tns/ngc7331-search.csv` — real IAU Transient Name Server CSV export (60′ cone around NGC 7331, discoveries 2024-01-01 → 2026-09-28): SN 2026aaiv and SN 2025rbs (the `test-photos/NGC7331_*` supernovae) plus unclassified AT rows — the supernova-identification regression fixture
- `comets/CometEls-sample.txt` — real lines of the MPC's `CometEls.txt` (epoch 2026-09-28): 10P, C/2024 E1 and C/2025 R2 (the three comet photos of the development database), hyperbolic C/2008 S3, near-parabolic C/2014 R3, fragment 51P-A and 2P, and C/2025 K1 (epoch 2026-12-10; 1.8° from C/2025 R2 on 2025-09-19, the journeys' comet just outside the frame) — the comet-identification regression fixture

The raw source images those solves came from are in the gitignored `test-photos/` directory (local only) — see `test-photos/CLAUDE.md` if present.

**No test may read `test-photos/` or any other gitignored file, and no photo files are committed as fixtures.** Build the input in the test (`fits-builders.ts`, `tiff-builders.ts`) with hard-coded values, or mock.

CI runs the full suite on every push/PR via `.github/workflows/test.yml` (Node.js 24).

## Journeys (`tests/journeys/`)

Scenarios that run the real apps on test data with no network, for walking through every screen (the journey map) and capturing mockup boards. `npm run journeys:serve -- <scenario> [--phone]` builds the apps into a temporary folder, starts a desktop server on a free port with a new database, seeds it, and prints the addresses; Enter stops it and deletes everything. With no scenario it lists them.

- `scenarios/<name>.mjs`: `description`, `clock` (the server's start time), `replay` (files of `replay/`), optional `ntp: 'offline'`, and `seed({ base })` that fills the data through the API (helpers in `lib/seed.mjs`; photos are generated, never files).
- `replay/*.json`: recorded answers of the outside services (format in `lib/replay.mjs`), built from `tests/fixtures/`. The server runs under `lib/sandbox.mjs`: an outside request with no recorded answer is refused and logged, so a journey never reaches astrometry.net or any other service.
- A state that needs another answer of a service (a solve that fails, an update) is a new replay file and a scenario, never a real request. A scenario's `timerScale` (0.01) shortens the server's long waits (a solve followed until it gives up); another time of day or year is a scenario with its own `clock`. Elevation tiles are made by the replay (`terrarium` answer), so no position is sent anywhere.
- Local solvers: a scenario sets `ASTAP_PATH` / `SOLVE_FIELD_PATH` to `journeys-fake-astap` / `journeys-fake-solve-field`; the sandbox answers them (version, and a solve writes the fixture WCS `JOURNEY_FAKE_WCS`), no program runs (scenario `local-solver`). Seiza is faked too: a scenario's `seiza` export says its answer (`unsolved`, `running`, or `absent` for no star file; solved by default).
- Files a step gives to a file picker: generated JPEGs (`generate`), a committed fixture (`fixture`), or a file the scenario wrote when seeding (`prepared`: its `files`, e.g. the demo's backup, shared-sky package and horizon file, made through the app's own export). `tests/unit/journeys-sandbox.test.ts` checks the sandbox, that every scenario and replay file is complete, and the shape of every map.

### The journey maps (`maps/desktop.mjs`, `maps/phone.mjs`)

Every state a user can see (a window, a dialog, a menu, an empty or error state; a state is a built screen, so its board title never says "(proposition)": the map check refuses it), with how to reach it from the app as it opens, what must be true for it to exist (`when`), where it is in the code, the title of its mockup board and its canvas page. Shape: `lib/map.mjs`; steps and expectations: `lib/steps.mjs` (controls are found by their name, tooltip or label, as the user sees them). Another way to the same screen (a dialog opened from a plan and from the sky map) is an `also` path of that state: played and checked, no board of its own. Phone: a state is named by its portrait board and also played sideways as `<id>~paysage` for its landscape board ("<title>, paysage"), unless `landscape: false`; `--portrait` leaves those out while building. A page is proven by `{ url }`; a `storage` may be a function of the seeded ids (the phone's chosen observatory) and applies to the states under it. A change only the drawing shows (the sky's rotation) is proven by what the app saved (`{ stored }`); `offline: true` tells the page there is no connection; a progress state too quick on test data is caught with the step `slow`.

- Run `node` and `npm` from PowerShell at `C:\Workspace\MyAstroSky\MyAstroSky`: from the bash shell's lowercase `c:\` drive, `npm run dev` and `npm rebuild` crash.
- `npm run journeys -- desktop`: plays every state in Chrome, each from a fresh page, and lists at the end what must be checked in Electron or on the phone (`runsOn`). `--only <id>` (a trailing `*` takes a prefix), `--shots` (pictures in `.playwright-mcp/journeys/`), `--headed`, `--reuse-build` (after a change to the map only), `--explore <id>` (prints what a step can name in that state), `--list`, `--capture` (each state also written as a mockup board in `.playwright-mcp/journeys/<map>/capture/`: the app's DOM linking its own stylesheet `desk/app.css`, canvases and photos as pictures named by their content, listed in `boards.json`; `lib/capture.mjs`).
- `npm run journeys:report -- desktop`: a page to review the map, with the pictures of the last `--shots` run and its coverage.
- **Coverage** (`lib/coverage.mjs`, on every whole run, or `--coverage`): the controls seen on screen that no step ever used, listed under the nearest state where they show (a control named by one of the app's texts is one control; rows of a list named by data share one), and the lines of `src/` and `packages/` that never ran in Chrome (precise coverage mapped through the build's hidden source maps). Toggles (checkboxes, switches, pressed buttons) are swept: in each reached state each is clicked once and undone. One that shows or hides other controls, or greys out or enables one that is not a window's confirm button nor a menu's own action button, is reported as a state to add; one that only enables or greys out a confirm button ("Supprimer") or a menu's action button ("✕ Effacer" of a filter menu) is covered, with that condition to note in the state's `when`; a change of labels or counts alone is no change. Fields and a picture's zoom buttons count as explored once their window is mapped (a field whose typing opens a list gets a state by hand); each window's close button (✕, Annuler, Fermer) is clicked once per run and must lead back to the parent state, else it is listed with why; save buttons and buttons that only change the map's drawing need a state where their result shows. An unexplored control is a missing state or a missing step; code that never ran is a state no control reveals (a hover, a condition, an error). The journeys run under `node --import tsx` (the npm scripts do it) to read the app's texts.
- **A change to what the app shows updates the map in the same change:** a new state gets its entry (and its board, skill `mockup-boards`), a changed path gets its steps fixed, and `npm run journeys` passes. A state that fails on its first try and passes on the second is reported as unsteady: make its path deterministic.

### What a journey in Chrome cannot play

Journeys play the desktop app and the phone app in Chrome (`playwright-core`, installed Chrome). The flows below behave differently, or exist only, in the Electron app or on the phone. In the journey map they are marked with where they must be checked (`electron` or `device`), and the replay lists them at the end of each run.

Electron only (check with `npm run electron:dev`, root `CLAUDE.md`):

- "Utiliser ma position": Electron asks `ip-api.com` through the main process (`electronAPI.getLocation`); Chrome uses its own geolocation.
- "Ouvrir avec" MyAstroSky from Windows (files and `.myastrosky` packages passed at start-up or to the running app: `electronAPI.takeOpenedFiles` / `onOpenedFiles`).
- The Privacy window's Electron part (`PrivacyModal.vue`), and the logs folder (`myAstroDiagnostics`: path, "open the folder").
- Native file dialogs: a journey gives files to the page's own file input.
- Links that open in the system browser, the window's crash reload, error and crash logs on disk.

Phone only (check on the real phone, skill `mobile-device-test`):

- The phone's own data: in Chrome the phone app uses the desktop server (`createHttpBackend`); on the phone it uses its local SQLite database and file storage (`createNativePhoneBackend`). Start-up database updates and "save a backup without updates" exist only there.
- Location and its permission (`@capacitor/geolocation`), file and gallery pickers (`@capawesome/capacitor-file-picker`), the share sheet for exported files (`@capacitor/share`; Chrome downloads them).
- "Ouvrir avec" from Android (`OpenedFiles` plugin), live plan notifications and alarms (`LivePlan` plugin), the GPS and online precise clock (`PreciseClock` plugin, the Info initialisation goto page).
- The hardware back button, the system bars and safe areas (`--safe-top`/`--safe-bottom` are set by hand in Chrome), the on-screen keyboard, persistent storage.
