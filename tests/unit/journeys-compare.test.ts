import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  FONTS,
  compareScreens,
  createComponentSizes,
  sameColour,
  shapeOfSvg,
} from '../journeys/lib/boards.mjs';
import { sameButTime, withBoardCodes, withBoardTimes } from '../journeys/lib/live.mjs';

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

  it("gives a board drawn from the app's first row in sight the places of the rows it draws", () => {
    const line = (n: number, text: string, more = {}) =>
      piece(`row:${n}`, [0, n * 60, 412, 60], { text, record: `r${n}`, ...more });
    const away = { out: true, scrolled: true };
    const app = [line(1, 'Orion', away), line(2, 'Pléiades', { y: 0 }), line(3, 'Lyre', { y: 60 })];
    const board = [line(1, 'Pléiades', { y: 0 }), line(2, 'Lyre', { y: 60 })];
    expect(compareScreens(app, board)).toEqual([]);
    // The row above in sight in the app: the board shows other data.
    const seen = [line(1, 'Orion', { y: -60 }), app[1], app[2]];
    expect(compareScreens(seen, board)).not.toEqual([]);
  });

  it('pairs buttons of one key by the field they stand beside, not by their number', () => {
    const at = (y: number, id: string) => piece(`field:${id}`, [0, y, 400, 48]);
    const info = (y: number, n: number) =>
      piece(`icon-button:info${n > 1 ? `#${n}` : ''}`, [300, y, 24, 24]);
    const app = [info(0, 1), at(30, 'brand'), info(90, 2), at(120, 'pixel')];
    const board = [at(30, 'brand'), info(90, 1), at(120, 'pixel')];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((l) => l.text)).toEqual(["icon-button:info : dans l'app, pas sur la planche"]);
  });

  it('leaves out the line under the last row a board draws of a longer list, and a text below the screen', () => {
    const paint = (borders: string[]) => ({
      paint: { fills: [], borders, radius: 0, shadow: false, opacity: 1, icons: [] },
    });
    const row = (n: number, borders: string[]) =>
      piece(`row:${n}`, [0, n * 60, 412, 60], {
        text: `r${n}`,
        record: `r${n}`,
        ...paint(borders),
      });
    const line = ['1px rgba(1,2,3,1)'];
    const away = { scrolled: true, out: true };
    const long = [row(1, line), row(2, line), { ...row(3, []), ...away }];
    const board = [row(1, line), { ...row(2, []), cut: true }];
    const borders = (lines: string[]) => lines.filter((l) => l.includes('bordure'));
    expect(borders(compareScreens(long, board))).toEqual([]);
    // The same last row on both sides: the line is a difference.
    expect(borders(compareScreens(long.slice(0, 2), board))).toHaveLength(1);
    const texts = (leaves: string[], below: string[]) => [
      piece('screen', [0, 0, 412, 915], { leaves, below }),
    ];
    expect(compareScreens(texts(['12'], ['6']), texts(['12', '6'], []))).toEqual([]);
    expect(compareScreens(texts(['12'], []), texts(['12', '6'], []))).toHaveLength(1);
  });

  it('gives a group of a list the board draws shorter as other data', () => {
    const group = (n: number, id: string) => piece(`group-row:${id}`, [0, n * 60, 412, 60]);
    const lines = compareScreens([group(0, 'Cas'), group(1, 'Col')], [group(0, 'Cas')], {
      detail: true,
    });
    expect(lines.map((l) => l.kind)).toEqual(['data']);
  });

  it("puts what a taller title moves under it, and a list's narrower rows on one line", () => {
    const page = (more: number, width: number, text: string) => [
      piece('topbar-button:back', [0, 40 + more / 10, 40, 40]),
      piece('topbar-title:t', [50, 40 - more * 0.4, 200, 25 + more], { text }),
      piece('photo:photo', [0, 95 + more / 5, 412, 400 - more / 5]),
      piece('row:1', [0, 495, width, 57], { text: 'Deneb' }),
      piece('row:2', [0, 552, width, 57], { text: 'Sadr' }),
    ];
    const lines = compareScreens(
      page(25, 404, 'Identifier les étoiles, M13'),
      page(0, 412, 'Identifier les étoiles'),
      { detail: true },
    );
    expect(lines.filter((l) => l.kind !== 'review').map((l) => (l.a ?? l.b).path)).toEqual([
      'topbar-title:t',
      'row:1',
    ]);
  });

  it('prints one difference repeated on every item of a list as one', () => {
    const lines = (filter: boolean) =>
      [1, 2, 3].flatMap((n) => [
        piece(`line:mob-integration-${n}`, [0, n * 60, 412, 60]),
        ...(filter
          ? [
              piece(`line:mob-integration-${n} / field:filter`, [0, n * 60, 60, 40], {
                text: `F${n}`,
              }),
            ]
          : []),
      ]);
    const found = compareScreens(lines(false), lines(true), { detail: true });
    expect(found.map((l: { b: { path: string } }) => l.b.path)).toEqual([
      'line:mob-integration-1 / field:filter',
    ]);
    // Another difference on another item stays its own.
    const other = lines(true).filter((p) => !p.path.startsWith('line:mob-integration-3 /'));
    expect(compareScreens(lines(true), other, { detail: true })).toHaveLength(1);
  });

  it('names records by their place under their heading, and one the board never draws is a difference of look', () => {
    const chip = (n: number, y: number, text: string) =>
      piece(`chip:${n}`, [16, y, 80, 32], { text, record: text });
    const heading = (key: string, y: number) =>
      piece(`section-header:${key}`, [0, y, 412, 40], { text: key });
    const app = [
      heading('poi', 0),
      chip(1, 50, 'Comète'),
      heading('labels', 100),
      chip(2, 150, 'LRGB'),
    ];
    const board = [heading('poi', 0), heading('labels', 100), chip(1, 150, 'LRGB')];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((l: { kind: string; text: string }) => `${l.kind} ${l.text}`)).toEqual([
      "gap chip:1 « Comète » : dans l'app, pas sur la planche",
    ]);
  });

  it('keeps the places of records under a heading the board does not draw', () => {
    const row = (n: number, y: number, text: string) =>
      piece(`row:${n}`, [0, y, 412, 60], { text, record: text });
    const heading = piece('section-header:outside', [0, 60, 412, 40], { text: 'outside' });
    const app = [row(1, 0, 'Orion'), heading, row(2, 100, 'Lyre')];
    const board = [row(1, 0, 'Orion'), row(2, 60, 'Lyre')];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((l: { kind: string; text: string }) => `${l.kind} ${l.text}`)).toEqual([
      "gap section-header:outside « outside » : dans l'app, pas sur la planche",
    ]);
  });

  it('counts a missing drag handle as a difference of look', () => {
    const handle = piece('drag-handle:1', [0, 100, 40, 60], { record: 'r1' });
    const lines = compareScreens([], [handle], { detail: true });
    expect(lines.map((l: { kind: string }) => l.kind)).toEqual(['gap']);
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

  it('never places a bar in a photo the board draws under it', () => {
    const app = [
      piece('topbar-button:back', [8, 24, 48, 48]),
      piece('photo:photo', [0, 72, 412, 843], { pictures: false }),
    ];
    const board = [
      piece('topbar-button:back', [8, 24, 48, 48]),
      piece('photo:photo', [0, 0, 412, 915], { pictures: false }),
    ];
    expect(compareScreens(app, board)).toEqual([
      "photo:photo : 412×843 dans l'app, 412×915 sur la planche",
    ]);
  });

  it('takes a record under another heading on each side for data, with the gaps that follow from it', () => {
    const row = (rec: string, y: number) =>
      piece(`row:${rec}`, [0, y, 412, 40], { record: rec, text: rec });
    const head = (y: number) => piece('section-header:all', [16, y, 380, 20], { text: 'Tous' });
    // The app: Ha among the recent ones, then the heading, L, R. The board: Ha and L recent, then the heading, R.
    const app = [row('Ha', 100), head(160), row('L', 200), row('R', 240)];
    const board = [row('Ha', 100), row('L', 140), head(200), row('R', 240)];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((x: { kind: string; text: string }) => [x.kind, x.text])).toEqual([
      [
        'data',
        "row:L « L » : sous section-header:all dans l'app, sous aucun en-tête sur la planche",
      ],
      ['data', "section-header:all « Tous » : -80 px sous row:L dans l'app, 20 sur la planche"],
      ['data', "row:R « R » : 60 px sous section-header:all dans l'app, 20 sur la planche"],
    ]);
  });

  it('takes swipe dots the app adds for objects the board does not show for data, what moves with them under it', () => {
    const sheet = piece('sheet:NGC6888', [0, 300, 412, 615], { text: 'NGC6888' });
    const chip = (rec: string, x: number, out = false) =>
      piece(`sheet:NGC6888 / chip:${rec}`, [x, 400, 80, 32], { record: rec, text: rec, out });
    const facts = (y: number) => [
      piece('sheet:NGC6888 / fact:name', [16, y, 120, 40], { text: 'Nom' }),
      piece('sheet:NGC6888 / fact:date', [228, y, 100, 40], { text: 'Date' }),
    ];
    // The app: two chips in sight, a third on the next page, so swipe dots under them. The board: two chips, no dots.
    const app = [
      sheet,
      chip('NGC6888', 16),
      chip('IC5070', 104),
      chip('LBN270', 420, true),
      // Dots drawn in the middle of a whole-width row: the fact on their right moves with them too.
      piece('sheet:NGC6888 / pager-dots:pager-dots', [180, 444, 24, 8], {
        box: { x: 0, y: 440, w: 404, h: 24 },
      }),
      ...facts(472),
    ];
    const board = [sheet, chip('NGC6888', 16), chip('IC5070', 104), ...facts(440)];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((x: { kind: string }) => x.kind)).toEqual(['data']);
    expect(lines[0].follows).toHaveLength(2);
    expect(lines[0].text).toBe(
      "sheet:NGC6888 / pager-dots:pager-dots : dans l'app, pas sur la planche (3 éléments dans l'app, 2 sur la planche)",
    );
  });

  it('measures no distance across a piece cut by its list on one side', () => {
    const L = { layer: 'sheet:X', inList: true };
    const sheet = (y: number) => piece('sheet:X', [0, y, 412, 915 - y], { layer: 'sheet:X' });
    const wcs = (y: number, cut: boolean) =>
      piece('sheet:X / button:gallery.loadFromWcs', [16, y, 380, 48], { ...L, text: 'WCS', cut });
    const edit = (y: number) =>
      piece('sheet:X / button:mobile.photo.edit', [16, y, 186, 48], { ...L, text: 'Modifier' });
    // The board draws the sheet scrolled further: the button above Modifier is cut by its edge, Modifier lies below the
    // sheet's box once the list is read whole. Its place is not measured from the sheet's edge.
    const app = [sheet(528), wcs(1037, false), edit(1101)];
    const board = [sheet(642), wcs(943, true), edit(1005)];
    const lines = compareScreens(app, board, { detail: true });
    expect(lines.map((x: { text: string }) => x.text)).toEqual([
      "sheet:X : 412×387 dans l'app, 412×273 sur la planche",
    ]);
  });

  it('places a centred dialog by its middle: its top follows its size', () => {
    const dialog = (y: number, h: number, text: string) =>
      piece('dialog:modal.wcsWarningsTitle', [16, y, 380, h], { text });
    const lines = compareScreens([dialog(183.5, 548, 'Long')], [dialog(247.5, 420, 'Court')], {
      detail: true,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0].info.what).toBe('text');
    expect(lines[0].follows.map((x: { info: { what: string } }) => x.info.what)).toEqual([
      'size',
      'place',
    ]);
  });

  it('takes a piece inside a record the other side does not show for data', () => {
    const row = piece('check-row:SN 2026aaiv', [0, 300, 412, 56], {
      record: 'SN 2026aaiv',
      text: 'SN 2026aaiv',
      out: true,
    });
    const tns = piece('check-row:SN 2026aaiv / button:supernova.viewOnTns', [300, 308, 96, 40], {
      text: 'Voir sur TNS',
    });
    const lines = compareScreens([], [row, tns], { detail: true });
    expect(lines.map((x: { kind: string }) => x.kind)).toEqual(['data']);
  });

  it('places a row of a list among its rows, and a footer by the bottom of the screen', () => {
    const screen = (rowY: number, inList: boolean) => [
      piece('topbar-button:back', [8, 24, 48, 48]),
      piece('section-header:poi', [16, rowY - 60, 380, 20], { text: 'POI', inList }),
      piece('row:add', [0, rowY, 412, 56], { text: 'Ajouter', inList }),
    ];
    // The list starts lower in the app: its heading's gap says so; its row, near the bottom of the screen on the
    // board only, is placed under its heading, where nothing differs.
    expect(compareScreens(screen(1400, true), screen(800, true))).toEqual([
      "section-header:poi « POI » : 1268 px sous topbar-button:back dans l'app, 668 sur la planche",
    ]);
    // Fixed at the bottom: placed by the bottom.
    expect(compareScreens(screen(840, false), screen(800, false))).toEqual([
      "section-header:poi « POI » : 708 px sous topbar-button:back dans l'app, 668 sur la planche",
      "row:add « Ajouter » : à 19 px du bas dans l'app, 59 sur la planche",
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

  it('takes an unnamed board piece for the one app piece of its kind the board lacks: one missing mark', () => {
    const app = [
      ...screen(),
      piece('search:search.placeholder', [16, 40, 300, 48], { text: 'M13' }),
    ];
    const board = [...screen(), piece('search:?', [16, 40, 248, 48], { text: 'M13' })];
    expect(compareScreens(app, board)).toEqual([
      "search:search.placeholder « M13 » : marquée dans l'app, sans nom sur la planche (search:?)",
      "search:search.placeholder « M13 » : 300×48 dans l'app, 248×48 sur la planche",
      "↳ topbar-button:targets.formTitle : 44 px à droite de search:search.placeholder dans l'app, 96 sur la planche",
    ]);
    // Two unnamed rows could be either app row: they stay as they are.
    const rows = screen().map((p) =>
      p.path.startsWith('row:') ? { ...p, path: p.path.replace(/row:M3\d/, 'row:?') } : p,
    );
    expect(compareScreens(screen(), rows).filter((l) => l.includes('sans nom'))).toEqual([]);
  });

  it('prints tabs whose words are drawn a few pixels narrower as one cause, their centred gaps under it', () => {
    // Three tabs centred in thirds of the bar: each label 2 px narrower on the board, centres unchanged.
    const tabs = (narrower: number) => [
      piece('tab-bar:tab-bar', [0, 835, 412, 80], { inner: 'tab' }),
      ...['Ciel', 'Galerie', 'Cibles'].map((text, i) => {
        const w = 40 - narrower;
        return piece(`tab-bar:tab-bar / tab:${text}`, [68.5 + 137 * i - w / 2, 860, w, 45], {
          text,
        });
      }),
    ];
    expect(compareScreens(tabs(0), tabs(2))).toEqual([
      "tab-bar:tab-bar / tab:Ciel « Ciel » : 40×45 dans l'app, 38×45 sur la planche",
      "↳ tab-bar:tab-bar / tab:Galerie « Galerie » : 40×45 dans l'app, 38×45 sur la planche",
      "↳ tab-bar:tab-bar / tab:Cibles « Cibles » : 40×45 dans l'app, 38×45 sur la planche",
      "↳ tab-bar:tab-bar / tab:Galerie « Galerie » : 97 px à droite de tab-bar:tab-bar / tab:Ciel dans l'app, 99 sur la planche",
      "↳ tab-bar:tab-bar / tab:Cibles « Cibles » : 97 px à droite de tab-bar:tab-bar / tab:Galerie dans l'app, 99 sur la planche",
    ]);
  });

  it('sends the map to review only when the board draws on it', () => {
    const map = (pictures: boolean) => [piece('map:map', [0, 24, 412, 811], { pictures })];
    expect(compareScreens(map(true), map(false))).toEqual([]);
    expect(compareScreens(map(true), map(true))).toEqual([
      'map:map : dessin, à comparer côte à côte',
    ]);
  });

  it('compares the figures set over the map, not what is drawn on it', () => {
    const map = (leaves: string[]) => [
      piece('map:map', [0, 24, 412, 811], { pictures: false, text: leaves.join(' '), leaves }),
    ];
    expect(compareScreens(map(['2026', '11']), map(['Carte du ciel', '2026', '10']))).toEqual([
      "map:map : « 2026 11 » dans l'app, « 2026 10 » sur la planche",
    ]);
    expect(compareScreens(map(['2026', '11']), map(['Carte du ciel', '2026', '11']))).toEqual([]);
    expect(compareScreens(map([]), map(['Équipement 1']))).toEqual([]);
  });

  it('says a piece went to another line rather than giving a distance along a line it left', () => {
    const chips = (wrapped: boolean) => [
      piece('sheet:s', [0, 500, 412, 300]),
      piece('sheet:s / chip:A', [16, 600, 100, 32], { text: 'A' }),
      piece('sheet:s / chip:B', wrapped ? [16, 640, 100, 32] : [124, 600, 100, 32], { text: 'B' }),
    ];
    expect(compareScreens(chips(true), chips(false))).toContain(
      "sheet:s / chip:B « B » : sur une autre ligne que sheet:s / chip:A dans l'app, à 8 px à sa droite sur la planche",
    );
  });

  it('takes two pieces whose edges overlap by a pixel for two lines, not for neighbours', () => {
    const side = (y: number) => [
      piece('button:left', [16, 600, 100, 32], { text: 'A' }),
      piece('button:right', [300, y, 100, 32], { text: 'B' }),
    ];
    expect(compareScreens(side(632), side(631))).toEqual([]);
  });

  it('gives the values of a colour whose design name is the same on both sides', () => {
    const side = (colour: string) => [
      piece('screen', [0, 0, 412, 915], {
        kind: 'screen',
        palette: { [colour]: '--accent-border' },
      }),
      piece('row:M31', [0, 100, 412, 72], {
        text: 'Andromède',
        leaves: ['Andromède'],
        styles: [{ color: colour, font: 'Outfit 500 16px', opacity: 1 }],
      }),
    ];
    expect(compareScreens(side('rgba(100,150,220,0.5)'), side('rgba(192,120,48,0.5)'))).toEqual([
      "row:M31 « Andromède » : couleur de « Andromède » --accent-border rgba(100,150,220,0.5) dans l'app, --accent-border rgba(192,120,48,0.5) sur la planche",
    ]);
  });

  it('compares how each piece is drawn: colours by their design name, fonts, fills, rounding, icons', () => {
    const blue = 'rgba(100,150,220,0.9)';
    const grey = 'rgba(138,159,176,1)';
    const arrow = shapeOfSvg(fs.readFileSync('apps/mobile/src/icons/arrow-left.svg', 'utf8'));
    const look = (color: string, font: string, fill: string[], radius: number, icon: string) => [
      piece('screen', [0, 0, 412, 915], {
        kind: 'screen',
        palette: { [blue]: '--accent-color', [grey]: '--text-secondary' },
      }),
      piece('row:M31', [0, 100, 412, 72], {
        text: 'Andromède',
        leaves: ['Andromède'],
        styles: [{ color, font, opacity: 1 }],
        paint: {
          fills: fill,
          borders: [],
          radius,
          shadow: false,
          opacity: 1,
          icons: [{ shape: icon, color, w: 20, h: 20 }],
        },
      }),
    ];
    expect(
      compareScreens(
        look(blue, 'Outfit 500 16px', [grey], 8, arrow),
        look(grey, 'Outfit 400 16px', [], 0, 'viewBox=0 0 24 24;path d=M1 1'),
      ),
    ).toEqual([
      "row:M31 « Andromède » : couleur de « Andromède » --accent-color dans l'app, --text-secondary sur la planche",
      "row:M31 « Andromède » : police de « Andromède » Outfit 500 16px dans l'app, Outfit 400 16px sur la planche",
      "row:M31 « Andromède » : fond --text-secondary dans l'app, aucun sur la planche",
      "row:M31 « Andromède » : arrondi 8px dans l'app, 0px sur la planche",
      "row:M31 « Andromède » : icône arrow-left dans l'app, inconnue #76c02q sur la planche",
    ]);
  });

  it('leaves the picture of a photo card alone, but not a card drawn without its chips', () => {
    const grey = 'rgba(1,1,1,1)';
    const tile = (leaves: string[], looks: string[], paint = {}) => [
      piece('photo-tile:1', [0, 100, 182, 275], {
        record: '1',
        text: leaves.join(' '),
        leaves,
        looks,
        paint: {
          fills: [],
          borders: [],
          radius: 0,
          shadow: false,
          opacity: 1,
          icons: [],
          ...paint,
        },
      }),
    ];
    const standIn = { shape: 'x', standIn: true, color: grey, w: 32, h: 32 };
    const comet = { shape: 'y', color: grey, w: 12, h: 12 };
    const name = ['mob-photo-card-name'];
    expect(
      compareScreens(
        tile(['a'], name, { picture: true, icons: [comet] }),
        tile(['a'], name, { icons: [standIn, comet] }),
      ),
    ).toEqual([]);
    // Another icon missing is still told, the stand-in left out of the line.
    const [line] = compareScreens(
      tile(['a'], name, { picture: true, icons: [comet] }),
      tile(['a'], name, { icons: [standIn] }),
    );
    expect(line).toContain('aucune sur la planche');
    const chips = tile(['a', 'M31', 'M32'], [...name, 'mob-tag--dso', 'mob-tag--dso']);
    const kinds = (b: string[], looks: string[]) =>
      compareScreens(chips, tile(b, looks), { detail: true }).map((d) => d.kind);
    expect(kinds(['a'], name)).toEqual(['gap']);
    expect(kinds(['a', 'M31'], [...name, 'mob-tag--dso'])).toEqual(['data']);
  });

  it('takes a colour drawn within 2 of each channel for the same colour', () => {
    const one = (color: string) => [
      piece('row:M31', [0, 100, 412, 72], {
        text: 'A',
        leaves: ['A'],
        styles: [{ color, font: 'Outfit 400 16px', opacity: 1 }],
      }),
    ];
    expect(compareScreens(one('rgba(100,150,220,1)'), one('rgba(101,149,221,1)'))).toEqual([]);
  });

  it('prints the same change of colour on several pieces as one cause', () => {
    const rows = (color: string) =>
      ['M31', 'M33'].map((id, i) =>
        piece(`row:${id}`, [0, 100 + 72 * i, 412, 72], {
          text: id,
          leaves: [id],
          styles: [{ color, font: 'Outfit 400 16px', opacity: 1 }],
        }),
      );
    expect(compareScreens(rows('rgba(1,1,1,1)'), rows('rgba(90,90,90,1)'))).toEqual([
      "row:M31 « M31 » : couleur de « M31 » rgba(1,1,1,1) dans l'app, rgba(90,90,90,1) sur la planche",
      "↳ row:M33 « M33 » : couleur de « M33 » rgba(1,1,1,1) dans l'app, rgba(90,90,90,1) sur la planche",
    ]);
  });

  it('says a change of look once per piece, compares a slider by its colour, and leaves the fills of a holder whose marked pieces differ', () => {
    const paint = (more = {}) => ({
      fills: [],
      borders: [],
      radius: 0,
      shadow: false,
      opacity: 1,
      icons: [],
      controls: [],
      ...more,
    });
    const red = 'rgba(204,119,119,1)';
    const pink = 'rgba(204,136,136,1)';
    const field = (star: string, fills: string[], inner: string, slider: string) => [
      piece('sheet:s / field:name', [0, 100, 412, 72], {
        text: 'Nom * Cible *',
        leaves: ['Nom', '*', 'Cible', '*'],
        styles: ['rgba(1,1,1,1)', star, 'rgba(1,1,1,1)', star].map((color) => ({
          color,
          font: 'Outfit 400 16px',
          opacity: 1,
        })),
        inner,
        paint: paint({ fills }),
      }),
      piece('sheet:s / slider-row:o', [0, 200, 412, 72], {
        paint: paint({ controls: [{ kind: 'du curseur', color: slider }] }),
      }),
    ];
    expect(compareScreens(field(red, [red], '', red), field(pink, [], 'badge', pink))).toEqual([
      "sheet:s / field:name « Nom * Cible * » : couleur de « * » rgba(204,119,119,1) dans l'app, rgba(204,136,136,1) sur la planche",
      "↳ sheet:s / slider-row:o : couleur du curseur rgba(204,119,119,1) dans l'app, rgba(204,136,136,1) sur la planche",
    ]);
  });

  it('compares the size of a tick box, within a pixel, and never of a slider', () => {
    const blue = 'rgba(80,120,200,1)';
    const row = (box: number[] | null, slider: number[] | null) => [
      piece('check-row:M', [0, 100, 412, 56], {
        paint: {
          fills: [],
          borders: [],
          radius: 0,
          shadow: false,
          opacity: 1,
          icons: [],
          controls: [
            { kind: 'de la case', color: blue, size: box },
            { kind: 'du curseur', color: blue, size: slider },
          ],
        },
      }),
    ];
    expect(compareScreens(row([22, 22], null), row([23, 21], null))).toEqual([]);
    expect(compareScreens(row([22, 22], null), row([13, 13], null))).toEqual([
      "check-row:M : taille de la case 22 × 22 px dans l'app, 13 × 13 px sur la planche",
    ]);
  });

  it('prints the icons of a piece drawn otherwise as one line, their colours and sizes left out', () => {
    const icons = (shapes: string[], w: number) => [
      piece('sheet:night', [0, 400, 412, 400], {
        paint: {
          fills: [],
          borders: [],
          radius: 0,
          shadow: false,
          opacity: 1,
          controls: [],
          icons: shapes.map((shape) => ({ shape, color: `rgba(${w},0,0,1)`, w, h: w })),
        },
      }),
    ];
    const lines = compareScreens(icons(['a', 'b', 'c'], 24), icons(['x', 'y', 'z'], 14));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^sheet:night : icônes inconnue #\w+, inconnue #\w+, inconnue #\w+ dans l'app, /,
    );
  });

  it('takes the same icon on another row of a list of records for another item chosen: data', () => {
    const row = (rec: string, y: number, shapes: string[]) =>
      piece(`sheet:pick / row:${rec}`, [0, y, 412, 56], {
        layer: 'sheet:pick',
        record: rec,
        text: rec,
        paint: {
          fills: [],
          borders: [],
          radius: 0,
          shadow: false,
          opacity: 1,
          controls: [],
          icons: shapes.map((shape) => ({ shape, color: 'rgba(1,1,1,1)', w: 20, h: 20 })),
        },
      });
    const sheet = piece('sheet:pick', [0, 400, 412, 515], { layer: 'sheet:pick' });
    const lines = compareScreens(
      [sheet, row('Ha', 450, ['tick']), row('Antlia', 506, [])],
      [sheet, row('Ha', 450, []), row('Antlia', 506, ['tick'])],
      { detail: true },
    );
    expect(lines.map((x: { kind: string }) => x.kind)).toEqual(['data', 'data']);
    // One row only: a look difference.
    const one = compareScreens(
      [sheet, row('Ha', 450, ['tick']), row('Antlia', 506, [])],
      [sheet, row('Ha', 450, []), row('Antlia', 506, [])],
      { detail: true },
    );
    expect(one.map((x: { kind: string }) => x.kind)).toEqual(['gap']);
  });

  it('compares only the sheet when the board draws it over another page than the app', () => {
    const sheet = (title: string) => [
      piece('sheet:window', [0, 500, 412, 415], { layer: 'sheet:window', text: title }),
      piece('sheet:window / field:start', [16, 560, 380, 48], {
        layer: 'sheet:window',
        text: '22:33',
      }),
    ];
    const app = [
      piece('topbar-title:pe-8', [60, 30, 200, 40], { record: 'pe-8', text: "Nébuleuse d'Orion" }),
      piece('facts:facts', [0, 100, 412, 140]),
      piece('facts:facts / fact:maxAlt', [16, 110, 180, 40], { text: 'Alt. max 36°' }),
      piece('chart:chart', [0, 250, 412, 200]),
      ...sheet('Fenêtre'),
    ];
    const board = [
      piece('topbar-title:plan-1', [60, 30, 200, 40], { record: 'plan-1', text: 'Nuit du 3' }),
      piece('topbar-button:actions', [360, 30, 40, 40]),
      piece('section-header:summary', [16, 100, 380, 20], { text: 'Résumé' }),
      piece('facts:facts', [0, 130, 412, 40]),
      piece('facts:facts / fact:nightStart', [16, 130, 180, 40], { text: 'Début de nuit 20:48' }),
      ...sheet('Fenêtre'),
    ];
    for (const p of [...app, ...board]) if (!('record' in p)) Object.assign(p, { record: null });
    for (const p of [...app, ...board]) if (!('value' in p)) Object.assign(p, { value: null });
    expect(compareScreens(app, board)).toEqual([
      "page sous la feuille : « Nébuleuse d'Orion » dans l'app, « Nuit du 3 » sur la planche (une autre page, seule la feuille est comparée)",
    ]);
    // The same page under it: compared piece by piece.
    expect(compareScreens(app, [...app.filter((p) => p.kind !== 'chart')])).toEqual([
      "chart:chart : dans l'app, pas sur la planche",
    ]);
  });

  it('names the unnamed buttons of a board stepper after the app buttons, in their order', () => {
    const row = (buttons: [string, number][]) => [
      piece('stepper-row:minutes', [0, 100, 412, 56], { text: 'Minutes 10' }),
      ...buttons.map(([key, x]) => piece(`stepper-row:minutes / button:${key}`, [x, 104, 48, 48])),
    ];
    const app = row([
      ['fewer', 300],
      ['more', 360],
    ]);
    const board = row([
      ['?', 360],
      ['?', 300],
    ]);
    expect(compareScreens(app, board)).toEqual([
      "stepper-row:minutes / button:fewer : marquée dans l'app, sans nom sur la planche (stepper-row:minutes / button:?)",
      "stepper-row:minutes / button:more : marquée dans l'app, sans nom sur la planche (stepper-row:minutes / button:?)",
    ]);
  });

  it("takes another record's words and colour on an unnamed board piece named by its place for data, not a missing mark", () => {
    const badges = (list: [string, string, string | null][]) => [
      piece('fact:exposures', [0, 100, 412, 60], { text: 'Intégration' }),
      ...list.map(([id, text, record], i) =>
        piece(`fact:exposures / badge:${id}`, [16 + 120 * i, 130, 100, 20], {
          text,
          record,
          paint: {
            fills: [],
            swatches: [],
            borders: [i ? '1px rgba(30,100,200,1)' : '1px rgba(200,60,60,1)'],
            radius: 4,
            shadow: false,
            icons: [],
          },
        }),
      ),
    ];
    const app = badges([
      ['Ha', 'Ha', 'Ha'],
      ['OIII', 'OIII', 'OIII'],
    ]);
    const board = badges([
      ['?', 'Antlia Ha Pro', null],
      ['?', 'Antlia OIII Pro', null],
    ]).map((p, i) =>
      i === 2 ? { ...p, paint: { ...p.paint, borders: ['1px rgba(120,120,120,1)'] } } : p,
    );
    const lines = compareScreens(app, board, { detail: true }).map((d) => `${d.kind} ${d.text}`);
    expect(lines.filter((l) => l.startsWith('mark '))).toEqual([]);
    expect(lines.filter((l) => l.startsWith('data '))).toEqual([
      "data fact:exposures / badge:Ha « Ha » : texte « Ha » dans l'app, « Antlia Ha Pro » sur la planche",
      "data fact:exposures / badge:OIII « OIII » : texte « OIII » dans l'app, « Antlia OIII Pro » sur la planche",
      "data fact:exposures / badge:OIII « OIII » : bordure 1px rgba(30,100,200,1) dans l'app, 1px rgba(120,120,120,1) sur la planche",
    ]);
    expect(lines.filter((l) => l.startsWith('gap '))).toEqual([]);
  });

  it('names the unnamed rows of a board list after the app rows with the same words: one missing mark', () => {
    const sheet = piece('sheet:filter', [0, 400, 412, 515], { layer: 'sheet:filter' });
    const rows = (names: string[], named: boolean) =>
      names.map((n, i) =>
        piece(`sheet:filter / row:${named ? n : '?'}`, [0, 450 + 57 * i, 404, 57], {
          layer: 'sheet:filter',
          text: n,
          record: named ? n : null,
        }),
      );
    const app = [sheet, ...rows(['L', 'R', 'G', 'SII'], true)];
    const board = [sheet, ...rows(['L', 'R', 'G'], false)];
    expect(compareScreens(app, board)).toEqual([
      "sheet:filter / row (3 pièces) : marquées dans l'app, sans nom sur la planche (sheet:filter / row:?)",
      "sheet:filter / row:SII « SII » : dans l'app, pas sur la planche",
    ]);
  });

  it('puts the size of a row under the badge it holds on one side only', () => {
    const rows = (badge: boolean) => [
      piece('row:p1', [0, 100, 412, badge ? 87 : 61], { text: 'Nuit passée' }),
      ...(badge
        ? [piece('row:p1 / badge:passed', [16, 150, 100, 24], { text: 'Date passée' })]
        : []),
    ];
    expect(compareScreens(rows(false), rows(true))).toEqual([
      "row:p1 / badge:passed « Date passée » : sur la planche, pas dans l'app",
      "↳ row:p1 « Nuit passée » : 412×61 dans l'app, 412×87 sur la planche",
    ]);
  });

  it('puts a few pixels of width under the letter spacing that makes them', () => {
    const tab = (font: string, w: number) => [
      piece('tab-bar:tab-bar', [0, 835, 412, 80], { inner: 'tab' }),
      piece('tab-bar:tab-bar / tab:sky', [20, 860, w, 45], {
        text: 'Galerie',
        leaves: ['Galerie'],
        styles: [{ color: 'rgba(1,1,1,1)', font, opacity: 1 }],
      }),
    ];
    expect(
      compareScreens(tab('Outfit 400 12px espacement 0.4px', 42), tab('Outfit 400 12px', 39.5)),
    ).toEqual([
      "tab-bar:tab-bar / tab:sky « Galerie » : police de « Galerie » Outfit 400 12px espacement 0.4px dans l'app, Outfit 400 12px sur la planche",
      "↳ tab-bar:tab-bar / tab:sky « Galerie » : 42×45 dans l'app, 39.5×45 sur la planche",
    ]);
  });

  it("tells a record's colour (a swatch) and a chosen number from the design's look: other data", () => {
    const paint = (swatches: string[]) => ({
      fills: ['rgba(9,9,9,1)'],
      swatches,
      borders: [],
      radius: 0,
      shadow: false,
      opacity: 1,
      icons: [],
      controls: [],
    });
    const plain = { color: 'rgba(1,1,1,1)', font: 'Outfit 400 14px', opacity: 1 };
    const bright = { color: 'rgba(255,255,255,1)', font: 'Outfit 400 14px', opacity: 1 };
    const sheet = (swatch: string, day: string) => [
      piece('sheet:night', [0, 400, 412, 400], {
        text: '1 2 3',
        leaves: ['1', '2', '3'],
        styles: ['1', '2', '3'].map((d) => (d === day ? bright : plain)),
        paint: paint([swatch]),
      }),
    ];
    expect(
      compareScreens(sheet('rgba(40,80,200,1)', '3'), sheet('rgba(200,200,200,1)', '2'), {
        detail: true,
      }).map((x: { kind: string; text: string }) => [x.kind, x.text]),
    ).toEqual([
      [
        'data',
        'sheet:night « 1 2 3 » : mis en avant autrement : « 2 », « 3 » (un autre nombre choisi sur la planche)',
      ],
      [
        'data',
        "sheet:night « 1 2 3 » : pastille rgba(40,80,200,1) dans l'app, rgba(200,200,200,1) sur la planche",
      ],
    ]);
  });

  it('pairs a sheet titled by a name in the app with the one the board names by its title, and compares its rows', () => {
    const sheet = (key: string, title: string, remove: string) => [
      piece(`sheet:${key}`, [0, 500, 412, 415], {
        layer: `sheet:${key}`,
        text: `${title} Renommer ${remove}`,
      }),
      piece(`sheet:${key} / row:rename`, [0, 560, 412, 56], {
        layer: `sheet:${key}`,
        text: 'Renommer',
      }),
      piece(`sheet:${key} / row:delete`, [0, 616, 412, 56], {
        layer: `sheet:${key}`,
        text: remove,
      }),
    ];
    expect(
      compareScreens(
        sheet('?', 'Nuit d’hiver', 'Supprimer'),
        sheet('plan.defaultName', 'Nuit du 3', 'Effacer'),
        {
          detail: true,
        },
      ).map((x: { kind: string; text: string }) => [x.kind, x.text]),
    ).toEqual([
      [
        'data',
        'sheet:? « Nuit d’hiver Renommer Supprimer » : « Nuit du 3 Renommer Effacer » sur la planche (nommée sheet:plan.defaultName), un autre titre',
      ],
      [
        'gap',
        "sheet:? / row:delete « Supprimer » : texte « Supprimer » dans l'app, « Effacer » sur la planche",
      ],
    ]);
  });

  it('tells a chosen day drawn in another colour and weight as data, and keeps a weight no number of the other side has', () => {
    const day = (color: string, weight: number) => ({
      color,
      font: `Outfit ${weight} 14px`,
      opacity: 1,
    });
    const plain = day('rgba(1,1,1,1)', 400);
    const calendar = (styles: object[]) => [
      piece('sheet:night', [0, 400, 412, 400], {
        text: '1 2 3',
        leaves: ['1', '2', '3'],
        styles,
      }),
    ];
    const lines = compareScreens(
      calendar([plain, plain, day('rgba(255,255,255,1)', 500)]),
      calendar([day('rgba(1,1,1,1)', 600), day('rgba(255,255,255,1)', 500), plain]),
      { detail: true },
    ).map((x: { kind: string; text: string }) => [x.kind, x.text]);
    expect(lines).toEqual([
      [
        'gap',
        "sheet:night « 1 2 3 » : police de « 1 » Outfit 400 14px dans l'app, Outfit 600 14px sur la planche",
      ],
      [
        'data',
        'sheet:night « 1 2 3 » : mis en avant autrement : « 2 », « 3 » (un autre nombre choisi sur la planche)',
      ],
    ]);
  });

  it('tells a badge on another record row on each side as data, the rows growing with it under it', () => {
    const rows = (passed: string) =>
      ['p1', 'p2'].flatMap((id, i) => [
        piece(`row:${id}`, [0, 100 + 100 * i, 412, id === passed ? 87 : 61], {
          record: id,
          text: id,
        }),
        ...(id === passed
          ? [
              piece(`row:${id} / badge:passed`, [16, 150 + 100 * i, 100, 24], {
                text: 'Date passée',
              }),
            ]
          : []),
      ]);
    expect(
      compareScreens(rows('p1'), rows('p2'), { detail: true }).map(
        (x: { kind: string; text: string }) => x.kind,
      ),
    ).toEqual(['data']);
    expect(compareScreens(rows('p1'), rows('p2'))[0]).toBe(
      "badge:passed « Date passée » : dans row:p1 dans l'app, dans row:p2 sur la planche",
    );
  });

  it('leaves the look of a word written more times on one side than the other', () => {
    const style = (font: string) => ({ color: 'rgba(1,1,1,1)', font, opacity: 1 });
    const app = [
      piece('sheet:w', [0, 400, 412, 400], {
        text: 'Pose s',
        leaves: ['Pose', 's'],
        styles: [style('Outfit 400 16px'), style('Outfit 400 16px')],
      }),
    ];
    const board = [
      piece('sheet:w', [0, 400, 412, 400], {
        text: 'Pose s s',
        leaves: ['Pose', 's', 's'],
        styles: [style('Outfit 400 16px'), style('DM Mono 400 14px'), style('Outfit 400 16px')],
      }),
    ];
    expect(compareScreens(app, board).filter((l) => l.includes('police'))).toEqual([]);
  });

  it('compares the look of a word written more times on one side when its copies all look alike', () => {
    const style = (font: string) => ({ color: 'rgba(1,1,1,1)', font, opacity: 1 });
    const app = [
      piece('sheet:w', [0, 400, 412, 400], {
        text: 'Pose s',
        leaves: ['Pose', 's'],
        styles: [style('Outfit 400 16px'), style('Outfit 400 16px')],
      }),
    ];
    const board = [
      piece('sheet:w', [0, 400, 412, 400], {
        text: 'Pose s s',
        leaves: ['Pose', 's', 's'],
        styles: [style('Outfit 400 16px'), style('DM Mono 400 14px'), style('DM Mono 400 14px')],
      }),
    ];
    expect(compareScreens(app, board).filter((l) => l.includes('police'))).toEqual([
      "sheet:w « Pose s » : police de « s » Outfit 400 16px dans l'app, DM Mono 400 14px sur la planche",
    ]);
  });

  it('prints a piece marked otherwise on each side as one missing mark', () => {
    const row = (badge: string) => [
      piece('row:p7', [0, 100, 412, 61], { text: 'Nuit d’hiver' }),
      piece(`row:p7 / ${badge}`, [300, 110, 90, 24], { text: 'En direct' }),
    ];
    expect(compareScreens(row('badge:live=success'), row('badge:success'))).toEqual([
      "row:p7 / badge:live=success « En direct » : marquée badge:live=success dans l'app, badge:success sur la planche",
    ]);
  });

  it('tells a half-ticked box from an empty one', () => {
    const app = screen();
    app[1] = { ...app[1], on: 'mixed' };
    expect(compareScreens(app, screen())).toEqual([
      "row:M31 « Galaxie d'Andromède » : à moitié actif dans l'app, inactif sur la planche",
    ]);
  });
});

describe('sameColour', () => {
  const palette = {
    'rgba(10,14,20,1)': '--bg-app',
    'rgba(12,15,22,1)': '--bg-modal',
    'rgba(255,255,255,0.07)': '--border-panel',
    'rgba(255,255,255,0.09)': '--border-input',
    'rgba(245,176,176,1)': '--a',
    'rgba(244,176,176,1)': '--b',
  };

  it('tells two design colours apart down to what the eye cannot see', () => {
    expect(sameColour('rgba(10,14,20,1)', 'rgba(12,15,22,1)', palette)).toBe(false);
    expect(sameColour('rgba(255,255,255,0.07)', 'rgba(255,255,255,0.09)', palette)).toBe(false);
    expect(sameColour('rgba(245,176,176,1)', 'rgba(244,176,176,1)', palette)).toBe(true);
  });

  it('keeps a margin for a colour the browser mixes', () => {
    expect(sameColour('rgba(10,14,20,1)', 'rgba(12,15,21,1)', palette)).toBe(true);
    expect(sameColour('rgba(10,14,20,1)', 'rgba(13,15,21,1)', palette)).toBe(false);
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

describe('a screen with a running clock', () => {
  it("keeps the board's backup file, and shows the app's count", () => {
    const board =
      'Sauvegarde créée : 12 photo(s) dans Documents/My/sky-export-2026-12-02-21-30-00.zip';
    const app = 'Sauvegarde créée : 10 photo(s) dans sky-export-2026-11-28-20-32-28.zip';
    expect(withBoardCodes(app, board)).toBe(board.replace('12 photo', '10 photo'));
    expect(withBoardCodes('Échec', board)).toBe('Échec');
    expect(sameButTime('Import des photos… 0 %', 'Import des photos… 45 %', false)).toBe(true);
    expect(sameButTime('Recadrage 0 %', 'Recadrage 45 %', false)).toBe(false);
  });

  it('leaves out the width of figures that move, and the part done of a bar not started', () => {
    const line = (text: string, w: number, h = 16) => ({
      path: 'helper:a',
      text,
      w,
      h,
      x: 500 - w,
    });
    const [read] = withBoardTimes([line('Import… 0 %', 80)], [line('Import… 42 %', 88, 20)], false);
    expect(read).toMatchObject({ text: 'Import… 42 %', w: 88, x: 412, h: 16 });
    const [other] = withBoardTimes([line('Import', 80)], [line('Import', 88)], false);
    expect(other.w).toBe(80);
    const windows = 'dans C:\\Users\\astro\\sky-export-2026-12-02-21-30-00.zip';
    expect(sameButTime('dans sky-export-2026-11-28-20-30-21.zip', windows, false)).toBe(true);
    const bar = (...fills: string[]) => ({ path: 'p', kind: 'progress', paint: { fills } });
    const fills = (app: object, board: object) => withBoardTimes([app], [board])[0].paint.fills;
    expect(fills(bar('grey'), bar('grey', 'green'))).toEqual(['grey', 'green']);
    expect(fills(bar('grey', 'red'), bar('grey', 'green'))).toEqual(['grey', 'red']);
    expect(fills(bar('blue'), bar('grey', 'green'))).toEqual(['blue']);
  });

  it("takes the board's times, and nothing else", () => {
    const at = (path: string, ...leaves: string[]) => ({ path, leaves, text: leaves.join(' ') });
    const [time, height, line] = withBoardTimes(
      [
        at('fact:goto.utc', 'Heure UTC', '20:43:41'),
        at('fact:goto.elevation', 'Altitude', '142 m', '466 ft'),
        at(
          'screen',
          '21:43:41',
          '.0',
          'Serveur de temps en ligne · le téléphone retarde de 826.6 s (± 18 ms)',
          'UTC+01:00',
        ),
      ],
      [
        at('fact:goto.utc', 'Heure UTC', '20:34:07'),
        at('fact:goto.elevation', 'Altitude', '142 m', '465 ft'),
        at('screen', '21:34:07', '.4', 'GPS · le téléphone avance de 0.8 s (± 1 ms)', 'UTC+02:00'),
      ],
    );
    // A text below the app's screen, drawn on the board: the times after it are still paired.
    const [dial] = withBoardTimes(
      [{ path: 'screen', text: '', leaves: ['3', '9', '12:47'], below: ['6'] }],
      [{ path: 'screen', text: '', leaves: ['3', '6', '9', '12:42'] }],
    );
    expect(dial.leaves).toEqual(['3', '9', '12:42']);
    // The machine's free space and the size of the test data's pictures.
    expect(
      sameButTime(
        '10 photo(s), 15.0 KB Espace libre : 19.65 GB',
        '10 photo(s), 351.0 MB Espace libre : 18.6 GB',
        false,
      ),
    ).toBe(true);
    // How far the desktop's computer is off, as the phone is.
    const off = (by: string) => `Serveur de temps en ligne · l'ordinateur retarde de ${by}`;
    expect(sameButTime(off('811.2 s (± 22 ms)'), off('3.4 s (± 8 ms)'))).toBe(true);
    const toast = (code: string, at: string) => [
      { path: 'toast', text: `Échec à ${at} Réf. HORIZON_COMPUTE_FAILED · ${code}` },
    ];
    expect(withBoardTimes(toast('CB53', '21:00'), toast('7K3Q', '21:00'), false)[0].text).toContain(
      '7K3Q',
    );
    expect(withBoardTimes(toast('CB53', '21:00'), toast('7K3Q', '22:00'), false)[0].text).toContain(
      'CB53',
    );
    expect(time.text).toBe('Heure UTC 20:34:07');
    expect(height.text).toBe('Altitude 142 m 466 ft');
    expect(line.leaves).toEqual([
      '21:34:07',
      '.4',
      'GPS · le téléphone avance de 0.8 s (± 1 ms)',
      'UTC+01:00',
    ]);
  });
});

describe('the fonts the boards are drawn with', () => {
  it.each(['src/styles/fonts.css', 'apps/mobile/src/theme/fonts.css'])(
    'has every font of %s',
    (file) => {
      const given = FONTS.flatMap(([family, faces]: [string, string[]]) =>
        faces.map((face) => `${family}/${face}`),
      );
      const bundled = [...fs.readFileSync(file, 'utf8').matchAll(/@fontsource\/([^']+)\.css/g)].map(
        (m) => m[1],
      );
      expect(bundled.length).toBeGreaterThan(0);
      expect(given).toEqual(expect.arrayContaining(bundled));
    },
  );
});
