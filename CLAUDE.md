# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

It holds only **cross-cutting** guidance. Task-specific rules live in per-directory
`CLAUDE.md` files, loaded automatically when you read or edit a file in that directory.

## HARD RULE: NO UI CODE BEFORE THE USER APPROVES THE MOCKUPS

Any change to what the user sees, on the phone app (`apps/mobile/`) **or the desktop app** (`.vue` files, TypeScript that builds the DOM in `src/`, `src/styles/`, `uno.config.ts`, on-screen texts), starts with mockups on the Claude Design canvases (skill `mockup-boards`).

1. Propose the mockups: desktop and phone boards together when the change touches both apps.
2. **STOP and ask explicitly:** "Do you approve the mockups X? Yes or no."
3. **Write no UI code before the user answers yes.** No screen, component, composable, style or test of that UI, and not "the parts that do not need the mockup" either.

**Approving the plan is NOT approving the mockups.** Each mockup needs its own explicit yes. No new mockup is needed for a logic-only change the boards still show correctly, or for a fix that brings the app back to what its board shows. A missing board drawn from a built screen, exactly as the app shows it, is no proposal: nothing to develop, so no "(proposition)" and no approval; publish it, add its map state, report it.

4. **The yes retitles the board at once:** drop "(proposition)" from the approved board's title on the canvas in the same turn, portrait and landscape. A built screen's board is never a proposal: the journey maps refuse a state whose title says "(proposition)".
5. **About a board still titled "(proposition)", ask in this order:** was the user aware it is still a proposal; is it built (evidence: file:line, journey state); should it be built; only then, does the user approve the board. Never a bare "do you approve the mockup?".

## HARD RULE: EVIDENCE AND A CLEAR YES BEFORE REMOVING OR CHANGING

Before removing or retitling a board, or changing what the app does beyond what was asked, show the evidence (where the screen is or is not in the code, the journey state that proves it, the link of the board that replaces it, which board is newer) and wait for a clear yes on **that** item. A partial or unclear answer ("give me the link", a typo) is not a yes: ask again, never act on a guessed reading. Answering a question about a board is not consent to change it.

**Never ask the user to review or approve a change they cannot see** (a hidden name such as `aria-label` or `title`, code, classes): make it, then report every change made (board titles and links, what changed). Test-data values are never differences.

## HARD RULE: NO UPLOAD TO ASTROMETRY.NET WITHOUT THE USER'S EXPLICIT CONSENT

Never send a file to astrometry.net (nova.astrometry.net or its API) — not from the app, a script, `curl`, Playwright or a test — unless the user has said yes to **that** upload, clearly and unambiguously.

1. Name the file(s) and why the upload is needed, then **STOP and ask:** "May I upload X to astrometry.net? Yes or no."
2. One yes covers the uploads named in that question only, never later ones.

**Approving a plan, a task or a test run is NOT consent to upload.** Prefer local solvers (ASTAP, solve-field), the "Reuse online solution" path (existing job ID, no upload) and the fixtures in `tests/fixtures/astrometry/`. Unit tests always mock the astrometry.net API.

## HARD RULE: THE USER'S REAL PHOTOS NEVER LEAVE THIS MACHINE

`test-photos/` holds the user's real photos, for local debugging only: never use them in test data (journeys, scenarios, fixtures, boards) and never upload them anywhere (any website, service, artifact or board); `.claude/hooks/real-photos-guard.js` refuses it.

## Nested guides

| File                           | Covers                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `src/CLAUDE.md`                | Frontend: browser verification + "what to verify", CSS/UnoCSS rules, ui-verify, i18n details, frontend conventions                 |
| `server/CLAUDE.md`             | Backend: env vars, `/api` routes, Swagger annotations, backend logging                                                             |
| `tests/CLAUDE.md`              | The testing rule, Vitest + happy-dom setup, `tests/fixtures/` inventory, Vue component-test patterns                               |
| `tests/journeys/CLAUDE.md`     | Comparing the app with its boards: `--boards`, marks, kinds of line, review pictures                                               |
| `scripts/CLAUDE.md`            | DSO catalog regeneration (`dso:generate`) and filter catalog colour seeding                                                        |
| `docs/CLAUDE.md`               | The two-audience documentation-file map and its rules                                                                              |
| `packages/core/CLAUDE.md`      | Platform-neutral `@myastrosky/core` workspace package: no DOM/Node globals, import restrictions, shims, tests                      |
| `apps/mobile/CLAUDE.md`        | Phone app (Capacitor + Ionic Vue): device rule, boards-only screens, theming, start-up, browser and device runs                    |
| `packages/render/CLAUDE.md`    | Shared `@myastrosky/render` package: the sky map's canvas drawing and input handling, browser APIs allowed                         |
| `packages/app-state/CLAUDE.md` | Shared `@myastrosky/app-state` package (data functions, backend holder, stores of backend data): what goes in, import restrictions |
| `test-photos/CLAUDE.md`        | Raw local test-image inventory (gitignored; present only on machines that have it)                                                 |

## Skills

Project-specific skills live in `.claude/skills/`. The harness auto-invokes them on matching trigger phrases.

| Skill                   | When to invoke                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `frontend-feature`      | Adding or changing purely frontend UI (panels, modals, widgets, CSS)                                                    |
| `fullstack-feature`     | Adding or changing API routes together with frontend UI                                                                 |
| `add-photo-metadata`    | Adding a new optional field to photo metadata (DB, all 3 UI editors, export/import, WCS/astrometry pre-fill)            |
| `add-dso-catalog`       | Integrating a new DSO catalog (RCW, Barnard, Abell…)                                                                    |
| `override-dso-metadata` | Correcting DSO names, types, coordinates, or ratings in the static catalog                                              |
| `test-placement`        | Testing astrophoto upload, plate solving, and sky-map placement                                                         |
| `demo-sky`              | Building a new version of the demo shared sky from Wikimedia Commons photos: fetch, local solve, review, build          |
| `profile-performance`   | Profiling a perf trace / janky pan-zoom: parse a CPU trace into hot functions, pick an optimisation, A/B benchmark      |
| `mobile-screen`         | Building or changing a screen of the phone app (`apps/mobile`): mockup, shared components, alignment, tests             |
| `mobile-device-test`    | Testing the phone app on the user's real Android phone (build, install, drive, restore settings; never an emulator)     |
| `check-alignment`       | Measuring alignment in the phone app with one command (components page and real screens), after any row or theme change |
| `ui-verify`             | Mandatory visual verification of any UI change before presenting it (enforced by the `ui-verify-guard.js` Stop hook)    |
| `mockup-boards`         | Proposing or changing a mockup board (desktop, phone portrait or landscape) on the three Claude Design canvases         |
| `follow-change`         | Any change to what the user sees, or a new field: find every screen, board and file first, prove it followed after      |

---

## Development Commands

```bash
npm run dev          # Runs Vite (port 5173) + Express (port 3002) via concurrently
npm run dev:client   # Vite frontend only
npm run dev:server   # Express server with tsx watch (hot reload)
npm run build        # tsc type-check + vite build to dist/
npm run typecheck    # Type-check frontend (vue-tsc) + server (tsc)
npm run typecheck:client  # vue-tsc --noEmit (type-checks .vue SFCs; plain tsc does not)
npm run typecheck:server  # tsc --noEmit -p tsconfig.server.json
npm run typecheck:app-state  # tsc --noEmit -p packages/app-state/tsconfig.json (shared data functions + stores)
npm run typecheck:core    # tsc --noEmit -p packages/core/tsconfig.json (platform-neutral core package)
npm run typecheck:render  # tsc --noEmit -p packages/render/tsconfig.json (sky map canvas drawing + input)
npm run preview      # Preview production build
npm test             # Run unit test suite (Vitest)
npm run test:watch   # Vitest in watch mode
npm run journeys:serve -- <scenario>  # The app on a scenario's test data, no network (tests/CLAUDE.md, Journeys)
npm run journeys -- desktop  # Plays every screen of the journey map in Chrome (tests/CLAUDE.md, Journeys)
npm run test:coverage  # Coverage report (v8)
npx vitest run tests/unit/<file>.test.ts  # Run a single test file
npm run swagger:generate  # Regenerate public/swagger.json from JSDoc annotations
npm run electron:dev      # Desktop app unpackaged, on the dev data (builds dist/ first; `rs` restarts it after a change)
npm run electron:make     # Package desktop app (runs clean + build + electron-forge make)
npm run docs:serve        # Serve docs/ locally with docsify (live-reload) to preview before pushing
```

For DSO catalog regeneration (`npm run dso:generate`) and filter colour seeding
(`npm run filters:seed`), see `scripts/CLAUDE.md`.

### Stopping a dev server you started

`npm run dev` is `concurrently "vite" "tsx watch server/index.ts"` — a process tree (npm → concurrently → vite/tsx). Killing only the port-holding leaf (e.g. `kill-port`) orphans the rest, which accumulate across a session and hold native modules like `better-sqlite3` open (an `npm install` then fails to replace them). To stop a server you started, kill its full process tree (record the PID at launch, then tree-kill it), and verify with `netstat`/`Get-NetTCPConnection` afterward — don't trust "port freed" or "process killed" output alone. Never kill a dev server you didn't start yourself in this session — check the process's command line/working directory first, since the user may already have one running.

### Running the desktop app in a session

To check desktop-only behaviour ("Open with", IPC, dialogs, the CSP in Electron), use `npm run electron:dev`: it runs on the
dev data (`./data.db`, `uploads/`) and its own `%APPDATA%\MyAstroSky-dev` folder, never the installed app's data. Start it
in the background from PowerShell (`C:\` drive), with `-- -- --remote-debugging-port=9333 <files to open>`, read the window
with a Node script using `playwright-core`'s `chromium.connectOverCDP('http://127.0.0.1:9333')` (the Playwright MCP
browser cannot attach), then tree-kill it as above. Connecting takes over the app's downloads (no "Enregistrer sous",
an empty saved path): right after it, send `Browser.setDownloadBehavior { behavior: 'default' }` through
`browser.newBrowserCDPSession()` to give them back. Never launch the packaged app (`out/`) or the installed one: they
open the user's real data.

### Linting & formatting

ESLint (flat config, `eslint.config.js`) + Prettier (`.prettierrc.json`).

```bash
npm run lint          # ESLint over the repo — CAN fail, see below
npm run lint:fix      # ESLint with --fix
npm run format        # Prettier --write on the repo's files (local untracked folders untouched)
npm run format:check  # Prettier --check on the repo's files, new ones included (CI gate)
```

**Warn-only convention — and its limit.** Every rule the project configures itself in
`eslint.config.js` is set to `warn`, so the ~800 existing warnings don't block anything:
they are a guardrail against _new_ issues, not a mandate to pay them down. Promote a rule
from `warn` to `error` once its warnings are cleared. Highest-value rules already on:
`@typescript-eslint/no-floating-promises`, `no-unused-vars`, `no-explicit-any`.
`no-console` is an `error` in TypeScript and Vue files (allows `warn`/`error`): debug and info
messages go through `logDebug`/`logInfo` (`@myastrosky/core/platform/log`), which print in
development builds only; `logNotice` prints in every build (the server's start-up line).

**But `npm run lint` is not warn-only overall.** Rules inherited from the `recommended`
presets (`js`, `tseslint`, `vue`) keep their `error` severity unless explicitly downgraded,
so they exit non-zero and **fail the `ci.yml` Lint step**. This is intentional — that set is
small and high-signal — but it means you must check the exit code, never assume lint passes.
(`@typescript-eslint/no-this-alias` once reached CI this way.) Report errors only with
`npx eslint --quiet <file>`.

`endOfLine: "auto"` in `.prettierrc.json` keeps Windows CRLF checkouts from mass-flagging
under `"lf"`. Always use `npm run format` / `format:check`, not raw `npx prettier`.

Two PostToolUse hooks keep both out of CI: `.claude/hooks/prettier-on-edit.js` runs
`prettier --write` on the edited file, and `.claude/hooks/lint-on-ts-edit.js` runs
`eslint --quiet` on it (errors only — warnings would bury the signal).

### Verifying before you push

`npm run verify` runs the whole CI gate in `ci.yml`'s order — typecheck, lint,
format:check, the docs-icon sync check, tests, and the production build. Use it instead of
running the steps by hand: a locally-passing subset is how a lint error reached CI before.

---

## Architecture

**MyAstroSky** overlays astrophotographs onto an interactive sky map (HTML5 Canvas, stereographic polar projection). Each photo is placed by one sky model (`photoSkyModel`: its pixels to RA/Dec through the tangent plane, from its reference points or manual placement), which the map draws as a WebGL mesh and the photo view and identifications use directly. A Targets tab recommends DSOs based on gear, location, and sky conditions.

See [docs/dev/architecture.md](docs/dev/architecture.md) for full module descriptions (frontend + backend), data flows, and key types.

See [docs/dev/ui-guidelines.md](docs/dev/ui-guidelines.md) — the UI hub — for the CSS architecture and shortcuts cheat-sheet, then its chapters under `docs/dev/ui/` for design tokens, the component catalog, and layout patterns / known issues.

See [docs/dev/distribution.md](docs/dev/distribution.md) for deployment options (Docker, Node.js) and the planned Electron desktop packaging.

See [docs/dev/solve-field-placement.md](docs/dev/solve-field-placement.md) for:

- Y-axis convention (`fitsYConvention`) and why it is always `false` for JPEG/PNG input
- EXIF orientation correction (`rawToBrowserCoords`) and the correct formula for each orientation value
- Diagnostic checklist when a newly solved image appears misaligned

## DSO Catalog

`public/data/dso.json` — 12,000+ objects, columnar JSON, 15 fields. Regeneration commands
are in `scripts/CLAUDE.md`.

See [docs/dev/dso-catalog.md](docs/dev/dso-catalog.md) for:

- SIMBAD validation workflow and known OpenNGC errors (including the SH2 systematic coordinate drift)
- Rating and difficulty field documentation and regeneration commands

## Conventions

- **Desktop and phone, always.** Every fix, improvement or feature covers both the desktop app and the phone app (`apps/mobile`); only the user may say to skip one. "On desktop" in a request says where it was seen, not a limit. Covering both apps means the same change where it exists on the other app (the same text, the same behaviour). A part with no counterpart there (a phone sheet, a desktop panel) does not apply to it: build nothing in its place, and redesign none of its controls to match.
- **UI text is internationalized in four languages (FR/EN/ES/DE).** French is the default language. Translations live in `src/i18n/fr.ts`, `en.ts`, `es.ts` and `de.ts` (server-side strings in `server/messages.ts`). Use `t('key')` for all user-facing strings. Constellation/DSO names use `displayName` (populated per-language at load time). Frontend specifics: `src/CLAUDE.md`.
- **Privacy.** A change that may affect what leaves the device (a new outside server, more data in a request, the position or a photo sent somewhere) must be reviewed for privacy, and the privacy page texts (`settings.privacy*` in `packages/core/src/i18n/*.ts`, shown on desktop and phone) updated in the same change.
- Editing a `.ts` file in `src/` or `server/`? See `tests/CLAUDE.md` for the matching-test-file rule.
- Do not create new doc files without updating the table in `docs/CLAUDE.md` **and** `.github/copilot-instructions.md`.
- **This is a code repository.** Never commit progress or status tracking, screen captures, or mockups and design sources (mockups live in Claude Design only); ask first before adding anything that is not code, tests, build config or real documentation. Details: `docs/CLAUDE.md`.

### Committing

**Never run `git commit` unless the user explicitly asks for it.** Finish the work, report
what changed, and leave it staged or unstaged for the user to review — approval of a plan
is not approval to commit. The same applies to `git push`, tags and branches.

**Never add a `Co-Authored-By` trailer** (or any other AI attribution) to a commit message.

### Commit messages

**The title is short: one line of about 50 characters, 72 at most, prefix included.** Everything else goes in the body, after a blank line. Never copy the length of earlier titles.

Use **[Conventional Commits](https://www.conventionalcommits.org)** — the release changelog is generated by parsing them (`cliff.toml` + git-cliff). Accepted types and their changelog sections:

| Type               | Section                | Use for                                             |
| ------------------ | ---------------------- | --------------------------------------------------- |
| `feat:`            | Features               | A brand-new feature/capability                      |
| `improvement:`     | Improvements           | An enhancement to an existing feature (custom type) |
| `fix:`             | Bug Fixes              | A bug fix                                           |
| `perf:`            | Performance            | A speed/efficiency change with no behavior change   |
| `refactor:`        | Refactor               | Internal restructuring worth showing in the notes   |
| `docs:`            | Documentation          | Docs only                                           |
| `test:`            | Testing                | Tests only                                          |
| `style:`, `build:` | Styling / Build System | Formatting, build tooling                           |
| `chore:`, `ci:`    | _(hidden)_             | Skipped from the changelog                          |
| `internal(...):`   | _(hidden)_             | Internal-only work users would not recognise        |

Use `internal(refactor):` (or `internal(<scope>):`) rather than `refactor:` when the
change is pure plumbing — module splits, moving logic behind an interface, test
scaffolding. It is real work, but nothing an astronomer reading the release notes
would recognise, so it is skipped. Reserve plain `refactor:` for restructuring you
_do_ want announced.

A follow-up to a not-yet-released feature (a fix, a tweak) is part of that feature: amend its commit if unpushed, else commit it as `internal(...)`, never as its own `feat:`/`fix:`/`improvement:`.
`fix:` only when the buggy code is on master (check each file with `git log master -- <file>`), whatever the feature's release; a change partly on master is split: `fix:` for that part, `internal(...)` for the rest.

Append `!` (e.g. `feat!:`) or a `BREAKING CHANGE:` footer for breaking changes. Preview the _unreleased_ section (since the last tag) to the console with `npm run changelog:preview`; regenerate the actual files with `npm run changelog` (runs `scripts/generate-changelog.mjs`). `CHANGELOG.md` is scoped to the **current major version series**; completed majors are frozen into `CHANGELOG.v<n>.md` archives automatically at the next major release. See [docs/dev/ci.md](docs/dev/ci.md#release-release-yml) for how the release pipeline consumes commits.
