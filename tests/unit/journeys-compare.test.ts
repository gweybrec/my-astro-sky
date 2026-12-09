import { describe, expect, it } from 'vitest';
import { compareScreens, createComponentSizes } from '../journeys/lib/boards.mjs';

// A piece as readScreen gives it (lib/pieces.mjs).
const piece = (path: string, box: [number, number, number, number], more = {}) => {
  const kind = path.split(' / ').at(-1)!.split(':')[0];
  return {
    path,
    kind,
    id: path.split(':').at(-1),
    layer: '',
    x: box[0],
    y: box[1],
    w: box[2],
    h: box[3],
    cut: false,
    text: '',
    on: false,
    off: false,
    inner: '',
    lines: 1,
    ...more,
  };
};

const screen = () => [
  piece('topbar-button:targets.formTitle', [360, 30, 40, 40]),
  piece('row:M31', [0, 100, 412, 72], { text: "Galaxie d'Andromède" }),
  piece('row:M31 / badge:type', [16, 140, 80, 20], { text: 'Galaxie' }),
  piece('row:M33', [0, 172, 412, 72], { text: 'Galaxie du Triangle' }),
  piece('tab-bar:tab-bar', [0, 835, 412, 80], { inner: 'tab' }),
];

describe('compareScreens', () => {
  it('finds nothing between a screen and the same board', () => {
    expect(compareScreens(screen(), screen())).toEqual([]);
  });

  it('matches pieces by their marks, not by their order', () => {
    expect(compareScreens(screen(), [...screen()].reverse())).toEqual([]);
  });

  it('allows one pixel, not two', () => {
    const board = screen();
    board[1] = { ...board[1], h: 73 };
    expect(compareScreens(screen(), board)).toEqual([]);
    // The row below moves down with it: only the size differs.
    board[1] = { ...board[1], h: 74 };
    board[3] = { ...board[3], y: 174 };
    expect(compareScreens(screen(), board)).toEqual([
      "row:M31 « Galaxie d'Andromède » : 412×72 dans l'app, 412×74 sur la planche",
    ]);
  });

  it('reports a piece on one side only, a text, and the states on and greyed out', () => {
    const app = screen();
    const board = screen().filter((p) => p.path !== 'row:M33');
    board[1] = { ...board[1], text: 'Andromède', on: true };
    board[0] = { ...board[0], off: true };
    expect(compareScreens(app, board)).toEqual([
      "row:M33 « Galaxie du Triangle » : dans l'app, pas sur la planche",
      "topbar-button:targets.formTitle : disponible dans l'app, grisé sur la planche",
      "row:M31 « Galaxie d'Andromède » : texte « Galaxie d'Andromède » dans l'app, « Andromède » sur la planche",
      "row:M31 « Galaxie d'Andromède » : inactif dans l'app, actif sur la planche",
    ]);
  });

  it('sends drawings and near widths to a side-by-side review, and names a missing mark', () => {
    const app = [
      ...screen(),
      piece('map:map', [0, 60, 412, 700]),
      piece('row:M31 / helper:hint', [16, 150, 200, 20], {
        text: 'Au hasard',
        leaves: ['Au hasard'],
      }),
      piece('screen', [0, 0, 0, 0], { leaves: [] }),
    ];
    const board = [
      ...screen(),
      piece('map:map', [0, 60, 412, 700], { text: 'Carte du ciel' }),
      piece('row:M31 / helper:hint', [16, 150, 200, 20], {
        text: 'Au hasard',
        leaves: ['Au hasard'],
      }),
      piece('screen', [0, 0, 0, 0], { leaves: ['Au hasard', 'Clavier'] }),
    ];
    board[3] = { ...board[3], w: 410 };
    const found = compareScreens(app, board, { detail: true }).map((d) => [d.kind, d.text]);
    expect(found).toEqual([
      ['review', 'map:map : dessin, à comparer côte à côte'],
      [
        'mark',
        "« Au hasard » : hors des pièces sur la planche, dans row:M31 / helper:hint dans l'app",
      ],
      ['gap', "« Clavier » : hors des pièces sur la planche, absent dans l'app"],
      ['review', "row:M33 « Galaxie du Triangle » : 412×72 dans l'app, 410×72 sur la planche"],
    ]);
  });

  it('sends a shift that follows a neighbour drawn a few pixels wider to the review', () => {
    const tabs = (w: number) => [
      piece('tab-bar:tab-bar', [0, 835, 412, 80]),
      piece('tab-bar:tab-bar / tab:sky', [20, 850, w, 45], { text: 'Ciel' }),
      piece('tab-bar:tab-bar / tab:gallery', [20 + w + 50, 850, 42, 45], { text: 'Galerie' }),
    ];
    const found = compareScreens(
      tabs(40),
      tabs(42).map((p, i) => (i === 2 ? { ...p, x: 114 } : p)),
      {
        detail: true,
      },
    ).map((d) => d.kind);
    expect(found).toEqual(['review', 'review']);
  });

  it('compares a list whole, however far it is scrolled', () => {
    const sheet = piece('sheet:search', [0, 300, 412, 615], { layer: 'sheet:search' });
    const row = (id: string, y: number, more = {}) =>
      piece(`sheet:search / row:${id}`, [0, y, 412, 56], { layer: 'sheet:search', ...more });
    // The app's sheet scrolled down: its first row is scrolled away, the board shows it.
    const app = [
      sheet,
      row('sort', 340, { out: true, scrolled: true, drawn: false, text: 'Trier par' }),
      row('max', 396, { text: 'Max' }),
    ];
    const board = [sheet, row('sort', 340, { text: 'Trier' }), row('max', 396, { text: 'Max' })];
    expect(compareScreens(app, board)).toEqual([
      "sheet:search / row:sort « Trier par » : texte « Trier par » dans l'app, « Trier » sur la planche",
    ]);
    // What is scrolled away on its only side is missing from a board that shows its sheet whole; not from one whose sheet
    // goes on below its screen (a row cut at its bottom).
    const missing = "sheet:search / row:filters « Filtres » : dans l'app, pas sur la planche";
    const extra = [...app, row('filters', 508, { out: true, scrolled: true, text: 'Filtres' })];
    expect(compareScreens(extra, board)).toContain(missing);
    const longBoard = [...board, row('alt', 860, { cut: true, text: 'Altitude' })];
    expect(compareScreens(extra, longBoard)).not.toContain(missing);
    // A row the app holds under another sheet is not missing from it.
    const covered = [...app, row('filters', 508, { out: true, text: 'Filtres' })];
    const boardBelow = [
      ...board,
      row('filters', 900, { out: true, scrolled: true, text: 'Filtres' }),
    ];
    expect(compareScreens(covered, boardBelow)).toHaveLength(1);
    // The app holds its whole list: what the board has below its fold and the app has not is missing from the app,
    // under the row missing beside it (one cause).
    const nameRow = row('name', 900, { out: true, scrolled: true, text: 'Nom' });
    expect(compareScreens(app, [...longBoard, nameRow])).toEqual([
      "sheet:search / row:alt « Altitude » : sur la planche, pas dans l'app",
      "↳ sheet:search / row:name « Nom » : sur la planche, pas dans l'app",
      "sheet:search / row:sort « Trier par » : texte « Trier par » dans l'app, « Trier » sur la planche",
    ]);
  });

  it('puts what follows from one difference under it', () => {
    const sheet = (h: number, more = {}) =>
      piece('sheet:sort', [0, 915 - h, 412, h], { layer: 'sheet:sort', ...more });
    const inSheet = (path: string, box: [number, number, number, number], more = {}) =>
      piece(`sheet:sort / ${path}`, box, { layer: 'sheet:sort', ...more });
    // A row taller: the sheet holding it is taller by as much (its edges keep their distance to its content).
    const app = [
      sheet(300),
      inSheet('sheet-handle:sheet-handle', [190, 623, 32, 4]),
      inSheet('row:a', [0, 650, 412, 73]),
      inSheet('row:b', [0, 723, 412, 56]),
    ];
    const board = [
      sheet(283),
      inSheet('sheet-handle:sheet-handle', [190, 640, 32, 4]),
      inSheet('row:a', [0, 667, 412, 56]),
      inSheet('row:b', [0, 723, 412, 56]),
    ];
    expect(compareScreens(app, board)).toEqual([
      "sheet:sort / row:a : 412×73 dans l'app, 412×56 sur la planche",
      "↳ sheet:sort : 412×300 dans l'app, 412×283 sur la planche",
    ]);
    // Two buttons on one line trading width: one cause.
    const line = (w: number) => [
      piece('button:gear', [16, 100, w, 48], { text: 'Newton' }),
      piece('button:types', [16 + w + 8, 100, 372 - w, 48], { text: '15 types' }),
    ];
    expect(compareScreens(line(271), line(289))).toEqual([
      "button:gear « Newton » : 271×48 dans l'app, 289×48 sur la planche",
      "↳ button:types « 15 types » : 101×48 dans l'app, 83×48 sur la planche",
    ]);
    // A piece more in the app pushes the one below it: the place follows the piece more.
    const list = (more: boolean) => [
      piece('row:M42', [0, 100, 412, 120]),
      ...(more ? [piece('section-header:outside', [0, 220, 412, 40])] : []),
      piece('row:SH2', [0, more ? 260 : 220, 412, 120]),
    ];
    // A segment more on a line: the others share the line otherwise.
    const segments = (more: boolean) => [
      piece('segment:directions', [16, 400, more ? 126 : 190, 48], { text: 'Directions' }),
      ...(more
        ? [piece('segment:observatory', [143, 400, 126, 48], { text: 'Observatoire' })]
        : []),
      piece('segment:region', more ? [270, 400, 126, 48] : [206, 400, 190, 48], { text: 'Région' }),
    ];
    expect(compareScreens(segments(true), segments(false))).toEqual([
      "segment:observatory « Observatoire » : dans l'app, pas sur la planche",
      "↳ segment:directions « Directions » : 126×48 dans l'app, 190×48 sur la planche",
      "↳ segment:region « Région » : 126×48 dans l'app, 190×48 sur la planche",
      "↳ segment:region « Région » : 128 px à droite de segment:directions dans l'app, 0 sur la planche",
    ]);
    expect(compareScreens(list(true), list(false))).toEqual([
      "section-header:outside : dans l'app, pas sur la planche",
      "↳ row:SH2 : 40 px sous row:M42 dans l'app, 0 sur la planche",
    ]);
  });

  it('compares a chart by its box only: what it draws is data', () => {
    const chart = (text: string, h: number) => [piece('chart:chart', [16, 300, 380, h], { text })];
    expect(compareScreens(chart('20° 40° 20:00', 160), chart('20° 60° 22:00', 160))).toEqual([]);
    expect(compareScreens(chart('20°', 160), chart('20°', 180))).toEqual([
      "chart:chart « 20° » : 380×160 dans l'app, 380×180 sur la planche",
    ]);
  });

  it('places a sheet by its bottom: its top follows its size', () => {
    const sheet = (h: number) => [
      piece('sheet:sort', [0, 915 - h, 412, h], { layer: 'sheet:sort' }),
    ];
    expect(compareScreens(sheet(500), sheet(550))).toEqual([
      "sheet:sort : 412×500 dans l'app, 412×550 sur la planche",
    ]);
  });

  it('reports a piece on one side only once, not the pieces inside it', () => {
    const board = screen().filter((p) => !p.path.startsWith('row:M31'));
    expect(compareScreens(screen(), board)).toEqual([
      "row:M31 « Galaxie d'Andromède » : dans l'app, pas sur la planche",
    ]);
  });

  it('reports a moved piece by its gap to its neighbour, once', () => {
    // The second row 8 px lower: its gap under the first differs; the bar at the bottom is measured from the bottom.
    const board = screen();
    board[3] = { ...board[3], y: 180 };
    expect(compareScreens(screen(), board)).toEqual([
      "row:M33 « Galaxie du Triangle » : 0 px sous row:M31 dans l'app, 8 sur la planche",
    ]);
  });

  it('places a piece inside another from that piece, and says nothing of it when its holder is resized', () => {
    const board = screen();
    board[2] = { ...board[2], x: 20 };
    expect(compareScreens(screen(), board)).toEqual([
      "row:M31 / badge:type « Galaxie » : à 16 px du bord gauche de row:M31 dans l'app, 20 sur la planche",
    ]);
    board[1] = { ...board[1], h: 80 };
    board[3] = { ...board[3], y: 180 };
    expect(compareScreens(screen(), board)).toEqual([
      "row:M31 « Galaxie d'Andromède » : 412×72 dans l'app, 412×80 sur la planche",
    ]);
  });

  it('gives no size or place to a piece that draws nothing', () => {
    const board = screen();
    board[2] = { ...board[2], x: 40, h: 30, drawn: false };
    expect(compareScreens(screen(), board)).toEqual([]);
  });

  it('reports a piece one side writes as text in its holder as one missing mark', () => {
    const app = [...screen(), piece('button:rating=1', [16, 300, 60, 48], { text: '1 ★' })];
    const board = [
      ...screen(),
      piece('button:rating=1', [16, 300, 60, 48], { text: '1' }),
      piece('button:rating=1 / rating:rating', [40, 314, 20, 20], { text: '★' }),
    ];
    expect(compareScreens(app, board)).toEqual([
      "button:rating=1 / rating:rating « ★ » : une pièce sur la planche, du texte de button:rating=1 dans l'app",
    ]);
    // Another text is still another text.
    app[app.length - 1] = { ...app[app.length - 1], text: '2 ★' };
    expect(compareScreens(app, board)).toEqual([
      "button:rating=1 / rating:rating « ★ » : sur la planche, pas dans l'app",
      "button:rating=1 « 2 ★ » : texte « 2 ★ » dans l'app, « 1 » sur la planche",
    ]);
  });

  it('finds the words without their mark however deep their mark sits', () => {
    // The app marks a row's facts (a facts piece holding a fact piece); the board writes them in the row's text.
    const app = [
      piece('row:M27', [0, 100, 404, 119], { text: 'Dumbbell M27' }),
      piece('row:M27 / facts:facts', [16, 160, 372, 40], { text: '' }),
      piece('row:M27 / facts:facts / fact:mag', [16, 160, 120, 40], { text: 'Magnitude 7.4' }),
    ];
    const board = [piece('row:M27', [0, 100, 404, 119], { text: 'Dumbbell M27 Magnitude 7.4' })];
    expect(compareScreens(app, board)).toEqual([
      "row:M27 / facts:facts : une pièce dans l'app, du texte de row:M27 sur la planche",
    ]);
    // Other words: a missing piece and another text, as before.
    const other = [piece('row:M27', [0, 100, 404, 119], { text: 'Dumbbell M27 Magnitude 8.1' })];
    expect(compareScreens(app, other)).toEqual([
      "row:M27 / facts:facts : dans l'app, pas sur la planche",
      "row:M27 « Dumbbell M27 » : texte « Dumbbell M27 » dans l'app, « Dumbbell M27 Magnitude 8.1 » sur la planche",
    ]);
    // A piece without words (an icon) on one side only stays a missing piece.
    const icon = [...board, piece('row:M27 / icon-button:eye', [360, 110, 32, 32])];
    expect(compareScreens(board, icon)).toEqual([
      "row:M27 / icon-button:eye : sur la planche, pas dans l'app",
    ]);
  });

  it('tells the data the board shows from its look', () => {
    const kinds = (app: object[], board: object[]) =>
      compareScreens(app, board, { detail: true }).map((d: { kind: string }) => d.kind);
    const sheet = (text: string) => [piece('sheet:night', [0, 400, 412, 515], { text })];
    // Another month and another day: data.
    expect(kinds(sheet('Nuit novembre 2026 30'), sheet('Nuit octobre 2026 31'))).toEqual(['data']);
    // Another word of the app's own texts: look.
    expect(kinds(sheet('Nuit novembre 2026'), sheet('Date novembre 2026'))).toEqual(['gap']);
    // Another object in the list (a record): data; another button: look.
    const row = (id: string) => piece(`row:${id}`, [0, 100, 412, 72], { record: id, text: id });
    expect(kinds([row('M31')], [row('M33')])).toEqual(['data']);
    expect(kinds([], [piece('button:sort', [0, 100, 80, 48], { text: 'Trier' })])).toEqual(['gap']);
  });

  it('compares a piece cut by its list for its text and states only', () => {
    const board = screen();
    board[3] = { ...board[3], h: 40, cut: true };
    expect(compareScreens(screen(), board)).toEqual([]);
  });
});

describe('createComponentSizes', () => {
  it('reports a component whose height differs between screens, by the shape of its content', () => {
    const sizes = createComponentSizes();
    sizes.add('a', 'app', [piece('row:M31', [0, 0, 412, 72])]);
    sizes.add('b', 'planche', [piece('row:M33', [0, 0, 412, 72])]);
    sizes.add('c', 'app', [piece('row:M1', [0, 0, 412, 90], { lines: 2 })]);
    expect(sizes.report()).toEqual([]);
    sizes.add('d', 'planche', [piece('row:M2', [0, 0, 412, 75])]);
    expect(sizes.report()).toEqual([
      'row [sans pièce, 1 ligne] : 72 px (app: a ; planche: b) — 75 px (planche: d)',
    ]);
  });
});
