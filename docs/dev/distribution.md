# Distribution & deployment

How to build, run from source, and package MyAstroSky. Intended for developers and maintainers.

> **Looking to install or self-host the app, not build it from source?** See [Installing MyAstroSky](/user/installing-app.md) — desktop app download, self-hosting via Docker, and LAN sharing, all end-user-facing.

---

## Table of Contents

- [Distribution \& deployment](#distribution--deployment)
  - [Table of Contents](#table-of-contents)
  - [Option 1 — Local development](#option-1--local-development)
  - [Option 2 — Production build (Node.js)](#option-2--production-build-nodejs)
  - [Option 3 — Local network sharing](#option-3--local-network-sharing)
  - [Option 4 — Self-hosted Docker (share via URL)](#option-4--self-hosted-docker-share-via-url)
  - [Configuration reference](#configuration-reference)
  - [Option 5 — Desktop app with Electron](#option-5--desktop-app-with-electron)
    - [Architecture](#architecture)
    - [Building the packages](#building-the-packages)
    - [Implementation notes](#implementation-notes)
    - [Platform notes](#platform-notes)
    - [ASTAP path on Windows](#astap-path-on-windows)

---

## Option 1 — Local development

```bash
git clone https://github.com/gweybrec/my-astro-sky.git
cd my-astro-sky
npm install
bash scripts/download-catalog.sh 14   # optional but recommended
npm run dev
```

Opens Vite on `:5173` (hot-reload) and Express on `:3002`. Vite proxies `/api` and `/uploads` to the Express backend.

---

## Option 2 — Production build (Node.js)

```bash
npm run build          # tsc type-check + Vite build → dist/
npx tsx server/index.ts
```

Express serves the built frontend from `dist/` on `:3002`, on this computer only (`127.0.0.1`) unless `HOST` or `NODE_ENV=production` says otherwise. Requires Node.js 24.18+ on the host.

---

## Option 3 — Local network sharing

Run Option 2 with `HOST=0.0.0.0`, find your LAN IP (`ip a` on Linux, `ipconfig` on Windows), and share `http://<lan-ip>:3002` with anyone on the same Wi-Fi or network. No internet required, no server needed. An IP address is always accepted as the `Host`; to use a host name (`mypc.local`), list it in `ALLOWED_HOSTS`. The installed desktop app cannot be shared this way: it listens on `127.0.0.1` only. The same walkthrough, phrased for end users, is in [Installing MyAstroSky](/user/installing-app.md#sharing-on-your-local-wifi-lan).

No route asks for a login: anyone who reaches the server can read, change and delete everything. Two checks limit who that is:

- **Host check** (`server/network-guard.ts`): a request whose `Host` header is not this computer (`localhost`, `127.0.0.1`, `[::1]`), an IP address, or a name in `ALLOWED_HOSTS` gets `403 HOST_NOT_ALLOWED`. This stops DNS rebinding, where a web page points its own domain at this computer. A production deployment with no `ALLOWED_HOSTS` skips the check and says so at start-up.
- **Program settings, this computer only:** the solver probes (`/api/settings/probe-*`) and a `PUT /api/settings` that changes `ASTAP_PATH`, `SOLVE_FIELD_PATH` or `ASTROMETRY_DATA_DIR` answer `403 REMOTE_SOLVER_SETTINGS_REFUSED` to a caller that is not on the server's computer (always allowed in the desktop app). A request with a forwarding header counts as remote unless `TRUST_PROXY` is set. `ALLOW_REMOTE_SOLVER_SETTINGS=1` lifts the limit.

---

## Option 4 — Self-hosted Docker (share via URL)

The recommended way to host for others. Requires Docker on any Linux server or VPS (1 GB RAM is sufficient). The basic `docker compose up --build -d` walkthrough is in [Installing MyAstroSky](/user/installing-app.md#self-hosting-for-a-group-docker) — the reference below is the operator-level detail (volumes, image contents) for whoever maintains the instance.

`docker-compose.yml` stores the SQLite database (`/data`) and uploaded photos (`/app/uploads`) in named Docker volumes (`dbdata` and `uploads`) — data survives container restarts and image rebuilds. Inspect or back them up with `docker volume ls` / `docker volume inspect`. `stars.14.json` is committed to the repo and baked into the Docker image automatically.

---

## Configuration reference

Solver settings (ASTAP path, solve-field path, index file directory) and the astrometry.net API key are stored in the SQLite database and configured through the app **Settings** panel — they are **not** environment variables. The only env vars are infrastructure-level ones listed below.

Copy `.env.example` to `.env` and fill in what you need (Node.js / Docker deployments only — `.env` is not loaded in Electron):

| Variable                       | Default                                           | Purpose                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ASTROMETRY_API_KEY`           | _(none)_                                          | astrometry.net online API key. If set via env var, the value is used directly and in-app edits are blocked (`SETTING_LOCKED_BY_ENV`). Useful for Docker secrets or CI.                                                                        |
| `SOLVER_DIR`                   | `build/solver`                                    | Folder of the Seiza solver and its star file.                                                                                                                                                                                                 |
| `STAR_CATALOG_PATH`            | `public/data/stars.14.json`                       | Path to the star catalog JSON used for star search.                                                                                                                                                                                           |
| `PORT`                         | `3002`                                            | TCP port Express listens on. `3001` is reserved for the installed desktop app; outside it only `NODE_ENV=production` (Docker) may use it.                                                                                                     |
| `HOST`                         | `127.0.0.1`; `0.0.0.0` with `NODE_ENV=production` | Network address Express listens on. The desktop app always uses `127.0.0.1`.                                                                                                                                                                  |
| `ALLOWED_HOSTS`                | _(none)_                                          | Comma-separated host names accepted in the `Host` header besides this computer and IP addresses (e.g. `sky.example.org`). In production, setting it turns the Host check on.                                                                  |
| `ALLOW_REMOTE_SOLVER_SETTINGS` | _(off)_                                           | `1` lets a browser on another computer run the solver probes and change the solver paths.                                                                                                                                                     |
| `TRUST_PROXY`                  | _(off)_                                           | `1` behind a reverse proxy: Express reads the client's address from `X-Forwarded-For`.                                                                                                                                                        |
| `NODE_ENV`                     | _(none)_                                          | `production` turns off the server's debug and info messages (the start-up line still prints) and the Swagger UI. Set in the Docker image and by the packaged Electron app.                                                                    |
| `DB_PATH`                      | `./data.db`                                       | SQLite database path.                                                                                                                                                                                                                         |
| `SETTINGS_ENCRYPTION_KEY`      | _(auto in Electron)_                              | Base64-encoded 32-byte key for encrypting secrets (e.g. the API key) in the DB. Electron auto-provisions it via `safeStorage`. For Docker, inject it as a secret if you want at-rest encryption; omit it and secrets are stored in plaintext. |

In the Electron desktop app, `.env` is never loaded. `DB_PATH`, `UPLOADS_DIR`, `STAR_CATALOG_PATH`, and `PORT` are set programmatically by `electron/main.ts` at startup.

### Security headers / CSP

Express (via `helmet`) sends a Content-Security-Policy on every response. It restricts scripts to same-origin (`script-src 'self'`), allows images from same-origin plus `data:`/`blob:` (thumbnails and previews), and fonts from same-origin only (they are bundled with the app). All `fetch`/XHR is same-origin (`connect-src 'self'`). `upgrade-insecure-requests` is intentionally **not** set, so plain-HTTP LAN access works; put the app behind an HTTPS reverse proxy for any internet-facing deployment. The same header is served to the Electron renderer (it loads from this server). The dev-only Swagger UI at `/api/docs` is exempt from the CSP.

---

## Option 5 — Desktop app with Electron

Self-contained desktop app for non-developer astronomers — no terminal or Docker required.

### Architecture

The Electron **main process** (Node.js) starts the Express server internally. The renderer `BrowserWindow` loads `http://localhost:<port>`. Everything is bundled into a single `app.asar`.

```
MyAstroSky.exe
└── app.asar
    ├── electron/main.js       ← Electron entry point, starts Express
    ├── server/ (compiled JS)  ← Express backend
    ├── dist/                  ← Vite-built frontend
    └── public/data/           ← star & DSO catalogs (read-only, ~20 MB)
```

User-writable data lives outside the asar, in the OS user-data directory:

| OS      | Path                                        |
| ------- | ------------------------------------------- |
| Windows | `%APPDATA%\MyAstroSky\`                     |
| Linux   | `~/.config/MyAstroSky/`                     |
| macOS   | `~/Library/Application Support/MyAstroSky/` |

The Electron main process sets `UPLOADS_DIR` and `DB_PATH` env vars pointing there before starting Express.

Error diagnostics logs are written to `<userData>/logs/` as JSON-lines (`.jsonl`) batch files. There are two independent streams in that folder:

- **`my-astro-sky-errors-YYYYMMDD-HHMMSS-mmm.jsonl`** — JavaScript errors: renderer uncaught errors/rejections, Vue component errors, error-toast-reported failures, and main-process `uncaughtException`/`unhandledRejection`.
- **`my-astro-sky-crash-YYYYMMDD-HHMMSS-mmm.jsonl`** — crashes that JS handlers cannot represent in the errors stream: `renderer_process_gone`, `child_process_gone` (GPU/utility), `window_unresponsive`, and `native_crash_detected` breadcrumbs.

Each record carries the error's `code` (one of `ERROR_CODES`, `INTERNAL_ERROR` for a bug) and its `ref`, four characters that the error toast shows as "Ref. CODE · ref" with a copy button: a user quoting the reference leads to the record. A server error answers with the same `ref` (`sendError` in `server/routes/http-errors.ts`), so the toast and the server's log line share it. The `message`, `stack` and `context` of a record pass through `packages/core/src/platform/log-sanitize.ts`: API keys are removed, then (after the path anonymiser) any absolute path and any photo, data or backup file name keeps only its file type (`[file].fits`), a folder becomes `[path]`. A name may hold anything its system allows (spaces, apostrophes, commas, brackets, other scripts); what follows `<home>` and `<tmp>` goes too, as does a quoted relative path with a space or a non-ASCII letter, while the app's own folders (`<app>`, `<userData>`…), module names and media types stay. A name not in quotes takes the words before it with it: when in doubt, more is removed. The sanitizer runs in time linear in the text's length. A log line never carries the user's data: contexts hold ids, counts and kinds, never names, notes, targets or positions (the privacy page promises it).

A server outside the desktop app (Docker, Node.js) has no log file: `logServerError` writes the same category, code and reference to the console, which `docker logs` keeps. The phone keeps its own error log (`apps/mobile/src/error-log.ts`): the last 300 errors in two JSON-lines files of its private folder, never sent anywhere.

(Older single-event files named `my-astro-sky-error-…-xxxxxx.json` from previous versions are still recognized for cleanup.) Each stream rotates to a new file every 100 records and is independent — crashes never disturb the errors stream's rotation.

#### Native crash capture (Crashlytics-style, local-only)

Electron's `crashReporter` is started in [electron/main.ts](../../electron/main.ts) with `uploadToServer: false`, so it captures **native** crashes (segfaults in `better-sqlite3`/`sharp`, renderer/GPU process crashes, OOM kills) that no JS handler can catch. These are written as Crashpad **minidumps** to `<userData>/Crashpad/` and are **never uploaded** — they stay on the user's machine, matching the app's offline, privacy-first design.

Because a native main-process crash kills the process before any JS runs, [electron/error-logger.ts](../../electron/error-logger.ts) scans the crash-dumps directory on the **next** startup and writes a `native_crash_detected` breadcrumb (with the dump filename) to the crash stream — so even hard crashes are discoverable from the same logs folder. A `.crash-seen.json` marker in the logs folder dedupes already-reported dumps.

When the **renderer** crashes (white screen), [electron/main.ts](../../electron/main.ts) logs `renderer_process_gone` and auto-reloads the window to recover. A loop-guard ([electron/crash-reload-guard.ts](../../electron/crash-reload-guard.ts)) caps this at 3 reloads per 60 s; beyond that it stops and shows a Reload/Quit dialog instead of looping.

To diagnose a user's crash, have them use **Open logs folder** (Settings) and send the `logs/` folder: the `native_crash_detected` line says a native crash happened. Never ask for `<userData>/Crashpad/`: a minidump holds what the app had in memory, personal data included, and the privacy page promises it is never sent.

Log files older than 30 days (errors and crash streams alike) and minidumps older than 30 days (`cleanupOldCrashDumpsSafely` in `electron/log-retention.ts`, after their breadcrumb is written) are deleted at app startup.

Important limitation (expected behavior):

- The **Open logs folder** action is available only in the Electron desktop app.
- In browser/web deployments (Docker, Node.js server, hosted URL), this action is intentionally unavailable and this is **not a bug**.
- Reason: opening a local OS folder requires Electron desktop APIs, which are not present in standard browsers.

### Running the desktop app in development

`npm run electron:dev` builds the page into `dist/` and starts the desktop app without packaging it: it uses the development data (`./data.db`, `uploads/`), its own app folder (`%APPDATA%\MyAstroSky-dev` on Windows, for its encryption key, logs and single-instance lock) and the first free port above 3002, so it never touches the installed app's data and runs beside it. Forge rebuilds the main process when a file in `electron/` or `server/` changes, but does not restart it: type `rs` in its terminal, or run the command again. A change to the page also needs the command again. Pass files after `--` to test "Open with": `npm run electron:dev -- -- C:\photos\M31.fit`.

### Building the packages

End-user download, install, and uninstall steps live in [Installing MyAstroSky](/user/installing-app.md) — this section is about producing the packages, for whoever cuts a release.

> **Prerequisites:** `build/icons/` must exist before running `electron:make`. Generate it once with:
>
> ```bash
> npm run generate-icons
> ```
>
> Re-run it any time `public/icon.png` changes. The `build/icons/` directory is not committed to the repo, but
> the script also writes `docs/icon.png` (a committed copy, used by the docs site) — commit that alongside
> your `public/icon.png` change. `ci.yml` fails the build if the two ever drift, since the workflow-free
> GitHub Pages docs site (see [Docs site (GitHub Pages, no workflow)](#docs-site-github-pages-no-workflow))
> has no build step to regenerate it at deploy time.

Generate the platform packages from the repo root:

```bash
npm run electron:make
```

**Linux** — produces two outputs in `out/make/`:

| File                                                 | Corresponds to                          |
| ---------------------------------------------------- | --------------------------------------- |
| `deb/x64/my-astro-sky_<version>_amd64.deb`           | The `.deb` installer end users download |
| `zip/linux/x64/my-astro-sky-linux-x64-<version>.zip` | The portable zip end users download     |

**Windows** — run `npm run electron:make` on a Windows machine (cross-compiling from Linux is not supported by Squirrel). Produces:

| File                                                              | Corresponds to                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| `out/make/squirrel.windows/x64/MyAstroSkySetup.exe`               | The installer end users download                                  |
| `out/make/squirrel.windows/x64/my-astro-sky-<version>-full.nupkg` | Used internally by Squirrel for updates — not needed by end users |

> **Prerequisites on Windows:** Node.js 24.18+, Git, `npm install`, and `npm run generate-icons` (see above).

**macOS** — built per-architecture (`MakerZIP` + `MakerDMG` for `darwin`). The release workflow builds both Apple Silicon (`arm64`, on a `macos-latest` runner) and Intel (`x64`, on a `macos-26-intel` runner). Per architecture it produces:

| File                                                                | Corresponds to                      |
| ------------------------------------------------------------------- | ----------------------------------- |
| `MyAstroSky-<arch>.dmg`                                             | The disk image end users download   |
| `out/make/zip/darwin/<arch>/MyAstroSky-darwin-<arch>-<version>.zip` | The portable zip end users download |

Choose by your Mac: **Apple Silicon (M1/M2/M3+) → `arm64`**, **Intel → `x64`**. An `arm64` build will not run on an Intel Mac.

> **Gatekeeper (unsigned app):** these builds are **not code-signed or notarized** (no Apple Developer ID) — macOS will refuse to open them on first launch. The end-user workaround (right-click → Open) is documented in [Installing MyAstroSky](/user/installing-app.md). This is expected for unsigned apps, not a bug; removing the warning entirely would require an Apple Developer ID ($99/yr) and wiring signing + notarization secrets into the release workflow — currently not planned.

### Implementation notes

### Open with MyAstroSky

The desktop app is listed in the system's "Open with" menu for every format the photo picker accepts (`ANY_PHOTO_EXT_RE`), never as the default app:

- **Windows**: Squirrel starts the app with `--squirrel-install` / `--squirrel-updated` / `--squirrel-uninstall`; `electron/main.ts` then creates or removes the shortcuts (`Update.exe --createShortcut`) and the per-user registry entries built in `electron/open-with.ts` (ProgID `MyAstroSky.Photo` pointing at the Squirrel stub `MyAstroSky.exe "%1"`, plus an `OpenWithProgids` value per extension), and quits.
- **macOS**: `CFBundleDocumentTypes` with `LSHandlerRank: Alternate` in `forge.config.ts`; files arrive through the `open-file` event.
- **Linux (deb)**: the maker's `mimeType` list; file managers may pass `file://` addresses, turned back into paths.

The app holds a single-instance lock: a second launch passes its files to the running app (`second-instance`) and quits before starting a server. Paths arriving within 300 ms form one batch, because Explorer may start one process per selected file. The main process sends only each file's name and a one-time `myastrosky-opened://` link (`createOpenedFileLinks` in `electron/open-with.ts`), which streams the file from disk; it never copies the bytes over IPC, where one message cannot carry a large FITS stack. The server's `connect-src` lists that scheme. The page takes the links through `electronAPI.takeOpenedFiles()` (those opened at launch) and `onOpenedFiles` (later ones); `src/open-with.ts` opens "Ajouter des photos" with them, after the "show the existing photo or add it as new" question for a single file named like a photo already added (`findPhotoWithFileName` in `@myastrosky/core/photo-name-match`).

The phone app (Android) receives files the same way through `VIEW`, `SEND` and `SEND_MULTIPLE` intent filters in `AndroidManifest.xml`. `OpenedFilesPlugin.java` keeps the intent's addresses and copies the files into the app's cache when `apps/mobile/src/open-with.ts` takes them. FITS and XISF have no common MIME type, so the filters also accept `application/octet-stream`, and the page skips any file whose name is not a photo format.

### Node.js version constraint (Electron packaging)

Node.js v24.16.0 introduced a regression in stream destruction propagation (`stream: propagate destruction in duplexPair`) that broke `fd-slicer` 1.1.0, an abandoned library (last release 2018) used by `yauzl`, which `extract-zip` depends on. The symptom was Electron packaging (`electron:make`) hanging indefinitely on the "Copying files" step — `openReadStream` would never emit `data`, `end`, or `error`.

The regression was reverted upstream and confirmed fixed in **Node.js 24.18.0** ([nodejs/node#63487](https://github.com/nodejs/node/issues/63487), now closed). A previously applied `patch-package` patch that swapped `extract-zip`'s implementation for `unzipper` is no longer needed and has been removed — `npm run electron:make` uses stock `extract-zip` again.

**Do not build on Node 26.1.0+**: a similar zip-extraction hang has been reported there ([max-mapper/extract-zip#154](https://github.com/max-mapper/extract-zip/issues/154), open as of June 2026). Stick to **Node.js 24.18+ (24.x line)** for packaging until that issue is resolved.

### The Seiza solver and its star file

The solver is a small Rust program around the [Seiza](https://github.com/theatrus/seiza) library: its source is in `native/seiza-solver/`, and the server and the phone app run it as a separate program. Its star file (83 MB, made from Gaia DR3) is not in this repository. The apps read both from two git-ignored folders; they build without them, and the solver is then greyed out ("star file not included").

| Folder                  | Holds                                                                            | Used by                                                                        |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `build/solver/`         | `seiza-solver` (`.exe` on Windows), `gaia-stars.bin`                             | the server in development, and `forge.config.ts`, which ships it as a resource |
| `build/solver-android/` | `jniLibs/arm64-v8a/libseiza_solver.so`, `assets/gaia.stars` (the same star file) | the Android build                                                              |

- `npm run solver:build` builds the program for this computer, and `npm run solver:build -- android` the phone's, with a copy of the star file. Both need [Rust](https://rustup.rs) (the version is in `rust-toolchain.toml`); the phone's also needs [zig](https://ziglang.org), in the `PATH` or given as `ZIG`.
- `cargo test`, run in `native/seiza-solver/`, tests the reading of the star file and of the arguments.

The star file is not a public download. To build the apps with Seiza, either contact the owner of this repository, or make your own from ESA's Gaia archive (it needs Python with numpy, about 1 GB of disk, and hours of download):

```bash
python native/seiza-solver/make-star-file.py fetch gaia-areas
mkdir -p build/solver
python native/seiza-solver/make-star-file.py pack gaia-areas build/solver/gaia-stars.bin
```

Put it in `build/solver/` before `npm run solver:build -- android`, which copies it for the phone.

The star file is derived from ESA Gaia data under CC BY-NC 3.0 IGO: it is credited in the apps' data credits (ESA/Gaia/DPAC), and it may only be shared free of charge.

### Platform notes

|                     | Linux                 | macOS                  | Windows                |
| ------------------- | --------------------- | ---------------------- | ---------------------- |
| Seiza (shipped)     | ✅                    | ✅                     | ✅                     |
| solve-field         | ✅                    | ❌ (not available)     | ❌ (not available)     |
| ASTAP               | ✅ `install-astap.sh` | install from hnsky.org | ✅ `install-astap.ps1` |
| nova.astrometry.net | ✅                    | ✅                     | ✅                     |

`/api/config` returns only `starCatalog`. The UI derives solver availability from `GET /api/settings` (`getSolverAvailability()` in `src/api.ts`): a solver is enabled only when its path (`SOLVE_FIELD_PATH`, `ASTAP_PATH`) or the astrometry.net API key is set (for Seiza, when `seizaIncluded` says the copy has it), and the batch modal disables the others. `/api/settings` also returns `isWindows` (`process.platform === 'win32'`), used by the solver settings modal.

### ASTAP on Windows

`scripts/install-astap.ps1` is the native Windows installer. It prompts for an install directory, downloads `astap_cli.exe` and the D50 star catalog from SourceForge, and instructs the user to set the path in the app Settings.

The ASTAP binary path is stored in the settings DB as the `ASTAP_PATH` setting (read by `server/astap.ts` through the settings service). The Linux default (`/opt/astap/astap_cli`) does not apply on Windows — users must set the path explicitly via Settings after running the installer.

The macOS column remains manual (no script yet); users download from [www.hnsky.org/astap.htm](https://www.hnsky.org/astap.htm) and configure the path in Settings.
