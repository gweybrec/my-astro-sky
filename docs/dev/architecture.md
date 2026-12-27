# Architecture

**MyAstroSky** is a web app for overlaying astrophotographs onto an interactive sky map. The frontend renders stars on an HTML5 Canvas using stereographic polar projection, while uploaded photos are drawn over it by WebGL, each where its sky model puts it (from the reference points of a plate solution, stars identified by hand, or a manual placement). A Targets tab recommends DSOs to image tonight based on gear, location, and sky conditions.

## Frontend (`src/`)

- **Canvas layer** (`sky-map.ts`): Renders ~5000 stars with B-V color, 12,000+ DSOs with type-specific styling, constellation lines/names, RA/Dec grid. Handles zoom (wheel) and pan (drag). Fires `onViewChange` callback on every view update for photo transform recomputation. `SkyMap` itself is a thin shell — it owns the view, the display settings and the `render()` orchestrator, and delegates everything else to focused modules:
  - `sky-map-types.ts` — frame/callback types, imported by anything that needs the shapes without the canvas class.
  - `sky-scene.ts` — the per-frame render context (`SkyScene`). `SkyMap.buildScene()` gathers everything the draw passes read, so an off-screen export is just a scene with a different `ctx`/`view`/layer flags instead of a temporary mutation of the live map.
  - `sky-scene-render.ts` / `sky-frame-render.ts` — the draw passes (stars, DSOs, labels, Moon/Sun/planets; frames, photo outlines, terrain, cardinals, region polygons).
  - `sky-map-events.ts` — pointer/keyboard routing and the pan state, with the gesture precedence rules.
  - `frame-controller.ts` — the interactive FOV-frame state machine (drag, pin, snap, merge, resize).
  - `sky-hit-test.ts` — star/DSO hover indexes and the `findClosest*` queries.
  - `dso-render-select.ts`, `star-budget.ts`, `star-sprite-atlas.ts`, `hover-resolve.ts`, `sky-region-draw.ts` — density gating, the sprite atlas rebuild policy, tooltip resolution, and the freehand region gesture.
- **Photo layer** (`photo-overlay.ts`, extending `packages/render/src/photo-layer.ts`): each photo is drawn by WebGL (`photo-gl.ts`) on one canvas over the map, as a mesh of its sky model in the map's projection (see [Photo placement](#photo-placement)); its `<img>` stays out of the page and only loads the picture, and its `display` says whether the photo is shown. Without WebGL the `<img>` is shown instead, moved by the CSS matrix that best follows the model. On view change only the view matrix changes; the meshes are recomputed when the projection does. LOD: a photo shows its thumbnail, its medium-sized copy or its full picture depending on its size on screen (see [Sky map pan/zoom freeze + LOD](#sky-map-panzoom-freeze-lod)). `photo.width` (authoritative DB value) is always used for matrix math — never `imgEl.naturalWidth` — so LOD swaps do not disturb hit-testing or transform accuracy. Manages:
  - `openManualIdentifyModal()` — the manual star-identification sub-modal launched per-card from the batch upload flow (user clicks photo pixel → searches for matching star / enters RA-Dec / picks on map; "Validate" enabled at 2+ identified points). No solve buttons or metadata — those live in the batch card. Resolves with correspondences, a free-drag hand-off, or cancel.
  - Manual placement mode (`openManualPlacement()`: drag photo, rotate/zoom sliders, mirror X/Y toggles)
  - Photo repositioning (re-enter manual placement for existing photo, extracts current transform)
- **Photo upload UI** (`components/modals/BatchUploadModal.vue`, `BatchListRow.vue`, `BatchPhotoDetail.vue`, `BatchMultiEdit.vue`, `BatchSolveStatus.vue`): the single "Ajouter des photos" window. A list of the photos (filters, tick boxes, its solver, a placement chip and a saving chip each) and the selected photo: its state, equipment and labels, its solver (`BatchItem.solver`: one chosen of those of this computer and astrometry.net; none when this computer has none, never online by default), the other placement methods (an already solved file, identify 3 stars, place by hand, re-use an astrometry.net solution) and its other metadata. "Résoudre N photos" runs each photo's own solver, and says beside it how many stay on the computer and how many are sent (`solvePlan`, `batch-utils.ts`). Two or more ticked photos are edited together (`BatchMultiEdit`). "Enregistrer N photos" stores them placed or not, without closing the window (`batch-place.ts`); a photo not placed waits "À placer" in the gallery, its astrometry.net solve kept with it (`Photo.onlineSolve`) and asked about again by `@myastrosky/app-state/stored-solve`: once per photo at start-up (the phone: whenever the gallery is shown), three photos at a time, so that a solve astrometry.net has not finished holds no other back; "Récupérer le résultat d'astrometry.net" follows it for up to 15 minutes. "Terminer" closes it. The photos not stored yet are kept in the browser's IndexedDB as they change (`batch-keep.ts`: their files once, their state on each change) until they are stored or given up; when the app is closed or killed, the next start opens the window again with them, follows an astrometry.net solve again from its submission, and puts a local solve back to solve.
- **Gallery view** (`gallery.ts`): Grid view of all photos. Click photo → navigate to map location. Smart sorting by catalog name (M1, M31, M100, M101...). Lazy-loads images: grid items are built as shells first; an `IntersectionObserver` sets `img.src` (using `thumbFilename` when available, else full-res `filename`) only when the item enters the scroll container viewport. The observer is recreated on each render; the previous one is always disconnected first.
- **Targets view** (`targets-view.ts`): Full-screen panel for DSO target recommendations. Features:
  - Gear preset selector (telescope + camera combos defined in `gear-presets.ts`)
  - Observatory selector (the search's position, horizon and, on the _Observatory_ side of the observable sky, its sky region)
  - Date picker for the observation night
  - Collapsible filter form: DSO type, horizon direction chips, rating/difficulty/catalog chips, exclude oversized toggle
  - "Best targets" button (sorted by composite score) and "Random targets" button (shuffled pool)
  - Paginated results grid (page size dropdown + `« ‹ [pages] › »` navigation)
  - Sort bar: score, altitude, transit time, magnitude, size, FOV fit, name, rating, difficulty
  - Each result card shows: object name, type chip, constellation, magnitude, size, rating stars, difficulty dots, imaging recipe (filters + integration time estimate), max altitude, transit time
  - Each result card has an Edit button wired to `onEditDSO: ((dso: DSO) => void) | null` callback (opens the DSO editor modal)
- **Observatories** (`observatory-ui.ts`, `components/observatories/`): the list, the editor and the goto initialisation window, and `ObservatorySelect` (the picker of the Targets form, the plans, the photo editors and the sky map's time control). The data is the `observatories` table (service `packages/core/src/services/observatories.ts`, store `@myastrosky/app-state/stores/observatories`); each observatory keeps its own terrain horizon (column `horizon_json`, shown through `stores/horizon-profile.ts`), time zone and optional sky region. Screens that keep a copy of an observatory's position (the sky map, the Targets settings) follow a change through the store's `onChanged` (`observatoryChanged` in `observatory-ui.ts` and the phone's `observatories.ts`), and a search reads the position from the observatory itself (`withObservatoryPlace`, `packages/core/src/observatory-site.ts`). `@myastrosky/app-state/observatory-startup` turns the single location of earlier versions into observatories once (resuming a move that stopped half-way). The goto page's figures come from `packages/core/src/goto-init.ts` (sidereal time, Julian date, precessed pole star and its place on the polar-scope dial, time zone with its standard offset and summer time); its clock from `stores/precise-clock.ts` over `packages/core/src/precise-clock.ts`, fed by `/api/clock` (desktop) or the phone's native `PreciseClock` plugin (time server and GNSS time).
- **Live plan** (`live-plan-panel.ts`): tonight's plan followed in real time inside its plan section (start button, live card, alerts, locked night/setup/location, the target being imaged lit), refreshed in place by a watch on `useLivePlanStore` (rebuilding the plans view would fold every plan). The schedule, status, alerts and Skip / +10 min live in `packages/core/src/targets/live-plan.ts`; the desktop raises the alerts as system notifications on timers while the app is open (`packages/render/src/live-alerts-web.ts`).
- **Projection** (`projection.ts`): Stereographic polar projection with North Celestial Pole at center, celestial equator at r=1. `project(ra°, dec°)` → `(x, y)` in projection space; viewport transform converts to canvas pixels.
- **Affine** (`affine.ts`): Solves affine transforms from correspondences:
  - 3-point exact: 3×3 system for 6-DOF transform (rotation, scale, translation, shear)
  - N-point least squares: Overdetermined system for N≥4 points (minimizes residuals)
- **Star catalog** (`star-catalog.ts`): Loads d3-celestial JSON from `public/data/`, indexes stars by HIP number for fast lookup.
- **DSO catalog** (`dso-catalog.ts`): Loads 12,000+ DSOs (OpenNGC + Messier + IC + Sharpless SH2 + LBN + LDN + vdB) from `public/data/dso.json`. Type-specific rendering. Exports `DSO_CATALOGS_ALL` constant. Manages a **user override system** for runtime DSO metadata edits:
  - On load, captures a `DSOBaseValues` snapshot (ra, dec, names, constellation, rating, difficulty, type) for every DSO into an in-memory `baseValues` map.
  - Loads any persisted server-side overrides via `getDsoOverrides()` and applies them immediately.
  - `applyAndStoreSingleOverride(id, override)` — applies a `DSOUserOverride` in-memory and records it locally.
  - `resetDsoToBaseValues(id)` — reverts a DSO to its catalog snapshot.
  - `getDSOCatalogBaseValues(id)` — returns the original catalog values for a DSO (used to pre-fill the editor form on reset).
  - `reloadUserOverrides()` — re-fetches all overrides from the server and re-applies them (called after import).
- **DSO editor** (`dso-editor.ts`): Modal for editing any DSO metadata field at runtime — names (FR/EN/ES/DE), RA, Dec, constellation, rating (1–5), difficulty (1–5), type. Saves the override to the server via `upsertDsoOverride` and applies it in-memory immediately. The "Reset to defaults" button fills the form with the original catalog values without closing; clicking Save then deletes the override.
- **Target recommender** (`target-recommender.ts`): `recommendTargets(dsos, preset, location, dateNight, limit, options)` scores and filters DSOs for a given night:
  - kept when it spends an hour between the minimum and maximum altitude (a peak above the maximum is fine)
  - 45% altitude score (by airmass, full from 50°)
  - 35% FOV fit score (best when object spans 15–70% of the frame at its best angle, along the diagonal when long and thin; up to 10 % larger still fits, 25 % on a smart telescope)
  - 20% brightness score (margin below gear limiting magnitude; the difficulty when no magnitude is known)
  - the sum multiplied by a difficulty factor (×1 at 1/5 down to ×0.6 at 5/5) and a rating factor (×1 at 5★ down to ×0.6 at 1★); ranked by score alone
  - Pre-filters by magnitude limit, minimum altitude 30°, declination quick-filter
  - `options.allowOversized = true` keeps objects larger than the frame up to a 3×3 mosaic, with a FOV fit that falls with the panel count
- **Gear presets** (`gear-presets.ts`): Defines `GearPreset` interface and `GEAR_PRESETS` array. Each preset encodes aperture, focal length, sensor size, pixel size, mono flag. Exports `fovDeg()`, `pixelScaleArcsec()`, `limitingMag()`.
- **Gear catalog** (`gear-catalog.ts`): Lazy-cached loaders for the four built-in equipment catalogs served from `resources/*.json` — `getTelescopes()`, `getCameras()`, `getAccessories()`, `getFilters()` — plus their `*Data` types and `*Label()` display helpers. Telescope + camera + accessory form a **gear setup**; **filters are not** — a filter is picked per photo integration row and per plan observation window. Filter-specific helpers: `filterLabel(f)` resolves the display/lookup name by precedence `astrobin_name → spcc_name → model` (unique across the catalog, enforced by `tests/unit/filters-json-schema.test.ts`); `resolveCatalogFilter(name)` / `catalogFilterColor(name)` map a stored name back to its catalog entry / `color`; `getHiddenFilterIds()` / `setHiddenFilterIds()` persist the user's "owned filters" selection in localStorage (`myastrosky-hidden-filter-ids`); `getVisibleFilterEntries()` feeds the autocomplete (catalog minus hidden). Each filter carries a `color` (`#rrggbb`) seeded by `scripts/seed-filter-colors.mjs`; `filterBadgeColors()` in `color-utils.ts` derives the badge bg/text/border from it, applied via `.filter-catalog` custom properties (POI-chip pattern). Generic band names (`Ha`, `L`…) keep their legacy `.filter-{key}` token colours — no catalog product is allowed to collide with one. **Smart telescopes** (`is_smart_telescope`) have a sealed-in sensor: never read a gear setup's `cameraId` directly — go through `resolveSetupCamera(telescope, cameras, cameraId)`, which substitutes the scope's `integrated_camera_id`. The camera picker is disabled for those scopes, so a stored `cameraId` there is meaningless (setups saved before this resolver existed carry the alphabetically-first catalog camera, which made every smart scope of a given focal length render the same wrong FOV). `tests/unit/gear-catalog-integrity.test.ts` validates the shipped catalogs: every `integrated_camera_id` resolves, sensor dimensions agree with resolution × pixel size, and each smart scope's computed FOV matches its published spec.
- **Imaging recipe** (`imaging-recipe.ts`): `recommendRecipe(dso, preset)` returns heuristic filter + integration time recommendations (LRGB vs narrowband, sub-exposure length, sub count).
  - **Total integration time** is driven by `dso.difficulty` (1–5), independent of filter choice. Reference aperture is 200 mm; aperture scaling uses exponent 1.5 (softer than physical quadratic). Base hours at 200 mm: difficulty 1 → 0.25 h, 2 → 0.75 h, 3 → 2.5 h, 4 → 5 h, 5 → 12 h. Clamped to [0.15 h, 12 h]. Falls back to magnitude-band estimate when `difficulty` is null.
  - **Filter choice** is separate: emission types (EN/PN/SNR) → Ha+OIII(+SII for non-PN); others → LRGB. Color/built-in cameras always use RGB. `totalHours` is distributed proportionally across the chosen filters.
- **Mosaic geometry** (`mosaic.ts`): Pure tangent-plane (gnomonic) mosaic math backing the mosaic planner — `planGrid()`, `tileCenters()`, `mosaicBounds()`, `autoRegionForDso()`, `framePointToSky()`/`skyToFrameOffset()` (offset round-trip), `mosaicShapeFromOffsets()`, `addCandidateOffsets()`. Mosaics render as one interactive "outline" frame (`mosaic:<plan>:<id>`) plus faint tile frames (plan entries tagged with `mosaic_id`); interactions route through the standard frame code in `fov-frames` store + `sky-map.ts`.
- **Astro time** (`astro-time.ts`): Pure-JS astronomical time utilities (Meeus). `dateToJD()`, `gmstHours()`, `lstHours()`, `twilightWindow()` (astronomical twilight start/end for a given night/location).
- **Sky geometry** (`sky-geometry.ts`): `altAzFromRaDec()`, `maxAltDuringWindow()`, `mightBeVisible()` — altitude/azimuth computation, transit time search, declination pre-filter.
- **Spatial index** (`spatial-index.ts`): 2D spatial bucketing for fast nearest-DSO lookup on canvas clicks.
- **Search** (`search.ts`): Unified fuzzy search for both stars and DSOs by name, with scoring and brightness boost.
- **Thumbnail worker** (`thumbnail-worker.ts`): Vite web worker. Receives `{ id, file, maxWidth }`, uses `createImageBitmap` + `OffscreenCanvas` to resize the image off the main thread, posts back `{ id, blob }`. Instantiated lazily via `getWorker()` inside `src/lazy-image.ts` so the module loads cleanly in Vitest/happy-dom where `Worker` is not defined.
- **Lazy image helper** (`lazy-image.ts`): Two exports used across the app. `generateThumbnail(file, maxWidth)` posts to the thumbnail worker and returns a blob URL promise. `createLazyObserver({ scrollRoot, rootMargin, onVisible, onHidden })` wraps `IntersectionObserver` for viewport-based lazy loading.
- **Toast** (`toast.ts`): Lightweight toast notification system.
- **API client** (`api.ts`): HTTP client for backend API. Functions: `uploadPhoto()`, `getPhotos()`, `deletePhotoAPI()`, `solveWCS()`, `solveASTAP()`, `submitAstrometryJob()`, `pollAstrometryJob()`. DSO override functions: `getDsoOverrides()` (fetch all), `upsertDsoOverride(id, data)`, `deleteDsoOverride(id)`. Export/import: `exportData(options: ExportOptions, ids: string[])` builds a ZIP with configurable content; `importData(file, strategy, overrides?, skipDsoOverrides?)` uploads a bundle. `ExportOptions`: `{ includeImages?, includeMetadata?, includeDsoOverrides? }`. `parseServerError(data, fallbackKey)` — translates a server `{ code, error }` response into a user-facing string: first tries `t('serverErrors.' + code)` (i18n key); if the code has no translation it falls back to `data.error`; if neither is present it falls back to `t(fallbackKey)`.
- **UI** (`ui.ts`): Side panel with sections:
  - Photos section: Photo list with thumbnails, visibility toggles, gear popup (opacity, z-order, reposition, delete)
  - Search section: Unified star/DSO search with dropdown results, navigate to object
  - Display section: All toggles (stars, DSOs, constellations, grid, labels, tooltips) and sliders (magnitude, opacity, counts)
  - View mode toggle: Switch between Map, Gallery, and Targets modes
  - DSO info panel (shown on canvas click): Edit button opens the DSO editor modal
  - Export modal: content checkboxes (photo metadata, DSO metadata overrides) + per-photo image selection; images are included for every checked photo
  - Import modal: conflict strategy radio buttons + "Skip DSO metadata overrides" checkbox
- **View modes** (`types.ts`): Three modes — `'skymap'` (default), `'gallery'` (photo grid), `'targets'` (recommendation panel).

## Backend (`server/`)

Express 5 server with multiple modules:

- **`index.ts`**: The entry point. Loads `dotenv`, calls `createApp()` and listens on `PORT` (default 3002) at `HOST` (`127.0.0.1`, or `0.0.0.0` in production; always `127.0.0.1` in Electron). Port 3001 is reserved for the installed desktop app: the server refuses it unless it runs in Electron or with `NODE_ENV=production` (Docker), and fails to start instead of carrying on when its port is taken. It holds no route.
- **`app.ts`**: Builds the Express app: helmet/CSP, compression, JSON body parsing, static serving of `dist/` and `/uploads`, the `/api` rate limiter, the mount block of the domain routers, then (inside the async `createApp()`) the dev-only Swagger UI, the SPA fallback and the global error handler. It does not listen.
- **`server-paths.ts`**: Exports `SERVER_DIR`, `UPLOADS_DIR`, `INCOMING_DIR`, `RESOURCES_DIR`, `SOLVER_DIR`, `DIST_DIR` and `SWAGGER_JSON_PATH` (`UPLOADS_DIR`, `INCOMING_DIR`, `RESOURCES_DIR`, `SOLVER_DIR` and `DIST_DIR` are overridable by env var).
- **`routes/`**: One Express router per domain, each exported as `<name>Router` and mounted without a prefix in `app.ts`. The `@swagger` comment of each route sits next to it.

  | File                | Router                | Serves                                                                                                                                      |
  | ------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
  | `stars.ts`          | `starsRouter`         | `/api/stars/search`, `/api/stars/nearby`, `/api/stars/:hip` (server star catalog)                                                           |
  | `identify.ts`       | `identifyRouter`      | `/api/skybot/conesearch`, `/api/tns/conesearch`, `/api/comets/elements` (object identification)                                             |
  | `horizon.ts`        | `horizonRouter`       | `/api/horizon` (horizon profile lookup) and `/api/elevation` (ground elevation of a place)                                                  |
  | `settings.ts`       | `settingsRouter`      | `/api/version/latest`, `/api/config`, `/api/settings`, the `/api/settings/probe-*` solver/dir checks                                        |
  | `gear.ts`           | `gearRouter`          | telescopes, cameras, accessories, filters, custom gear and gear setups                                                                      |
  | `dso-overrides.ts`  | `dsoOverridesRouter`  | `/api/dso-overrides` CRUD                                                                                                                   |
  | `poi-categories.ts` | `poiCategoriesRouter` | `/api/poi-categories` CRUD                                                                                                                  |
  | `sky-regions.ts`    | `skyRegionsRouter`    | `/api/sky-regions` CRUD                                                                                                                     |
  | `observatories.ts`  | `observatoriesRouter` | `/api/observatories` CRUD (named observing sites)                                                                                           |
  | `clock.ts`          | `clockRouter`         | `/api/clock` (true time from an online time server, NTP via `server/ntp.ts`)                                                                |
  | `plans.ts`          | `plansRouter`         | `/api/plans` and their entries and mosaics                                                                                                  |
  | `photos.ts`         | `photosRouter`        | `/api/photos` upload, list, order, delete, manual placement and metadata; `DELETE /api/photo-metadata`                                      |
  | `solved-import.ts`  | `solvedImportRouter`  | `POST /api/solve-wcs` (WCS from FITS/TIFF headers) and `POST /api/photos/convert` (TIFF/FITS to PNG)                                        |
  | `seiza-solve.ts`    | `seizaSolveRouter`    | `/api/solve-seiza` (the solver shipped with the app: submit, poll, cancel)                                                                  |
  | `local-solve.ts`    | `localSolveRouter`    | `/api/solve-astap` and `/api/solve-field` (local solvers: submit, poll, cancel)                                                             |
  | `nova-solve.ts`     | `novaSolveRouter`     | `/api/solve-plate`, `/api/solve-plate/resume`, `/api/astrometry/submissions`, `/api/astrometry/reuse` (astrometry.net online)               |
  | `backup.ts`         | `backupRouter`        | `POST /api/export`, `POST /api/import/preview`, `POST /api/import`                                                                          |
  | `shared-skies.ts`   | `sharedSkiesRouter`   | `/api/shared-skies/…`: preparing and downloading a share, inspecting and opening a package, the visits (see [shared-sky.md](shared-sky.md)) |

  `routes/shared.ts` holds what several routers share (allowed file extensions, `sanitizeIntegrationRows`, `isElectron`, the in-memory rate limiter and its limits, the multer setup). `routes/http-errors.ts` holds `sendError`, which most routers' `catch` blocks call: a `DomainError` becomes the HTTP status of its kind (400, 404, 409, 429, 502), anything else a 500 with the code `INTERNAL_ERROR`; failures that are not the user's doing are logged with a reference returned in the response.

- **Notable routes** (details; the table above is the full map):
  - `POST /api/photos` — Upload; the file is stored as it is, without its GPS position; Sharp re-encodes it only to apply an EXIF rotation or when its content is not the format of its extension (no resizing — the original resolution is kept); generate `{uuid}_thumb.jpg` (400 px, JPEG q75) via Sharp, and `{uuid}_medium.jpg` (2048 px, JPEG q85) when the longer side is over 3072 px, scale correspondences proportionally, store in SQLite + disk; returns `thumbFilename` in response. A photo not placed may carry its astrometry.net solve in an `onlineSolve` field (JSON), stored in the same request so the photo is never stored without it (ignored for a placed photo). Sharp errors on invalid/corrupt image files return **HTTP 400** with `{ code: 'INVALID_IMAGE' }` rather than 500.
  - `GET /api/photos` — List all photos with correspondences
  - `DELETE /api/photos/:id` — Delete photo file, its `_thumb.jpg` sibling and its `_medium.jpg` copy when it has one
  - `POST /api/photos/make-mediums` — Make the missing medium-sized copies (photos stored before copies existed, restored from a backup, or whose copy failed); the apps call it at start-up after `repair-sizes`
  - `PATCH /api/photos/:id/manual-placement` — Update manual placement parameters for photo repositioning
  - `POST /api/solve-wcs` — Extract WCS metadata from FITS/TIFF headers (an unsolved file still gets its size, capture data, check facts and header cards)
  - `GET` / `PUT /api/photos/:id/fits-headers` — The header cards of the file a photo's data was read from (stored apart from the photo list)
  - `POST /api/solve-astap` — Run ASTAP local plate solver
  - `POST /api/solve-plate` — Submit job to astrometry.net
  - `GET /api/solve-plate/:jobId` — Poll astrometry.net job status
  - `POST /api/solve-plate/resume` — Follow again a submission sent earlier, under a new job (the jobs are lost on a restart). It takes the picture's size, not the picture (nothing is sent again), and an optional `budgetMs` (0: ask once where it stands)
  - `GET /api/stars/search?q=...` — Deep star search (server catalog mag ≤14)
  - `GET /api/dso-overrides` — Return all user DSO overrides as `{ [id]: DSOUserOverride }`
  - `PUT /api/dso-overrides/:id` — Upsert a single DSO override; validates RA ∈ [0, 360) and Dec ∈ [−90, 90], returning HTTP 400 with `{ code: 'INVALID_DSO_RA' }` or `{ code: 'INVALID_DSO_DEC' }` if out of range
  - `DELETE /api/dso-overrides/:id` — Delete a single DSO override
  - `POST /api/export` — Build and stream a ZIP with configurable content (images + their `_thumb.jpg` siblings when present, photo metadata JSON, `dso-overrides.json`). The photo metadata manifest uses format `{ manifestVersion: 1, photos: [...] }` (see [Export manifest versioning](#export-manifest-versioning) below).
  - `POST /api/import` — Import a `.zip` or `.json` bundle; reads `thumbFilename` from manifest; regenerates any missing `_thumb.jpg` files with Sharp after import; respects `strategy` (skip/replace) and `skipDsoOverrides` flag. Accepts both the legacy bare array manifest and the new versioned manifest. **Setups on import:** a ticked plan brings its setup (and the custom gear that setup uses, when the bundle has them and this machine does not), and a setup identical to a local one (same id, else same name, with equal name, telescope, camera and accessory) is not imported: the plans are pointed at the local setup. A setup that differs from a local one follows the `setupConflicts` form field (`{ "<bundle setup id>": "replace" | "keepBoth" | "skip" }`); with no choice sent it is replaced when ticked and skipped when only a plan pulled it in. `POST /api/import/preview` reports each setup's `conflict` (`none`, `identical`, `different`) and `localId`, and each plan's `setupId`.

#### Rate limiting

Express in-memory rate limits protect all API routes (global) and the `POST /api/photos` upload route (stricter). Two env-var controls:

- **`network-guard.ts`**: who may call the server, which has no login: the `Host` check against DNS rebinding (this computer, IP addresses, `ALLOWED_HOSTS`) and the this-computer-only limit on the solver probes and program paths. Rules in [distribution.md](distribution.md#option-3--local-network-sharing).
- **`TRUST_PROXY=1`** (or `true`): call `app.set('trust proxy', 1)` so Express resolves the real client IP from `X-Forwarded-For`. Required when running behind a reverse proxy (Docker Compose with Nginx, etc.). Without it, every request would appear to come from `127.0.0.1` and the rate limiter would treat all users as one.
- **Electron**: when the Express server is loaded inside the Electron main process (`process.versions.electron` is set), rate limiting is disabled entirely. The app is single-user/local so limits would only hurt the user.

- **`db.ts`**: SQLite (better-sqlite3, WAL mode) with tables:
  - `photos`: id, filename, originalName, width, height, displayOrder, createdAt, thumb_filename, medium_filename (the medium-sized copy, null when the picture is small or the copy is not made yet), quarter_turns (how many quarters to the right the photo is shown turned: "Faire pivoter à droite" changes only this, never the file, its thumbnail or what is measured in their pixels; screens that show the photo flat work with `photoAsShown`)
  - `star_correspondences`: id, photoId, pointIndex, photoX, photoY, starHip, starName, starRa, starDec
  - `dso_overrides`: id (TEXT PRIMARY KEY), data (TEXT — JSON-serialised `DSOUserOverride`)
  - `schema_version`: single-row table tracking the migration version (see `db-migrations.ts`)
  - Photo + correspondences inserted in transaction
  - DSO override CRUD: `getDsoOverride(id)`, `getAllDsoOverrides()`, `upsertDsoOverride(id, data)`, `deleteDsoOverride(id)`
- **`db-migrations.ts`**: Exports `applyMigrations(db)`. Creates the `schema_version` table on first run, then executes each pending migration in version order and updates the row after each. All historical `ALTER TABLE` additions are consolidated in migration 1 (idempotent via try/catch). Future schema changes go in as migration 2, 3, etc. Accepts any `Database.Database` instance so it can be tested against an in-memory DB without side effects. A failing migration throws a `DatabaseUpdateError` (from `@myastrosky/core/db/schema`); the Electron app then offers a full backup through `backup-without-updates.ts`, which builds the services (`create-server-services.ts`) on the database without updating it.
- **`seiza.ts`**: the Seiza solver shipped with the app — runs it with the hints and reads its answer through `@myastrosky/core/seiza`, which the phone app uses too. `isSeizaIncluded()` is false in a copy of the app without the program or its star file ([distribution.md](distribution.md#the-seiza-solver-and-its-star-file))
- **`astap.ts`**: ASTAP CLI integration — spawns subprocess, writes temp file, parses .ini solution, generates correspondences from WCS. Sets `LC_ALL=C` and `LANG=C` in the subprocess environment to normalise the decimal separator (prevents comma-vs-dot locale issues in parsed coordinates). Logs the ASTAP binary version (`-v`) once per binary path on first use.
- **`solve-field.ts`**: solve-field (Astrometry.net local) integration — same locale normalisation (`LC_ALL=C`, `LANG=C`) and one-shot version logging (`--version`) per binary path.
- **`astrometry.ts`**: Astrometry.net online API wrapper — job submission with hints (position, FOV), polling with exponential backoff, calibration parsing
- **`wcs-reader.ts`**: WCS metadata extraction from FITS/TIFF — parses headers (CRPIX, CRVAL, CD/PC matrix, CDELT, CROTA), transforms pixel→RA/Dec using WCS formulas (with SIP distortion); re-exports core's `wcsToCorrespondences`, which takes 9 reference points spread over the photo (corners, edge middles, centre) and checks them with `checkReferencePoints` (`packages/core/src/reference-points.ts`)
- **`import-utils.ts`**: Shared helpers for the import/export pipeline. `parseManifestPhotos(parsed)` accepts both the legacy bare-array manifest and the versioned `{ manifestVersion, photos }` object; returns an empty array for unrecognised input. `validateDsoOverrideCoords(data)` checks RA/Dec ranges and returns an `{ error, code }` object or `null`. `planSetupImportActions(...)` is the pure decision behind the setups rule above (per setup: import, replace, keepBoth, useLocal or skip; the plan remapping; the extra custom gear to import); `classifyBundleSetup(...)` is its `none`/`identical`/`different` comparison, also used by the preview.
- **`star-search.ts`**: Server-side deep catalog search (stars.14.json, ~118k stars, mag ≤14) for sparse fields (galaxies, high declination)

### Export manifest versioning

The `POST /api/export` route wraps the photo array in a versioned envelope:

```json
{ "manifestVersion": 1, "photos": [ ... ] }
```

This allows `POST /api/import` to distinguish future format changes from the original bare-array manifests produced by older exports. `parseManifestPhotos(parsed)` in `server/import-utils.ts` handles both:

- **Legacy format** (bare array `[...]`) — returns the array directly
- **Versioned format** (`{ manifestVersion, photos: [...] }`) — returns `photos`
- **Unrecognised input** — returns `[]` (import proceeds with zero photos rather than crashing)

`manifestVersion` is intentionally a plain integer with no semver meaning. When the schema changes incompatibly in the future, increment it and add a new branch to `parseManifestPhotos`.

## Electron vs. web mode

The app ships in two forms: a **web app** (`npm run dev` / Docker) and an **Electron desktop package** (`npm run electron:make`). The same frontend and Express server code runs in both, but several behaviours differ based on runtime detection.

### Detection mechanism

| Context                        | How detected                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Electron (renderer / frontend) | `(window as any).electronAPI` is defined — set by `contextBridge.exposeInMainWorld` in `electron/preload.ts` |
| Electron (Express / backend)   | `!!process.versions.electron` is `true` — set automatically by the Electron runtime                          |
| Web / dev mode                 | Both are absent / falsy                                                                                      |

### Features visible only in Electron

| Feature                             | Where                     | Details                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **IP-based geolocation hint**       | Targets tab, location row | A `<span class="targets-loc-hint">` reading `"IP-based (ip-api.com)"` is appended next to the location button only when `window.electronAPI` is set. In web mode the button shows alone.                                 |
| **Privacy modal geolocation block** | Settings → Privacy        | A second warning block ("Exception : géolocalisation par adresse IP") is injected only in Electron, explaining that ip-api.com is called for location. Absent in web mode where `navigator.geolocation` is used instead. |

### Behaviour differences between Electron and web

| Area                        | Electron                                                                                                                                                                                                        | Web (`npm run dev` / Docker)                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Geolocation**             | `window.electronAPI.getLocation()` → IPC → main process → `fetch('http://ip-api.com/json/')`. `navigator.geolocation` is not used (no Google Maps key / no real browser engine in Electron).                    | `navigator.geolocation.getCurrentPosition()` — uses the browser's native geolocation.                                       |
| **Rate limiting**           | Disabled (`isElectron` guard in `server/app.ts`, defined in `server/routes/shared.ts`). Single-user local app; limits would only hurt the user.                                                                 | Active. Global limiter + stricter per-upload limiter.                                                                       |
| **Settings encryption key** | Auto-provisioned via `electron.safeStorage`: generated once, encrypted with the OS keychain, stored in `userData/settings-encryption-key.bin`. Available on every launch without user action.                   | Must be injected as `SETTINGS_ENCRYPTION_KEY` env var (Docker secret / `.env`). If absent, settings are stored unencrypted. |
| **Data directories**        | `UPLOADS_DIR` and `DB_PATH` point to `app.getPath('userData')` (OS user-data folder). Data survives app updates because it lives outside the `.asar` archive.                                                   | Defaults: `./uploads/` and `./data.db` relative to the process working directory (or overridden via env vars).              |
| **Express port**            | Packaged: always the reserved port 3001 (its browser storage belongs to that origin); start-up fails if it is taken. Dev Electron: first free port ≥ 3003. The `BrowserWindow` loads `http://localhost:{port}`. | `3002` (or `PORT` env var).                                                                                                 |
| **Application menu**        | Removed with `Menu.setApplicationMenu(null)`.                                                                                                                                                                   | N/A (browser chrome).                                                                                                       |

### Electron startup sequence

The Electron entry point (`electron/main.ts`) runs as follows:

1. `app.whenReady()` — wait for Electron to initialise.
2. `initSettingsEncryptionKey()` — provision or load the settings encryption key via `safeStorage`.
3. Pick the port (3001 when packaged, else `findFreePort(3003)`), set `process.env.PORT` and a random `MYASTROSKY_INSTANCE_TOKEN`.
4. Set data-directory env vars (`UPLOADS_DIR`, `DB_PATH`, `PUBLIC_DATA_DIR`, etc.) **if** `app.isPackaged`. In dev Electron (`npm start`), defaults are used, same as the web dev server.
5. `await import('../server/index.js')` — dynamically import the Express server entry point (`index.ts`, which builds the app via `createApp()` in `app.ts` and listens) **after** env vars are set (static ESM imports would be hoisted before the env vars are ready).
6. `checkOwnServer()` — the server echoes the token in the `X-MyAstroSky-Instance` header; a missing or different token means another program answers on that port, and start-up fails instead of showing its data.
7. Open `BrowserWindow` and load `http://localhost:{port}`.

### Dependency note: mixed ESM/CJS interop

`archiver` is on v8 (`^8.0.0`), which is ESM-only and exposes its zip writer as a named
class rather than a callable factory: `server/routes/backup.ts` does
`import { ZipArchive } from 'archiver'` and `new ZipArchive({ zlib: { level: 1 } })`.

Pictures (`images/…`) are stored in the archive without compression; the JSON files are deflated.

An uploaded archive is never held in memory: multer writes it to a file in `INCOMING_DIR`
(`<uploads>/.incoming` by default), `openZipFile` in `server/bundle-zip.ts` reads it by pieces through
`openZipRanges` (`@myastrosky/core/zip-ranges`, the reader the phone uses too), and the route removes
the file once it has answered. The folder is emptied at start-up.

The plate-solve routes (`/api/solve-astap`, `/api/solve-field`, `/api/solve-plate`)
write their upload to `INCOMING_DIR` the same way (`uploadSolve`), since a stacked FITS or TIFF can weigh
hundreds of megabytes. The size is read from the start of the file. ASTAP and solve-field get the file moved
into their temporary folder (`server/solver-input.ts`), and a 32-bit TIFF is written as FITS strip by strip.
astrometry.net gets a FITS file as it is, streamed from disk through `fs.openAsBlob`: `NovaSolveFile.bytes` and
the HTTP form part take a `ByteSource`, read only as needed. A JPEG, PNG or WebP is read whole and sent as
it is shown (its EXIF orientation applied), without its metadata (`stripMetadata`,
`packages/core/src/strip-metadata.ts`), as the privacy page says. The upload is removed when the solve ends, or
when the route refuses it.

`unzipper` is only used by the tests, to check the archives the server writes with a second reader.
It is CommonJS-only, so they load it via `createRequire(import.meta.url)`.

## Performance Architecture

Three distinct optimisations address the app's main performance pain points.

### Off-thread thumbnail generation (batch upload modal)

The batch upload modal builds card shells synchronously with no `img.src` set. An `IntersectionObserver` (created via `createLazyObserver` in `src/lazy-image.ts`) watches the `.batch-list` scroll container. When a card enters the viewport:

1. `generateThumbnail(item.file, 240)` is called — this posts the raw `File` to the thumbnail Web Worker (`src/thumbnail-worker.ts`).
2. The worker uses `createImageBitmap` + `OffscreenCanvas` to resize and encode off the main thread.
3. The resolved blob URL is set as `img.src`.

Blob URLs are revoked when a card is removed (trash button) and when the modal closes. The state machine (`null` = not requested, `''` = pending, non-empty = loaded) prevents duplicate worker requests when a card re-enters the viewport after scrolling away.

### Viewport-only lazy loading (gallery)

`Gallery.render()` (re)builds all `<div class="gallery-item">` shells immediately but does not set `img.src`. A fresh `IntersectionObserver` is attached to the `#gallery-container` scroll element. On intersection, each `<img>` gets `src` set to `/uploads/{thumbFilename}` if a server thumbnail exists, or `/uploads/{filename}` otherwise. The previous observer is always disconnected before the rebuild.

### Sky map pan/zoom freeze + LOD

**Pan/zoom debounce:** `main.ts` listens to `skyMap.setOnViewChange()`. On the first callback of an interaction, it adds `.photos-frozen` to `#photo-layer`, and a 100 ms debounce timer removes it after the interaction ends; meanwhile `updateTransforms(true)` loads no new full picture (the medium copy stands in). The photos stay shown and follow the view: the WebGL canvas (`.photo-gl-canvas`) is not targeted by the class rule, and a placed `<img>` (without WebGL) carries an inline `visibility: visible` that wins over it (see [render-performance.md](render-performance.md)). The rule only hides the manual-placement preview images while the view moves.

**Level-of-detail swap:** `PhotoLayer.showPictureFor()` (`packages/render/src/photo-layer.ts`), called from `applyTransform()` for star-placed and hand-placed photos alike, picks the picture from the photo's size on screen, `Math.hypot(matrix.a, matrix.b) × longer side`. With a medium-sized copy it counts screen pixels (× `devicePixelRatio`): the thumbnail up to 400, the copy up to 2048, the full picture beyond, so no picture is shown stretched. Without one, the thumbnail below 300 page pixels wide, the full picture beyond. Every photo starts with its thumbnail. A medium or full picture is decoded off-screen (`decode()`) before it replaces the visible one (see [render-performance.md → Technique 6](/dev/render-performance.md#technique-6--decode-big-photos-before-they-are-shown)). `photo.width` (the authoritative database value) is always used for all matrix calculations — `imgEl.naturalWidth` is never used — so swapping `src` does not affect hit-testing, outline drawing, repositioning or transform accuracy.

### DSO render selection (priority + spread + container gating)

When the viewport holds more DSOs than the render budget (`maxDSOCount`, the "display few/many objects" setting), the map must choose which to draw. `DsoRenderSelection.select()` (`packages/render/src/dso-render-select.ts`, unit-tested) is the **single source of truth** for that choice, reached via `SkyMap.selectRenderedDSOs()` and consumed by all three places that need it — `renderDSOs()` (shapes), `renderDSOLabels()` (labels), and `isDSORendered()` (hover/click hit-test gating). Keeping one selection guarantees drawing and hit-testing always agree (previously three copies of the logic could drift). The class also owns the all-DSO position index used for the viewport cull and the per-frame cache, which `render()` invalidates at the top of each pass.

The selection is:

1. **Filter** — type/catalog/magnitude/viewport/hemisphere, as before.
2. **Container gate** — an object with a `containerId` (see [dso-catalog.md](/dev/dso-catalog.md#containment-containerid)) is skipped while its container renders smaller than `DSO_CONTAINER_VISIBLE_RADIUS_PX` (18 px radius). This hides inner objects (e.g. those inside the Orion complex) until the container is large enough on screen to be clean and clickable. Bypassed when the object — or its container — is the highlighted/searched DSO.
3. **Budget** — the remaining candidates are sorted by the precomputed `priority` (rating-weighted blue-noise spread, baked into the catalog at build time — see [dso-catalog.md → Render priority](/dev/dso-catalog.md#render-priority-spatial-spread)), highlighted pinned first, then sliced to `maxDSOCount`. This is `selectDSOsToRender()` in `packages/core/src/dso-selection.ts` (pure, unit-tested). No per-frame spatial computation: the spread is precomputed, so this is just a sort + slice.

**Why the container gate can't be precomputed:** unlike `priority`/`containerId`, it depends on the container's _current on-screen pixel size_ (zoom), so it is evaluated each frame.

**Caching:** the result is cached on the instance and invalidated at the top of `render()` (every state change calls `render()`), so the three consumers within a frame share one computation. Hover, which fires between frames against an unchanged view, reuses the cache (rebuilding lazily if absent). This is a net reduction vs. the old code, where `isDSORendered` re-scanned all DSOs on every hover.

### Server-side thumbnail generation

On every upload, `POST /api/photos` in `server/routes/photos.ts` stores the original as `{uuid}{ext}`: byte for byte, except the GPS position, which `stripGps` takes out of its metadata. Sharp re-encodes it (full resolution, JPEG quality 95, a 16-bit PNG kept in 16 bits) only when an EXIF rotation has to be applied or when its content is not the format of its extension. Sharp also produces `{uuid}_thumb.jpg` (width 400 px, JPEG quality 75). The thumbnail filename is stored in `photos.thumb_filename` and returned in `GET /api/photos` so every frontend module can use the server thumb without regenerating it client-side. A picture over 3072 px on its longer side also gets `{uuid}_medium.jpg` (2048 px, JPEG quality 85), stored in `photos.medium_filename`; the sky map shows it between the thumbnail and the full picture. The upload is the shared `PhotoService.upload` (`packages/core/src/services/photos.ts`), so the phone makes both the same way. Photos without a copy get one from `makeMissingMediums`, which both apps run at start-up after the size repair, one photo at a time, then show the photos again.

**Export/import:** The export ZIP includes `_thumb.jpg` files alongside their full-res counterparts. The import route reads `thumbFilename` from the bundle manifest and, after inserting photos, regenerates any missing thumbnails with Sharp so the LOD system works immediately after import. Medium-sized copies are not exported; the next start-up makes them again.

---

## Data Flow: Photo Upload with Auto-Solve

1. User clicks "Ajouter des photos" → multi-select file picker → batch upload modal opens with one card per photo
2. On a card, user picks an auto-solve method (WCS / Seiza / solve-field / ASTAP / Online), or **Manual** to identify stars by hand
3. The solvers are told the target object, the focal length and the pixel size (`packages/core/src/solve-hint.ts`), filled in from the file's header, else from the photo's objects, file name and equipment. The two last give the scales the photo may have (`solveScales`: as computed, then binned). Seiza needs the three; the others do without
4. Card sends file + hints to backend endpoint (manual identification skips the backend and uses the user-supplied correspondences directly)
5. Backend routes to appropriate solver:
   - **WCS**: Parse FITS/TIFF headers → extract WCS → transform pixels to RA/Dec → match to catalog → return correspondences
   - **Seiza**: Run the program with the position and the scales → read the WCS it prints → generate correspondences (a JPEG's EXIF orientation is applied by Seiza)
   - **ASTAP**: Write temp file → spawn `astap_cli` with hints (once per possible scale) → parse .ini solution → generate correspondences from WCS
   - **solve-field**: Write temp file → spawn `solve-field` with index files → parse WCS output → generate correspondences
   - **Online**: Upload to astrometry.net → poll job status → parse calibration → generate correspondences
6. Backend returns correspondences array with photoX/photoY + starRa/starDec (and starHip if catalog match found)
7. Frontend receives correspondences → `photoSkyModel()` fits the photo's sky model on them (see [Photo placement](#photo-placement))
8. The photo layer draws the model's mesh in the map's projection with WebGL
9. Photo stored in SQLite with correspondences, file saved to `uploads/` with UUID name
10. On zoom/pan, `SkyMap` fires `onViewChange` → `PhotoOverlay.updateTransforms()` culls the photos and draws them again with the new view matrix

## Photo placement

One model per photo, `photoSkyModel` (`packages/core/src/photo-placement.ts`, the model in `photo-sky-model.ts`), maps
its pixels to RA/Dec and back through the plane tangent at its centre, as the gnomonic projection of a camera does. It
is fitted on the photo's reference points: a quadratic fit on a plate solution's 3 × 3 grid (`wcsToCorrespondences`;
it also takes the quadratic part of a SIP distortion), an affine one on 3 or more stars, a similarity on 2. A manual
placement becomes the model that matches it at its centre. Everything uses it: the sky map draws it as a mesh in the
active projection (`projectPhotoMesh`, 2 to 16 cells a side by field size; `projectContinued` past the rim), the
outline, culling and export come from the same mesh, and the photo view's objects and the identifications go through
`toSky`/`toPixel` without any projection. A single affine map in the projection was off by up to ~20 px on fields of
2–4° (more in fisheye and low in local-sky mode); the model and its mesh stay within 0.6 px of the files' own
solutions (`.claude/skills/test-placement/scripts/measure-placement-accuracy.mts`). A manual placement saved before
its angle was on the sky (`angleOnSky` unset) keeps its angle on screen on the map (`photoSkyModelAtView`).

## Data Flow: Photo Repositioning

1. User clicks gear icon on photo → "Reposition" button
2. `PhotoOverlay.startRepositioning(photoId)` called
3. Extract current CSS `transform: matrix(a,b,c,d,e,f)` from photo element
4. Decompose matrix to rotation, scale, centerRa/Dec using inverse projection formulas
5. Enter manual placement mode with photo at current position
6. User adjusts with drag, rotate slider, zoom slider, mirror toggles
7. On "Place on map", generate synthetic correspondences from manual placement params
8. Send `PATCH /api/photos/:id/manual-placement` with new parameters
9. Backend updates correspondences in database
10. Frontend recomputes affine transform with new correspondences, updates photo display

## Key Types (`types.ts`)

- `Star`: hip, ra, dec, mag, bv, name, bayer, constellation, properName, catalogIds
- `DSO`: id, ra, dec, type, majAxis, minAxis, pa, mag, nameFr, nameEn, catalogs, emissionLines, constellation, rating, difficulty, displayName
- `DSOUserOverride`: names? (`fr/en/es/de`), ra?, dec?, constellation?, rating?, difficulty?, type? — persisted in `dso_overrides` SQLite table and applied as an in-memory overlay
- `Photo`: id, filename, originalName, width, height, displayOrder, createdAt, thumbFilename?, correspondences[]
- `PhotoCorrespondence`: pointIndex, photoX, photoY, starHip?, starName?, starRa, starDec
- `AffineMatrix`: a, b, c, d, e, f (CSS matrix coefficients)
- `PhotoSkyModel`: a photo's pixels ↔ RA/Dec (`toSky`, `toPixel`), see [Photo placement](#photo-placement)
- `ViewState`: centerX, centerY, scale, width, height
- `ViewMode`: 'skymap' | 'gallery' | 'targets'
- `GearPreset`: id, nameKey, apertureMm, focalLengthMm, sensorWidthMm, sensorHeightMm, pixelSizeUm, mono, builtIn
- `TargetSuggestion`: dso, maxAltDeg, bestTimeUtc, score, fovFitScore, altScore, brightnessScore
- `ExportOptions`: includeImages?, includeMetadata?, includeDsoOverrides?
