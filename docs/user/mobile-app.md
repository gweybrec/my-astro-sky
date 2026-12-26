# Phone App

MyAstroSky also runs on Android phones. The phone app is a companion to the desktop app: the same sky map, targets and plans, in your pocket at the telescope. It is a first version, so its screens may still change; this page describes what it can do, not where each button is.

---

## Getting the app

The phone app runs on **Android 11 or later** only. It is not yet published as a download: for now it is built from the source code (see the `mobile:android:*` scripts in the repository).

---

## What it does

Everything is stored on the phone itself. No server or computer is needed, and the app works without a network connection except for the few features that need one (online plate solving, terrain horizon, identifying asteroids, comets and supernovae).

- **Sky map**: the same interactive map as on the desktop, with your placed photos, constellations, deep-sky objects, regions and the terrain horizon. Search finds objects and your own photos.
- **Targets**: recommendations for tonight from one of your observatories, your gear and the sky conditions, as on the desktop ([Targets tab](/user/user-guide.md#targets-tab)). Your own gear and filters, including smart telescopes and their mosaics, are available.
- **Observing plans**: create plans, add targets, reorder them, change their night, view them on the map, export them as a PDF and archive them ([Observing plans](/user/user-guide.md#observing-plans)).
- **Photos**: import photos from the phone, place them on the sky map, and browse them in a gallery. Supported formats: JPEG, PNG, WEBP, TIFF, FITS, XISF. Max size: 200 MB. You can also send photos to MyAstroSky from another app, with **Open with** (a file manager) or **Share** (a gallery app): they open in the import list. When a single file has the same name as one of your photos, the app first asks whether to show that photo or add the file as a new one.
- **Shared skies**: share your sky as a file through any app of the phone, and open the files others send you to see their photos beside or instead of yours, read-only (Settings → Ciels partagés; tick the skies shown in the Affichage sheet of the map or the gallery). See [Sharing your sky](/user/user-guide.md#sharing-your-sky).
- **Settings**: observatories (with the goto initialization info, its clock read from a time server or the GPS satellites; the satellites need precise location, see [Goto initialization info](/user/user-guide.md#goto-initialization-info)), language (French, English, Spanish, German), theme, display options and your astrometry.net key.

The sky map is seen from one of your [observatories](/user/user-guide.md#observatories): switch it from the observatory field of the time bar (date mode), which also opens its goto initialization info. Each plan has its observatory field, and each photo can name the one it was taken from. With no observatory yet, the sky map and Cibles open the editor of a new one, which they then use.

### Placing a photo

To place a photo, the phone offers:

- the **position stored in the file**, when the photo already carries one (WCS metadata);
- **solving on the phone**, without a connection, in a few seconds: it needs the target object, the focal length and the pixel size, which the app fills in from the file or your equipment ([more](/user/user-guide.md));
- **online solving** with astrometry.net, which needs a network connection and your astrometry.net API key ([how to get one](/user/installing-solvers.md)). A solve astrometry.net has not finished after 15 minutes is marked as not finished, not failed: reuse its solution later;
- **reusing an astrometry.net solution**: pick a photo already solved on your astrometry.net account, five at a time, most recent first; the photo is not sent again. It needs the same connection and key;
- **identifying three stars** yourself on the photo;
- **placing it by hand**.

A photo solved on the desktop keeps its placement when you move it to the phone.

### What the desktop has and the phone does not

The ASTAP and solve-field plate solvers, the automatic star detection, and exporting the map as an image.

---

## Moving data between desktop and phone

The desktop and the phone do not synchronise. To move your photos, plans, gear and settings from one to the other, **export a backup** on one (Settings → export) and **import it** on the other. Both apps read the same backup files, so the backup also serves to move to a new phone. Observatories go with their terrain horizon and time zone. On the phone the backup is saved in the **Documents/MyAstroSky** folder (the Files app shows it, and the restore picks it there); while it is written a window shows its progress and **Interrompre la sauvegarde** stops it, then a message says where the file is. On the desktop app you choose where to save it, and the message gives that place.

Your astrometry.net key is never put in a backup: enter it again on the other device.
