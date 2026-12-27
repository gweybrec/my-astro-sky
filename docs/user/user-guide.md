# Features Reference

MyAstroSky overlays your astrophotographs onto an interactive sky map using automatic plate solving. Photos are positioned with mathematically correct rotation, scale, and position.

> **New to the app?** Start with [Getting Started](/user/getting-started.md) first. Something not working? See [Troubleshooting](/user/troubleshooting.md).

---

## Table of Contents

- [Interface overview](#interface-overview)
- [Uploading and placing a photo](#uploading-and-placing-a-photo)
- [Plate solving methods](#plate-solving-methods)
- [Manual placement](#manual-placement)
- [Repositioning an existing photo](#repositioning-an-existing-photo)
- [Photo organization](#photo-organization)
- [Gallery mode](#gallery-mode)
- [Targets tab](#targets-tab)
- [Observatories](#observatories)
- [Terrain horizon (mountains)](#terrain-horizon-mountains)
- [Observing plans](#observing-plans)
- [Sharing your sky](#sharing-your-sky)
- [Search](#search)
- [Display settings](#display-settings)
- [Desktop error logs](#desktop-error-logs)

---

## Interface overview

The app has three main views, toggled from the top navigation bar:

- **Map** — Interactive sky map (stereographic polar projection). Pan with click-and-drag, zoom with the mouse wheel. Your photos are overlaid directly on the map.
- **Gallery** — Grid of all uploaded photos. Click a photo to jump to its location on the map.
- **Targets** — Recommends DSOs (deep sky objects) based on your gear, location, and the current date.

A collapsible side panel on the right holds Photos, Search, DSO info, Display settings, and app Settings.

---

## Uploading and placing a photo

1. Click the **+** button in the Photos section of the side panel.
2. Pick one or more files in the file picker (dropping files onto the app is not supported). Supported formats: JPEG, PNG, WEBP, TIFF, FITS, XISF (PixInsight; uncompressed or zlib-compressed). Max size: 200 MB.
3. Choose a plate-solving method (see below) or place the photo manually.
4. Once solved or placed, the photo appears on the map at the correct position.

In the desktop app you can also right-click a photo file in your file manager and choose **Open with → MyAstroSky** (one or several files). It opens the same **Add photos** window with those files, whether the app was closed or already open. When you open a single file named like a photo you already added (`M101.fit` and a photo named `M101`), the app first asks whether to **Show in the sky** that photo (**Show in the gallery** when it is not placed yet) or **Add as a new photo**. With several files, nothing is asked: each file named like an existing photo shows **Name already used** in the list. On Android, the phone app does the same from **Open with** and **Share** (see [Phone App](/user/mobile-app.md)).

---

## Plate solving methods

Under **Solve with**, choose the solver of each photo, then press **Solve this photo**. Each solver says where it works: on your computer (or phone), or online, which sends the photo to astrometry.net. The app starts with a solver of your device when there is one. A photo is sent online only when you choose astrometry.net for it.

On the desktop, the list shows the solver of every photo beside its name. **Solve N photos**, at the bottom, solves each photo with its own solver; the line beside it says how many are solved on the computer, how many are sent to astrometry.net, and how many still miss something. To change the solver of several photos at once, tick them and use **Solve with** in the panel at the right.

### 1. Metadata (WCS) — instant

Reads WCS calibration data already embedded in the file (FITS files from PixInsight, Siril, Astro Pixel Processor, etc.). Takes 0 seconds — no computation needed.

Use this whenever your file already has astrometric metadata.

A file that is not plate-solved still gives its capture data: date, sub exposure and frame count (`EXPTIME`, `STACKCNT`, or `LIVETIME` ÷ `EXPTIME`), filter, gain, offset, temperatures and binning. The card says the photo is not placed yet, and you can solve it with another method.

Before taking a file's data for a photo, the app checks that it is probably that photo's file, and lists anything that does not match: a different image size, an incomplete file, objects in the file's field that differ from the photo's (every Messier object is compared), a centre (`RA`/`DEC`) outside the photo, an `OBJECT` that names none of the photo's objects, a focal length or pixel scale more than 10 % away from the photo's equipment, or a telescope or camera name that matches nothing of it. Click **Continue anyway** to take the data on purpose. When the photo has no equipment yet and the header points to exactly one of your saved setups, that setup is filled in.

**Headers**, beside **Load a WCS file** in the photo's panel, shows every header card of the file the photo's data was read from (keyword, value, comment), with a filter. They are kept with the photo and in backups, but never in a shared sky. A photo with no headers (placed manually from a JPEG or PNG, or solved without reading a file) shows the button greyed out; pressing it says why.

### 2. Seiza (local) — ready to use

Comes with the desktop app and the phone app, with its star file: nothing to install, no connection needed, and your photo stays on your device. A solve takes about a second on a computer, a few seconds on a phone.

It needs three things, on the line above the methods:

- the **target object**: type `M31`, `NGC 7000` or `Andromeda`;
- the **focal length** in mm, with the reducer or Barlow lens counted;
- the **pixel size** of the camera in µm.

The app fills them in from the file's header when it has one, else from the photo's objects, its file name and the equipment you chose. You can change any of them. If the solve fails, check these three values first.

The same three values also help the other solvers, which can do without them.

A copy of the app you built yourself, or the Docker version, does not include the star file: Seiza is greyed out there.

### 3. Online (astrometry.net)

Uploads the image to [nova.astrometry.net](https://nova.astrometry.net) for solving. Requires a free API key configured in Settings. Typically takes 30–60 seconds. A FITS file is uploaded as it is, with its headers; a TIFF or XISF is uploaded as its converted PNG. The app asks for a field from 0.1° to 180° wide and tries both image parities, like the astrometry.net web form.

The app follows a solve for up to 15 minutes. If astrometry.net has not finished by then, the photo is marked as not finished rather than failed: the solve goes on on astrometry.net, so come back later and pick it with **Re-use astrometry.net solution…**, which lists the solutions of your account without uploading the picture again.

Best choice when you do not know the target object, focal length or pixel size, and don't mind cloud upload. See [Installing Plate Solvers](/user/installing-solvers.md) for API key setup.

### 4. solve-field (local) — most accurate

**Linux only.** Uses the astrometry.net algorithms locally. Gives the best accuracy for heavily processed or stretched images. Takes 10–30 seconds. On Windows the option is automatically disabled — use ASTAP or online solving instead.

See [Installing Plate Solvers](/user/installing-solvers.md) for setup instructions.

### 5. ASTAP (local)

Professional local solver. Works on Linux, macOS, and **Windows**. Solves in ~3–5 seconds. Works best when you provide a target object hint (type the object name in the "Target object" field before solving).

**Position hints** (recommended): type the object name — `M31`, `NGC 7000`, `Andromeda` — in the "Target object" field. This dramatically improves reliability.

See [Installing Plate Solvers](/user/installing-solvers.md) for setup instructions.

---

## Manual placement

If automatic solving fails or you prefer manual control, use one of these methods from the upload modal:

- **3-point registration**: Click 3 points on the photo, then identify each corresponding star on the map (by name search or direct map click). Computes a full affine transform (rotation, scale, position, shear).
- **2-point registration**: Same as above with 2 points. Computes a similarity transform (rotation, uniform scale, position — no shear).
- **Drag-and-drop**: Drag the photo onto the map, then adjust with the rotation slider, zoom slider, and mirror toggles.

---

## Repositioning an existing photo

Click the gear icon on any photo in the side panel, then **Reposition**. This re-opens manual placement controls with the photo's current position pre-loaded. You can adjust rotation, scale, position, and mirroring without re-uploading the file.

---

## Photo organization

- **Visibility**: Toggle individual photos on/off with the eye icon.
- **Order**: Click the gear icon on a photo, then **Display order**, and drag the ⠿ grip to move photos in the list. The top of the list is drawn on top on the map.
- **Opacity**: Set per-photo opacity (0–100%) via the gear popup slider.
- **Deletion**: Deleted photos have a 5-second undo window via the toast notification.
- **Points of interest**: Tag comets, asteroids, satellites or supernovae captured in a photo. On a solved photo, three **Identify** dialogs share one layout — date/time fields and a **Search** button above the photo, the candidates below it, and **Add selected** to add the ticked ones (the search only runs when you click **Search**, or automatically on opening when the photo's date is known, so editing the date and then the time costs a single request):
  - **Identify asteroid**: mark the start and end of the trail on the photo; IMCCE SkyBoT lists the known asteroids that match it, best match pre-ticked.
  - **Identify supernovae**: searches the IAU Transient Name Server (TNS) for supernovae in the photo's field discovered up to a year before its observation date. TNS allows only about two searches a minute; results are cached, so searching the same photo again is instant.
  - **Identify comets**: computes where the comets known to the Minor Planet Center were at the photo's observation time. Click the photo to move a comet's pin onto its nucleus if the prediction is a few arcminutes off; comets just outside the frame are listed with their distance — usually a sign that the observation date or time is wrong. Positions come from current orbits, so comets that faded long ago (e.g. C/2020 F3 NEOWISE) are not found; add those by hand.

  Identified asteroids, comets and supernovae carry their sky position and are pinned in their type's colour: on the sky map (toggle **Show points of interest** in the Display section, whose dropdown picks which POIs are pinned), and on the photo in the gallery detail view (comet icon button next to the DSO button, available as soon as such a POI is in the list, even before saving). Names typed by hand have no position and are not pinned.

---

## Gallery mode

Displays all photos in a grid. Click any photo to switch to Map mode and center on that photo. Photos are sorted in natural order (M1, M8, M31, M100, M101…).

---

## Targets tab

Recommends DSOs to photograph based on your gear, location, date, and object filters. Click any suggestion to navigate directly to it on the sky map.

### Gear selection

The gear section has three separate dropdowns:

- **Telescope** — choose from the built-in catalog or a custom entry you added. The field of view (FOV) and recommended targets are computed from the telescope's focal length and aperture.
- **Camera** — choose the sensor attached to the telescope. Used to compute FOV and pixel scale.
- **Accessory** — optional. Select a focal reducer, barlow, or field flattener to adjust the effective focal length. Choose _None (no accessory)_ to use the telescope's native focal length.

The **ℹ** icon next to each dropdown shows a popup with the selected item's key specifications (sensor size, focal length, magnification factor, etc.).

A live hint below the three dropdowns shows the computed **effective focal length**, **FOV**, and **pixel scale** for the current selection.

#### Smart telescopes

For integrated (smart) telescopes such as the Seestar S50 or Vespera, the camera and accessory dropdowns are locked — these instruments have a fixed, built-in sensor and cannot accept external accessories. The effective focal length and FOV are computed automatically from the integrated optics.

### Filters

Below the gear section you can narrow down which objects are recommended:

| Filter                              | Description                                                                                                                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Observatory**                     | The [observatory](#observatories) the night is planned from: its position, its horizon and its observable sky. **+** creates one, the pencil edits it.                                                                                                                      |
| **Date**                            | Night to plan for. Defaults to today.                                                                                                                                                                                                                                       |
| **Object types**                    | Toggle which DSO categories are included (spiral galaxy, elliptical galaxy, lenticular galaxy, open cluster, globular cluster, emission nebula, reflection nebula, planetary nebula, supernova remnant, dark nebula).                                                       |
| **Observable sky**                  | Choose _Directions_, _Region_ or _Observatory_. Directions: untick the N/S/E/W directions a wall or tree blocks. Region: keep only objects inside a sky region you drew (_Manage regions…_). Observatory: the observable sky set on the observatory. One applies at a time. |
| **Respect horizon**                 | When enabled, excludes objects that stay hidden behind your computed/imported terrain horizon even at their highest point. See [Terrain horizon (mountains)](#terrain-horizon-mountains).                                                                                   |
| **DSO interest**                    | Filter by interest rating (1–5 stars, as assigned in the catalog).                                                                                                                                                                                                          |
| **Difficulty**                      | Filter by imaging difficulty (1–5 diamonds).                                                                                                                                                                                                                                |
| **Catalogs**                        | Limit results to specific catalogs (Messier, NGC, IC, Sharpless 2, …).                                                                                                                                                                                                      |
| **Exclude objects larger than FOV** | When enabled, objects larger than the field of view are left out. Otherwise they are kept, up to a 3 × 3 mosaic, and rank below the objects that fit in the frame.                                                                                                          |

### Generating recommendations

Click **Best** to show the highest-scoring objects for your gear and location — ranked by a combination of imaging interest, altitude, FOV fit, and difficulty match.

Click **Random** to explore a shuffled selection from the same pool, useful for finding less obvious targets.

Results show for each object:

- Name and catalog identifier(s)
- DSO type and constellation
- Maximum altitude during the night
- **Highest at**: the local time when the object is highest during the dark night (its meridian transit, unless it peaks outside the dark hours)
- Magnitude, angular size, difficulty, and interest rating
- Overall score and FOV-fit percentage
- Suggested imaging recipe (total integration time and filter breakdown)

After the results, an **Outside your criteria** section lists the objects that miss only the altitude range, the frame size (when oversized objects are not included) or "Exclude photographed". Their cards are greyed out, with a warning saying which criterion each one misses ("Too high · 81° > 80°", "Too big for the frame", "Already photographed"). This way you can see why an object you expected is missing. You can still open, plan or show these objects like any other result. The phone app shows the same section at the end of its Cibles list.

Use the **sort** dropdown to reorder results by score, altitude, time at highest, magnitude, size, FOV fit, name, rating, or difficulty. Use the **per-page** selector and pagination controls to browse through the full result set.

Click **Open on map** on any card to jump to that object's position on the sky map.

### Adding custom gear

If your telescope, camera, or accessory is not in the built-in catalog, click **+ Add telescope**, **+ Add camera**, or **+ Add accessory** beneath the corresponding dropdown.

A modal opens with a form:

- **Required fields** are marked with `*` and must be filled in — these are the values needed to compute FOV and pixel scale (aperture, focal length, sensor dimensions, pixel size, magnification factor).
- **Optional fields** (optical design, mount interface, notes, thread specifications) can be left blank.
- Each field has an **ℹ** icon that explains what value is expected, with an example from an existing catalog item.
- If you try to save with a required field empty, that field is highlighted in red with a _Required_ message.

Once saved, the new item appears immediately at the bottom of the relevant dropdown and is selected automatically.

Custom gear is stored on the server (in the app database) and persists across sessions. It can be exported together with your other data via **Settings → Export → Custom telescopes/cameras/accessories**.

### Filters

Below the three gear dropdowns is a **Manage filters** button. Unlike a telescope or camera, a filter is not part of a gear setup — you pick it per acquisition. The app ships with a built-in catalog of 170+ imaging filters (Antlia, Astronomik, Optolong, Chroma, ZWO, smart-scope integrated filters, photometric standards, …), each with its own colour.

- **Manage filters** opens a checklist of the whole catalog. Untick the filters you don't own to remove them from the autocompletes; the ones you keep are the only catalogued filters offered when you tag an acquisition. **+ Add filter** lets you create a filter the catalog is missing (brand, model, colour, band, and optional passband specs).
- When you add an **integration row** to a photo (in the photo details panel), the filter field autocompletes against your filters as you type — search by brand, model, or band (`Ha`, `OIII`, `luminance`…). Picking one stores its name and shows it as a coloured badge. The short generic names (`L`, `R`, `G`, `B`, `Ha`, `OIII`, `SII`, `RGB`) remain available for quick tagging, and you can still type any free-text name.
- The same picker drives the **filter** field on a plan's [observation windows](#observing-plans) — and the window's band on the night-trajectory chart takes on the filter's colour (you can still override it with the colour swatch).

---

## Observatories

An **observatory** is a place you observe from: a name, a position, an elevation, an eye height, a terrain horizon and an observable sky. Manage them in **Settings → Observatories**: search the list, add one with **+**, click one to edit or delete it (an observatory a plan uses cannot be deleted), and drag one by its handle to change the order, which every list of observatories follows.

- **Position**: decimal degrees or degrees-minutes-seconds, or _Use my position_.
- **Elevation**: looked up from the position as soon as you type it or use _Use my position_ (it needs an internet connection); type your own value to keep it, or click _Recompute elevation_. It is the ground's height from open elevation data, good to a few tens of metres.
- **Time zone**: the site's time zone, used by the goto initialization info. Leave it on _The device's_ to use the time zone of the computer or phone you are on.
- **Observable sky**: the whole sky, or one of your sky regions (deleting the region gives it the whole sky back). The Targets tab uses it on its _Observatory_ side.

Each photo can name the observatory it was taken from (next to its setup, when adding photos and in the gallery), and each plan has an observatory: its position is the plan's. The sky map is seen from an observatory too: switch it from the observatory field of the date-mode toolbar. Moving an observatory moves the plans, the Targets search and the sky map that use it.

Earlier versions had a single observing location: it became the observatory **Mon lieu** (_My place_), with the plans that used it. The plans that had their own position each got an observatory at that place, and a desktop sky map set to another place got one named **Lieu de la carte** (_Map location_).

**Backups**: _Include observatories_ saves all of them; without it, a backup carries only the observatories its plans and photos use. When you restore one, an observatory you already have is replaced only when _Observatories_ is ticked. Each observatory's terrain horizon and time zone go with it. **Settings → Delete data** can delete them all.

### Goto initialization info

**Goto initialization info** (in the observatory editor, the observatories list, a plan, and the sky map's observatory switch) shows everything a goto mount asks for when it starts, ticking every tenth of a second: the local time, the date (day/month/year and month/day/year), UTC, the time zone, summer time, the latitude and longitude, the elevation, the local sidereal time, the Julian date, and where Polaris (σ Octantis in the southern hemisphere) sits in a polar scope.

- **Time zone**: the observatory's, else the device's. It shows the standard offset (without summer time) and, apart, whether summer time is on: that is what SynScan and NexStar hand controllers ask for. The current offset is under the clock.
- **Polar scope**: the dial is the 12-hour clock of the polar scope's reticle, 12 at the top; the time under it says where to put the star on the small circle (for example _10:52_). The star goes round once in 24 hours. Most polar scopes have no erecting prism and show an upside-down image (top to bottom, left to right). To check yours, aim it at a distant tree or roof in daylight: if it appears upside down, tick **Upside-down view, as in the polar scope** and the dial shows the star where you see it in the eyepiece.

The clock is the device's own, or the **precise** one: an online time server (the desktop and the phone), or the GPS satellites' time read by the phone. The line under the clock says which source answered and how far the device's clock is out. The phone reads the satellites' time only with **precise** location: when Android asks for the position (_Use my position_), choose _Precise_, or later turn on _Use precise location_ in the app's location permission. With approximate location, the time comes from the time server alone. The satellites' time counts only once the phone has decoded it from the sky (outdoors, with a clear view), and only when it agrees with the time server.

---

## Terrain horizon (mountains)

If mountains, hills, or buildings block part of your sky, you can overlay your **real skyline** on the sky map and have the target recommender respect it — so you don't plan a target that never clears a ridge.

Each [observatory](#observatories) has its own horizon. **Set it up** in the observatory's editor (**Settings → Observatories**):

1. Make sure its position is set.
2. Optionally change its **eye height above ground** (metres; 1.7 m by default).
3. Click **Compute horizon**. The app works out your real skyline for that spot. This needs an internet connection and takes a few seconds; the result is kept with the observatory (and in backups). Moving the observatory or changing its eye height removes it, since it no longer matches: compute it again. **Named nearby peaks appear automatically as dots on the skyline** — there's nothing extra to do.
4. Alternatively, click **Import horizon file** to load a skyline you exported elsewhere — for example PeakFinder's **Export → Stellarium** file, or a simple text file of `azimuth altitude` pairs (one per line, degrees).

The sky map shows the horizon of the observatory it is seen from (the observatory field of the date-mode toolbar). Toggle the **mountain** button in the toolbar to show or hide the skyline on the sky map. In the local-sky (horizon) view the blocked ground is shaded and the jagged line follows the terrain height in each direction. **Hover a dot on the skyline to see that peak's name and height.**

**In the Targets tab**, enable the **Respect horizon** filter (it uses the horizon of the search's observatory) to drop any object that stays hidden behind the terrain even at its highest point during the night.

> The horizon is computed from open elevation data and works best in mountainous terrain; nearby buildings or very local obstructions may not appear. Use the import option for a hand-made or third-party profile when you need one.

---

## Observing plans

Observing plans let you build a target list for a specific night, linked to a gear setup. Plans are accessible from the **Cibles & Plans / Targets** view via the **My plans** tab.

### Creating a plan

Click **+ New plan** in the My plans tab. A plan is named after the night by default (e.g. _Night of 2026-06-17_) and can be renamed at any time with the pencil icon.

Each plan has two optional settings, editable from the plan header:

- **Night** — the observation date used to compute the "Highest at" times and altitude curves.
- **Setup** — the gear setup (telescope + camera + accessory) used to size the FOV frames on the map.
- **Observatory** — the [observatory](#observatories) the night is planned from; its **Goto initialization info** is one click away.

### Adding targets

Targets can be added to a plan from two places:

- **Suggestions tab** — click the bookmark icon on any recommendation card and choose a plan (or create a new one).
- **Search results** — open a DSO info panel from the search box and use the same bookmark button.

Each plan entry shows the object name, type, "Highest at" time, and a link to open it on the map.

### Viewing a plan on the map

When a plan has a gear setup configured, each entry is represented as a **FOV frame** on the sky map — a rectangle sized to the telescope/camera field of view, centered on the target. Frames are visible in the Map view and can be dragged, rotated, and pinned.

Use the **Show on map / Hide from map** toggle in the plan header to show or hide all frames at once.

### Reordering and removing entries

Entries cannot be reordered by hand: use the **Sort by** dropdown in the plan (time at highest by default, or max altitude, interest, brightness, size, name, difficulty, observation window) — the choice is saved per plan and also sets the order of the exported PDF. Click the × button on an entry to remove it from the plan (the DSO itself is not deleted).

### Exporting a plan

Click **Export as PDF** in the plan header to generate a printable observation sheet with the target list, "Highest at" times, and FOV sketches.

### Following a plan live

On the night of a plan, **Démarrer le plan** (Start the plan) follows it as you image. You can start it early: it then shows when the first target begins. Once started, a live card at the top of the plan shows the target being imaged, until when, how much time is left, and what comes next. The target's row is highlighted. The times come from the plan's observation windows.

- **Passer** (Skip) ends the current target now. **+10 min** extends it, and the targets after it move by the same amount. Neither one changes the plan itself, and a skipped target never makes the next one start before its own window.
- The **Alertes** section sets a reminder 5 minutes before the end of each target, and an alert a few minutes before the current target crosses the meridian (time to flip an equatorial mount). You can change both at any time, also while the plan runs. When two windows of the same target follow each other with different filters, the alert says which filter to put in.
- While the plan runs, its night, gear setup and observatory are locked. Observation windows can still be edited, and the alerts follow.
- **Arrêter** (Stop) ends it. When the last window ends, the app asks whether to archive the plan.

On the phone app a notification shows the current target. It vibrates (without sound) at the end of each target, at the start of the next one, and for the alerts. It keeps working when the app is closed or the phone restarts. Its buttons skip, extend or stop. For the alerts to arrive at the exact minute, allow **Alarms & reminders** for MyAstroSky in Android's settings; the app offers to open that page. On the desktop app the alerts are system notifications, shown while the app is open.

### Archiving a plan

Once a night is done, click the **archive** icon in the plan header to put the plan away. Archived plans leave the plans list, the "add to a plan" choices and the sky map; a **Current / Archived** switch above the list shows them again, and the same icon unarchives a plan. Plans are only archived by hand, never because of their date.

A current plan whose night has passed is marked **Date passed** (from noon the next day). Open it to **archive** it or **move it to tonight**, or pick another night in its date field — useful when clouds cancelled the session.

---

## Sharing your sky

You can give your sky to people you know, and look at theirs. Nothing is published: you make a file,
and you hand it over the way you like (a messaging app, a USB stick, a shared folder).

Open **Settings → Shared skies…**.

**Share my sky…**

1. Type the **display name** your friends will see (it is remembered).
2. Tick the photos to share. The estimated size of the file is shown below the list.
3. Leave **Include gear and capture details** ticked to share your equipment and capture settings as
   text, or untick it.
4. Click **Create the file**: a file named `<your name>.myastrosky` is downloaded.

The file holds the chosen photos at full size, where they sit on the sky, and their targets, labels,
notes, date, exposures and points of interest. Each photo carries your display name as its **author**:
the people who open the file see it and cannot change it. GPS coordinates stored inside the images are removed.
Your observing site, horizon, settings and plans are never in it. **Anyone who gets the file can see
these photos.**

**Open a shared sky…**

Pick a `.myastrosky` file (or drop it on the window). The app shows whose sky it is, its date, the
number of photos, its size and the free space left; confirm to keep it. A sky you opened is a
**visited sky**: it stays until you delete it.

Opening a newer file of a sky you already visited **updates** it: photos no longer in the file
disappear, new ones appear. The app tells you when a file is older than the one you have.

**Visited skies**

The list shows each visited sky under its sender's name, with its date, photo count and size. Click
the bin to delete it and free its space. **Settings → Delete all data** can also delete every visited
sky at once: tick **Delete visited skies** (it is never ticked by default).

**Looking at a visited sky**

Once you have a visited sky, a **Skies shown** section appears in the side panel above **Display**,
and the same list at the start of the gallery's filters: tick **My sky** and any visited skies, in any
combination (with nothing ticked, no photo is shown). On the map a visited sky's photos are outlined in
blue. Click one of them, or open it from the gallery, to see it at full size with its information,
which starts with its **author**.

A visited sky is read-only and stays apart from yours: its photos are not in your backups, your
statistics or your target recommendations, and you cannot edit or delete them one by one.

---

## Search

The search box at the top of the side panel searches both stars and DSOs in real time.

**Stars**: proper names (Vega, Betelgeuse), Bayer (α Lyr, "alpha lyr"), Flamsteed (47 UMa), catalog IDs (HD 12345, HIP 91262).

**DSOs**: catalog IDs (M31, NGC 7000, IC 1805, SH2-106), common names (Andromeda Galaxy, Orion Nebula).

Click a result to navigate to it on the map. The info panel shows object details and nearby bright stars.

---

## Display settings

All settings are saved in the browser and persist across sessions.

**Toggles**: stars, DSOs, constellation lines, constellation names, star labels, DSO labels, coordinate grid, photo outlines, star tooltips, DSO tooltips.

**Sliders**:

- Magnitude limit (6–11 or ∞, with auto-adjust by zoom level)
- Max star count / max DSO count
- Sky opacity, background gradient opacity
- Default photo opacity for new uploads

**Filters**: DSO type (Gx, OC, GC, EN, RN, PN, PPN — protoplanetary nebulae, SNR, DN) and catalog (Messier, NGC, IC, Sharpless).

---

## Desktop error logs

If you use the Electron desktop app and an error occurs (for example an error toast, an API/solver failure, or an unexpected runtime error), MyAstroSky writes a local diagnostics file automatically.

- One JSON file is created per error event
- Files are timestamped and stored in a logs folder in your app data directory
- Old logs are automatically deleted after 30 days

Default log folder locations:

- **Linux**: `~/.config/MyAstroSky/logs/`
- **Windows**: `%APPDATA%\MyAstroSky\logs\`

Important limitation (expected behavior):

- In **browser mode** (hosted URL, Docker, or Node.js web app), **Open logs folder** is intentionally unavailable.
- This is **not a bug**: opening a local OS folder requires Electron desktop APIs that do not exist in a normal web browser.
- In browser mode, use browser developer tools/console logs for diagnostics.

When reporting a bug, attach the most recent `my-astro-sky-error-*.json` file.
