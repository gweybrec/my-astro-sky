/**
 * Server-side message catalogue (FR / EN / ES / DE).
 *
 * The backend cannot import the frontend i18n module (src/i18n/) because they
 * live in different module boundaries (browser bundle vs. Node.js).  All
 * user-visible strings produced by the server are centralised here so they
 * are easy to audit and extend.
 *
 * Usage:
 *   import { msg, parseServerLang } from './messages.js';
 *   return { error: msg.solveField.noIndexFiles(parseServerLang(req.body.lang)) };
 */

export const SERVER_LANGS = ['fr', 'en', 'es', 'de'] as const;
export type ServerLang = (typeof SERVER_LANGS)[number];

/** The language a request or locale asks for (`fr`, `fr-FR`, `de_DE`…); English when it names none of the four. */
export function parseServerLang(value: unknown): ServerLang {
  if (typeof value !== 'string') return 'en';
  const prefix = value.slice(0, 2).toLowerCase();
  return (SERVER_LANGS as readonly string[]).includes(prefix) ? (prefix as ServerLang) : 'en';
}

function m(lang: ServerLang, fr: string, en: string, es: string, de: string): string {
  return { fr, en, es, de }[lang] ?? en;
}

export const msg = {
  // ── Seiza ───────────────────────────────────────────────────────────────────
  seiza: {
    noSolution: (lang: ServerLang) =>
      m(
        lang,
        'Seiza n’a pas trouvé ce champ du ciel. Vérifiez l’objet cible, la focale et la taille des pixels.',
        'Seiza did not find this field of the sky. Check the target object, the focal length and the pixel size.',
        'Seiza no ha encontrado este campo del cielo. Compruebe el objeto objetivo, la focal y el tamaño de píxel.',
        'Seiza hat dieses Himmelsfeld nicht gefunden. Prüfen Sie das Zielobjekt, die Brennweite und die Pixelgröße.',
      ),

    failed: (lang: ServerLang) =>
      m(
        lang,
        "Seiza n'a pas pu lire cette photo.",
        'Seiza could not read this photo.',
        'Seiza no ha podido leer esta foto.',
        'Seiza konnte dieses Foto nicht lesen.',
      ),

    notIncluded: (lang: ServerLang) =>
      m(
        lang,
        "Le fichier d'étoiles n'est pas inclus dans cette version",
        'The star file is not included in this version',
        'El archivo de estrellas no está incluido en esta versión',
        'Die Sterndatei ist in dieser Version nicht enthalten',
      ),

    hintMissing: (lang: ServerLang) =>
      m(
        lang,
        "Indiquez l'objet cible, la focale et la taille des pixels",
        'Enter the target object, the focal length and the pixel size',
        'Indique el objeto objetivo, la focal y el tamaño de píxel',
        'Geben Sie das Zielobjekt, die Brennweite und die Pixelgröße an',
      ),

    unsupportedFormat: (lang: ServerLang, ext: string) =>
      m(
        lang,
        `Format non pris en charge pour Seiza : ${ext}. Utilisez JPG/PNG/WEBP/FITS.`,
        `Unsupported format for Seiza: ${ext}. Use JPG/PNG/WEBP/FITS.`,
        `Formato no compatible con Seiza: ${ext}. Use JPG/PNG/WEBP/FITS.`,
        `Für Seiza nicht unterstütztes Format: ${ext}. Verwenden Sie JPG/PNG/WEBP/FITS.`,
      ),
  },

  // ── solve-field ─────────────────────────────────────────────────────────────
  solveField: {
    notFound: (lang: ServerLang, bin: string) =>
      m(
        lang,
        `solve-field introuvable. Vérifiez SOLVE_FIELD_PATH dans Paramètres (actuel : ${bin}).`,
        `solve-field executable not found. Check SOLVE_FIELD_PATH in Settings (current: ${bin}).`,
        `No se encuentra el ejecutable solve-field. Compruebe SOLVE_FIELD_PATH en Ajustes (actual: ${bin}).`,
        `Programm solve-field nicht gefunden. Prüfen Sie SOLVE_FIELD_PATH in den Einstellungen (aktuell: ${bin}).`,
      ),

    noIndexFiles: (lang: ServerLang) =>
      m(
        lang,
        "solve-field échoué : fichiers d'index manquants. Exécutez : sudo bash scripts/install-solve-field.sh",
        'solve-field failed: index files not found. Run: sudo bash scripts/install-solve-field.sh',
        'solve-field ha fallado: faltan los archivos de índice. Ejecute: sudo bash scripts/install-solve-field.sh',
        'solve-field fehlgeschlagen: Indexdateien fehlen. Führen Sie aus: sudo bash scripts/install-solve-field.sh',
      ),

    noPyfits: (lang: ServerLang) =>
      m(
        lang,
        'solve-field échoué : dépendance Python manquante (pyfits/astropy). Exécutez : pip3 install astropy',
        'solve-field failed: missing Python dependency (pyfits/astropy). Run: pip3 install astropy',
        'solve-field ha fallado: falta una dependencia de Python (pyfits/astropy). Ejecute: pip3 install astropy',
        'solve-field fehlgeschlagen: Python-Abhängigkeit fehlt (pyfits/astropy). Führen Sie aus: pip3 install astropy',
      ),

    noSolution: (lang: ServerLang, fields: number, matches: number) =>
      m(
        lang,
        `Aucune solution trouvée. solve-field a examiné ${fields} champs et trouvé ${matches} correspondances`,
        `No solution found. solve-field examined ${fields} fields and found ${matches} matches`,
        `No se ha encontrado ninguna solución. solve-field examinó ${fields} campos y encontró ${matches} coincidencias`,
        `Keine Lösung gefunden. solve-field hat ${fields} Felder geprüft und ${matches} Übereinstimmungen gefunden`,
      ),

    noSolutionCauses: (lang: ServerLang) =>
      m(
        lang,
        ". Causes possibles : (1) Image avec peu d'étoiles détectables, (2) Position catalogue incorrecte, (3) FOV estimé incorrect. Essayez : ",
        '. Possible causes: (1) Image with few detectable stars, (2) Incorrect catalog position, (3) Wrong FOV estimate. Try: ',
        '. Causas posibles: (1) Imagen con pocas estrellas detectables, (2) Posición de catálogo incorrecta, (3) Estimación del campo de visión incorrecta. Pruebe: ',
        '. Mögliche Ursachen: (1) Bild mit wenigen erkennbaren Sternen, (2) Falsche Katalogposition, (3) Falsch geschätztes Gesichtsfeld. Versuchen Sie: ',
      ),

    noSolutionHintNone: (lang: ServerLang) =>
      m(
        lang,
        "(1) Indiquer l'objet cible, la focale et la taille des pixels, (2) Identification manuelle.",
        '(1) Enter the target object, the focal length and the pixel size, (2) Manual identification.',
        '(1) Indicar el objeto objetivo, la focal y el tamaño de píxel, (2) Identificación manual.',
        '(1) Zielobjekt, Brennweite und Pixelgröße angeben, (2) Manuelle Identifizierung.',
      ),

    noSolutionHintNoFov: (lang: ServerLang) =>
      m(
        lang,
        '(1) Indiquer la focale et la taille des pixels, (2) Identification manuelle.',
        '(1) Enter the focal length and the pixel size, (2) Manual identification.',
        '(1) Indicar la focal y el tamaño de píxel, (2) Identificación manual.',
        '(1) Brennweite und Pixelgröße angeben, (2) Manuelle Identifizierung.',
      ),

    noSolutionHintFull: (lang: ServerLang) =>
      m(
        lang,
        'Identification manuelle.',
        'Manual identification.',
        'Identificación manual.',
        'Manuelle Identifizierung.',
      ),

    failed: (lang: ServerLang, fields: number) =>
      m(
        lang,
        `solve-field échoué (${fields} champs examinés)`,
        `solve-field failed (${fields} fields examined)`,
        `solve-field ha fallado (${fields} campos examinados)`,
        `solve-field fehlgeschlagen (${fields} Felder geprüft)`,
      ),

    noWcsFile: (lang: ServerLang) =>
      m(
        lang,
        "solve-field n'a pas produit de fichier WCS",
        'solve-field did not produce a WCS file',
        'solve-field no ha generado ningún archivo WCS',
        'solve-field hat keine WCS-Datei erzeugt',
      ),

    notEnoughStars: (lang: ServerLang, n: number) =>
      m(
        lang,
        `Calibration WCS obtenue mais seulement ${n} étoiles de catalogue trouvées`,
        `WCS calibration obtained but only ${n} catalog stars found`,
        `Calibración WCS obtenida, pero solo se han encontrado ${n} estrellas del catálogo`,
        `WCS-Kalibrierung erhalten, aber nur ${n} Katalogsterne gefunden`,
      ),

    missingWcsKey: (lang: ServerLang, key: string) =>
      m(
        lang,
        `Clé WCS manquante : ${key}`,
        `Missing WCS key: ${key}`,
        `Falta la clave WCS: ${key}`,
        `WCS-Schlüssel fehlt: ${key}`,
      ),
  },

  // ── ASTAP ────────────────────────────────────────────────────────────────────
  astap: {
    timeout: (lang: ServerLang, secs: number, hinted: boolean) =>
      m(
        lang,
        `Délai ASTAP dépassé (${secs} s).` +
          (hinted
            ? ''
            : " Une résolution à l'aveugle (sans objet cible) balaie tout le ciel et peut être lente — indiquez un objet cible pour accélérer."),
        `ASTAP timed out (${secs} s).` +
          (hinted
            ? ''
            : ' A blind solve (no target object) searches the whole sky and can be slow — provide a target object to speed it up.'),
        `ASTAP ha superado el tiempo límite (${secs} s).` +
          (hinted
            ? ''
            : ' Una resolución a ciegas (sin objeto objetivo) recorre todo el cielo y puede ser lenta: indique un objeto objetivo para acelerarla.'),
        `ASTAP-Zeitlimit überschritten (${secs} s).` +
          (hinted
            ? ''
            : ' Eine Blindlösung (ohne Zielobjekt) durchsucht den ganzen Himmel und kann langsam sein – geben Sie ein Zielobjekt an, um sie zu beschleunigen.'),
      ),

    noDatabase: (lang: ServerLang, dir: string) =>
      m(
        lang,
        `ASTAP échoué. Vérifiez que la base de données d'étoiles est installée dans ${dir}. Exécutez : sudo bash scripts/install-astap.sh`,
        `ASTAP failed. Verify that the star database is installed in ${dir}. Run: sudo bash scripts/install-astap.sh`,
        `ASTAP ha fallado. Compruebe que la base de datos de estrellas está instalada en ${dir}. Ejecute: sudo bash scripts/install-astap.sh`,
        `ASTAP fehlgeschlagen. Prüfen Sie, ob die Sterndatenbank in ${dir} installiert ist. Führen Sie aus: sudo bash scripts/install-astap.sh`,
      ),

    noSolution: (lang: ServerLang, stars: number, quads: number) =>
      m(
        lang,
        `Aucune solution trouvée. ASTAP a détecté ${stars} étoiles et ${quads} quads dans l'image`,
        `No solution found. ASTAP detected ${stars} stars and ${quads} quads in the image`,
        `No se ha encontrado ninguna solución. ASTAP detectó ${stars} estrellas y ${quads} cuadriláteros en la imagen`,
        `Keine Lösung gefunden. ASTAP hat ${stars} Sterne und ${quads} Vierecke im Bild erkannt`,
      ),

    noSolutionFov: (lang: ServerLang, fov: string) =>
      m(
        lang,
        ` (dernière tentative : FOV ${fov}°)`,
        ` (last attempt: FOV ${fov}°)`,
        ` (último intento: campo de visión ${fov}°)`,
        ` (letzter Versuch: Gesichtsfeld ${fov}°)`,
      ),

    noSolutionCauses: (lang: ServerLang) =>
      m(
        lang,
        ". Causes possibles : (1) Traitement intensif de l'image déformant les motifs d'étoiles, (2) Nébulosité importante perturbant la détection, (3) Position catalogue incorrecte. Essayez : ",
        '. Possible causes: (1) Heavy image processing distorting star patterns, (2) Significant nebulosity interfering with detection, (3) Incorrect catalog position. Try: ',
        '. Causas posibles: (1) Procesado intenso de la imagen que deforma los patrones de estrellas, (2) Nebulosidad importante que dificulta la detección, (3) Posición de catálogo incorrecta. Pruebe: ',
        '. Mögliche Ursachen: (1) Starke Bildbearbeitung, die die Sternmuster verzerrt, (2) Ausgeprägter Nebel, der die Erkennung stört, (3) Falsche Katalogposition. Versuchen Sie: ',
      ),

    noSolutionHintNone: (lang: ServerLang) =>
      m(
        lang,
        '(1) Fournir une indication de position (objet cible), (2) Utiliser le solveur en ligne, ou (3) Identification manuelle.',
        '(1) Provide position hint (target object), (2) Use online solver, or (3) Manual identification.',
        '(1) Indicar una posición aproximada (objeto objetivo), (2) Usar el solucionador en línea, o (3) Identificación manual.',
        '(1) Ungefähre Position angeben (Zielobjekt), (2) Den Online-Löser verwenden, oder (3) Manuelle Identifizierung.',
      ),

    noSolutionHintGiven: (lang: ServerLang) =>
      m(
        lang,
        '(1) Utiliser le solveur en ligne, ou (2) Identification manuelle.',
        '(1) Use online solver, or (2) Manual identification.',
        '(1) Usar el solucionador en línea, o (2) Identificación manual.',
        '(1) Den Online-Löser verwenden, oder (2) Manuelle Identifizierung.',
      ),

    failed: (lang: ServerLang, stars: number) =>
      m(
        lang,
        `ASTAP échoué (${stars} étoiles détectées)`,
        `ASTAP failed (${stars} stars detected)`,
        `ASTAP ha fallado (${stars} estrellas detectadas)`,
        `ASTAP fehlgeschlagen (${stars} Sterne erkannt)`,
      ),

    noWcsFile: (lang: ServerLang) =>
      m(
        lang,
        "ASTAP n'a pas produit de fichier WCS",
        'ASTAP did not produce a WCS file',
        'ASTAP no ha generado ningún archivo WCS',
        'ASTAP hat keine WCS-Datei erzeugt',
      ),

    missingWcsKey: (lang: ServerLang, key: string) =>
      m(
        lang,
        `Clé WCS manquante : ${key}`,
        `Missing WCS key: ${key}`,
        `Falta la clave WCS: ${key}`,
        `WCS-Schlüssel fehlt: ${key}`,
      ),

    badSolution: (lang: ServerLang, dist: string) =>
      m(
        lang,
        `ASTAP a trouvé une solution incorrecte (${dist}° de la position attendue). Essayez le solveur en ligne (astrometry.net).`,
        `ASTAP found an incorrect solution (${dist}° away from expected position). Try using the online solver (astrometry.net).`,
        `ASTAP ha encontrado una solución incorrecta (a ${dist}° de la posición esperada). Pruebe el solucionador en línea (astrometry.net).`,
        `ASTAP hat eine falsche Lösung gefunden (${dist}° von der erwarteten Position entfernt). Versuchen Sie den Online-Löser (astrometry.net).`,
      ),

    distortedSolution: (lang: ServerLang, skew: string) =>
      m(
        lang,
        `ASTAP a trouvé une fausse solution déformée (cisaillement de ${skew}° ; une vraie solution astrométrique n'a aucun cisaillement). L'échelle était probablement inconnue. Essayez le solveur en ligne (astrometry.net).`,
        `ASTAP found a distorted false solution (${skew}° shear; a real astrometric solution has none). The scale was likely unknown. Try using the online solver (astrometry.net).`,
        `ASTAP ha encontrado una solución falsa deformada (cizalla de ${skew}°; una solución astrométrica real no tiene ninguna). Probablemente la escala era desconocida. Pruebe el solucionador en línea (astrometry.net).`,
        `ASTAP hat eine verzerrte falsche Lösung gefunden (Scherung von ${skew}°; eine echte astrometrische Lösung hat keine). Der Maßstab war wahrscheinlich unbekannt. Versuchen Sie den Online-Löser (astrometry.net).`,
      ),

    notEnoughCatalogStars: (lang: ServerLang) =>
      m(
        lang,
        "Pas assez d'étoiles du catalogue dans le champ résolu",
        'Not enough catalog stars in the solved field',
        'No hay suficientes estrellas del catálogo en el campo resuelto',
        'Nicht genug Katalogsterne im gelösten Feld',
      ),
  },

  // ── HTTP API (server/routes/*.ts) ────────────────────────────────────────────
  api: {
    missingFile: (lang: ServerLang) =>
      m(lang, 'Fichier manquant', 'Missing file', 'Falta el archivo', 'Datei fehlt'),

    noFile: (lang: ServerLang) =>
      m(
        lang,
        'Aucun fichier fourni',
        'No file provided',
        'No se ha proporcionado ningún archivo',
        'Keine Datei angegeben',
      ),

    unsupportedWcsFormat: (lang: ServerLang) =>
      m(
        lang,
        'Format non supporté. Utilisez TIFF, FITS ou XISF.',
        'Unsupported format. Use TIFF, FITS or XISF.',
        'Formato no compatible. Use TIFF, FITS o XISF.',
        'Nicht unterstütztes Format. Verwenden Sie TIFF, FITS oder XISF.',
      ),

    noWcsData: (lang: ServerLang) =>
      m(
        lang,
        "Aucune donnée WCS trouvée dans le fichier. Ce fichier n'a pas été résolu astrométriquement.",
        'No WCS metadata found in this file. The file was not plate-solved.',
        'No se han encontrado datos WCS en este archivo. El archivo no ha sido resuelto astrométricamente.',
        'Keine WCS-Daten in dieser Datei gefunden. Die Datei wurde nicht astrometrisch gelöst.',
      ),

    noImageDimensions: (lang: ServerLang) =>
      m(
        lang,
        "Dimensions de l'image introuvables",
        'Image dimensions not found',
        'No se encuentran las dimensiones de la imagen',
        'Bildabmessungen nicht gefunden',
      ),

    cannotDetermineImageDimensions: (lang: ServerLang) =>
      m(
        lang,
        "Impossible de déterminer les dimensions de l'image",
        'Cannot determine image dimensions',
        'No se pueden determinar las dimensiones de la imagen',
        'Die Bildabmessungen können nicht bestimmt werden',
      ),

    notEnoughCatalogStars: (lang: ServerLang) =>
      m(
        lang,
        "Pas assez d'étoiles du catalogue dans le champ",
        'Not enough catalog stars in field',
        'No hay suficientes estrellas del catálogo en el campo',
        'Nicht genug Katalogsterne im Feld',
      ),

    solveCanceled: (lang: ServerLang) =>
      m(lang, 'Résolution annulée', 'Solve canceled', 'Resolución cancelada', 'Lösung abgebrochen'),

    unsupportedFormatAstap: (lang: ServerLang, ext: string) =>
      m(
        lang,
        `Format non pris en charge pour ASTAP : ${ext}. Utilisez JPG/PNG/WEBP/FITS.`,
        `Unsupported format for ASTAP: ${ext}. Use JPG/PNG/WEBP/FITS.`,
        `Formato no compatible con ASTAP: ${ext}. Use JPG/PNG/WEBP/FITS.`,
        `Für ASTAP nicht unterstütztes Format: ${ext}. Verwenden Sie JPG/PNG/WEBP/FITS.`,
      ),

    unsupportedFormatSolveField: (lang: ServerLang, ext: string) =>
      m(
        lang,
        `Format non pris en charge pour solve-field : ${ext}. Utilisez JPG/PNG/WEBP/TIFF/FITS.`,
        `Unsupported format for solve-field: ${ext}. Use JPG/PNG/WEBP/TIFF/FITS.`,
        `Formato no compatible con solve-field: ${ext}. Use JPG/PNG/WEBP/TIFF/FITS.`,
        `Für solve-field nicht unterstütztes Format: ${ext}. Verwenden Sie JPG/PNG/WEBP/TIFF/FITS.`,
      ),

    unsupportedRawFormat: (lang: ServerLang, ext: string) =>
      m(
        lang,
        `Format brut non pris en charge : ${ext}. Utilisez TIFF, FITS ou XISF.`,
        `Unsupported raw format: ${ext}. Use TIFF, FITS or XISF.`,
        `Formato bruto no compatible: ${ext}. Use TIFF, FITS o XISF.`,
        `Nicht unterstütztes Rohformat: ${ext}. Verwenden Sie TIFF, FITS oder XISF.`,
      ),

    rawDecodeFailed: (lang: ServerLang, detail: string) =>
      m(
        lang,
        `Impossible de convertir le fichier brut : ${detail}`,
        `Could not convert the raw file: ${detail}`,
        `No se ha podido convertir el archivo bruto: ${detail}`,
        `Die Rohdatei konnte nicht konvertiert werden: ${detail}`,
      ),

    rawTooLarge: (lang: ServerLang) =>
      m(
        lang,
        'Fichier brut trop volumineux (max 600 Mo)',
        'Raw file too large (max 600 MB)',
        'Archivo bruto demasiado grande (máx. 600 MB)',
        'Rohdatei zu groß (max. 600 MB)',
      ),

    astapError: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Erreur ASTAP : ${err}`,
        `ASTAP error: ${err}`,
        `Error de ASTAP: ${err}`,
        `ASTAP-Fehler: ${err}`,
      ),

    solveFieldError: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Erreur solve-field : ${err}`,
        `solve-field error: ${err}`,
        `Error de solve-field: ${err}`,
        `solve-field-Fehler: ${err}`,
      ),

    invalidSkybotParams: (lang: ServerLang) =>
      m(
        lang,
        'Paramètres de recherche SkyBoT invalides',
        'Invalid SkyBoT search parameters',
        'Parámetros de búsqueda de SkyBoT no válidos',
        'Ungültige SkyBoT-Suchparameter',
      ),

    skybotError: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Erreur SkyBoT : ${err}`,
        `SkyBoT error: ${err}`,
        `Error de SkyBoT: ${err}`,
        `SkyBoT-Fehler: ${err}`,
      ),

    invalidTnsParams: (lang: ServerLang) =>
      m(
        lang,
        'Paramètres de recherche TNS invalides',
        'Invalid TNS search parameters',
        'Parámetros de búsqueda de TNS no válidos',
        'Ungültige TNS-Suchparameter',
      ),

    tnsError: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Erreur TNS : ${err}`,
        `TNS error: ${err}`,
        `Error de TNS: ${err}`,
        `TNS-Fehler: ${err}`,
      ),

    tnsRateLimited: (lang: ServerLang, seconds: number | null) =>
      m(
        lang,
        `Le serveur TNS limite les recherches — réessayez dans ${seconds ?? 60} s`,
        `The TNS server is rate-limiting searches — try again in ${seconds ?? 60} s`,
        `El servidor de TNS está limitando las búsquedas: vuelva a intentarlo en ${seconds ?? 60} s`,
        `Der TNS-Server begrenzt die Suchanfragen – versuchen Sie es in ${seconds ?? 60} s erneut`,
      ),

    cometElementsError: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Impossible de charger les orbites des comètes (MPC) : ${err}`,
        `Could not load comet orbits (MPC): ${err}`,
        `No se han podido cargar las órbitas de los cometas (MPC): ${err}`,
        `Die Kometenbahnen (MPC) konnten nicht geladen werden: ${err}`,
      ),

    astrometryNotConfiguredOnServer: (lang: ServerLang) =>
      m(
        lang,
        'ASTROMETRY_API_KEY non configurée sur le serveur',
        'ASTROMETRY_API_KEY not configured on server',
        'ASTROMETRY_API_KEY no está configurada en el servidor',
        'ASTROMETRY_API_KEY ist auf dem Server nicht konfiguriert',
      ),

    astrometryNotConfigured: (lang: ServerLang) =>
      m(
        lang,
        'ASTROMETRY_API_KEY non configurée',
        'ASTROMETRY_API_KEY not configured',
        'ASTROMETRY_API_KEY no está configurada',
        'ASTROMETRY_API_KEY ist nicht konfiguriert',
      ),

    invalidSubmissionId: (lang: ServerLang) =>
      m(
        lang,
        'Identifiant de soumission invalide',
        'Invalid submission ID',
        'Identificador de envío no válido',
        'Ungültige Übermittlungs-ID',
      ),

    invalidJobId: (lang: ServerLang) =>
      m(lang, 'Job ID invalide', 'Invalid job ID', 'Job ID no válido', 'Ungültige Job-ID'),
  },

  // ── Start-up: a database update that failed (the desktop app's dialog) ────────
  databaseUpdate: {
    message: (lang: ServerLang) =>
      m(
        lang,
        "MyAstroSky n'a pas pu mettre à jour sa base de données. Vos données sont intactes.",
        'MyAstroSky could not update its database. Your data is intact.',
        'MyAstroSky no ha podido actualizar su base de datos. Sus datos están intactos.',
        'MyAstroSky konnte seine Datenbank nicht aktualisieren. Ihre Daten sind unversehrt.',
      ),

    detail: (lang: ServerLang, err: string) =>
      m(
        lang,
        `Installez une version plus récente de l'application, ou réinstallez la précédente. En attendant, vous pouvez enregistrer une sauvegarde complète.

${err}`,
        `Install a newer version of the app, or reinstall the previous one. Meanwhile, you can save a full backup.

${err}`,
        `Instale una versión más reciente de la aplicación o vuelva a instalar la anterior. Mientras tanto, puede guardar una copia de seguridad completa.

${err}`,
        `Installieren Sie eine neuere Version der App oder installieren Sie die vorherige erneut. In der Zwischenzeit können Sie eine vollständige Sicherung speichern.

${err}`,
      ),

    saveBackup: (lang: ServerLang) =>
      m(
        lang,
        'Enregistrer une sauvegarde…',
        'Save a backup…',
        'Guardar una copia de seguridad…',
        'Sicherung speichern…',
      ),

    quit: (lang: ServerLang) => m(lang, 'Quitter', 'Quit', 'Salir', 'Beenden'),

    saved: (lang: ServerLang, file: string) =>
      m(
        lang,
        `Sauvegarde enregistrée : ${file}`,
        `Backup saved: ${file}`,
        `Copia de seguridad guardada: ${file}`,
        `Sicherung gespeichert: ${file}`,
      ),

    saveFailed: (lang: ServerLang, err: string) =>
      m(
        lang,
        `La sauvegarde a échoué : ${err}`,
        `The backup failed: ${err}`,
        `La copia de seguridad ha fallado: ${err}`,
        `Die Sicherung ist fehlgeschlagen: ${err}`,
      ),
  },
};
