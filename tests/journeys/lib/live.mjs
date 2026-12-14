// A screen that shows a running clock (the page "Info initialisation goto"): its times differ on every run, and from
// its board. A state of the map says so with `live: true`; only its times are then left out, everything else is compared.

// In words: the date of the build (page "À propos"), the times of day, the sidereal time and hour angle, the Julian day, the tenths of a second, and the line
// that says where the time comes from (the phone's receiver is not there in a browser) and how far the device is off.
const TIMES = [
  /(GPS|Serveur de temps en ligne) · (?:le téléphone|l'ordinateur) (avance|retarde) de [\d.]+ m?s( \(± [\d.]+ m?s\))?/g,
  /\d{4}-\d{2}-\d{2}T[\d:.]+Z/g,
  /(?<![+\d-])\d{1,2}:\d{2}(:\d{2})?( [AP]M)?(?!\d)/g,
  /\d{1,2}h \d{2}m \d{2}s/g,
  /(?<!\d)\d{7}\.\d+/g,
  /(?<=^|\s)\.\d(?=\s|$)/g,
];
// On every screen: the code an error message ends with ("Réf. HORIZON_COMPUTE_FAILED · 7K3Q"), drawn at random, and the
// file a backup was written to, named by the second it was made (its folder is the device's: a browser has none), and how far a
// work under way is ("Import des photos… 45 %"). The disk's free space is the machine's, and a shared sky's size is its
// pictures' (tiny ones in the test data).
const CODES = [
  /(?<=Réf\. \w+ · )[0-9A-Z]{4}\b/g,
  /(?:[A-Z]:\\)?(?:[\w-]+[\\/])*sky-export-\d{4}(?:-\d{2}){5}\.zip/g,
  /(?<=…\s)\d{1,3}(?=\s%)/g,
  /(?<=Espace libre : |photo\(s\), )[\d.]+ [KMGT]?B\b/g,
];
const still = (text, live) =>
  [...CODES, ...(live ? TIMES : [])].reduce((t, re) => t.replace(re, '⏱'), text);

/** The same text but for what changes on every run: an error's code, and the times of a running clock (`live`). */
export const sameButTime = (a, b, live = true) =>
  a !== b && typeof a === 'string' && typeof b === 'string' && still(a, live) === still(b, live);

/** The app's text with the board's error codes and backup files, for the board to keep its own where the rest changes. */
export function withBoardCodes(app, board) {
  return CODES.reduce((text, re) => {
    const drawn = board.match(re) ?? [];
    if (drawn.length !== (text.match(re) ?? []).length) return text;
    let i = 0;
    return text.replace(re, () => drawn[i++]);
  }, app);
}

/** A progress bar with nothing done yet (0 %) where the board's is under way: how far the work is, as its percentage. */
const progressOf = (p, b) =>
  p.kind === 'progress' &&
  p.paint?.fills.length === 1 &&
  b.paint?.fills.length === 2 &&
  p.paint.fills[0] === b.paint.fills[0]
    ? { paint: { ...p.paint, fills: b.paint.fills } }
    : {};

/** The app's pieces with the board's times and error codes where a text differs by them only. */
export function withBoardTimes(app, board, live = true) {
  const drawn = new Map(board.map((p) => [p.path, p]));
  return app.map((p) => {
    const b = drawn.get(p.path);
    if (!b) return p;
    // The texts outside every piece, paired in order: without those that are below one side's screen.
    const rest = [...(p.below ?? [])];
    const missing = (b.leaves?.length ?? 0) > (p.leaves?.length ?? 0);
    const theirs = b.leaves?.filter((l) => {
      const at = missing && !p.leaves?.includes(l) ? rest.indexOf(l) : -1;
      if (at >= 0) rest.splice(at, 1);
      return at < 0;
    });
    const leaves = p.leaves?.map((l, i) => (sameButTime(l, theirs?.[i], live) ? theirs[i] : l));
    return {
      ...p,
      ...(leaves ? { leaves } : {}),
      ...progressOf(p, b),
      // As wide as its figures: its width and its left edge are theirs, its height and the rest are compared.
      ...(sameButTime(p.text, b.text, live) ? { text: b.text, w: b.w, x: b.x } : {}),
    };
  });
}
