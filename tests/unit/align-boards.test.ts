import { describe, expect, it } from 'vitest';
import { alignBoard, inBoardWriting } from '../../scripts/align-boards.mjs';

const board = (body: string) =>
  `<!doctype html><html lang="fr"><head><title>B</title><style>.a>b{}</style></head><body><div id="root">${body}</div></body></html>`;

const row = (id: string, title: string, sub: string, mag: string) =>
  `<button class="mob-row" data-piece="row" data-record="${id}"><span class="mob-row-title">${title}</span>` +
  `<span class="sub">${sub}</span><div class="mob-facts" data-piece="facts">` +
  `<div class="mob-fact" data-piece="fact" data-key="mag"><span class="l">Mag</span><span class="v">${mag}</span></div>` +
  `<div class="mob-fact" data-piece="fact" data-key="size"><span class="l">Taille</span><span class="v">12'</span></div>` +
  `</div></button>`;

// A piece as readScreen gives it (tests/journeys/lib/pieces.mjs), with what alignBoard reads.
const piece = (path: string, leaves: string[], more = {}) => {
  const last = path.split(' / ').at(-1)!;
  const [kind, id] = last.split(':');
  return { path, kind, id, record: null, value: null, on: false, leaves, ...more };
};

describe('alignBoard', () => {
  it("gives the board the app's records, texts and counts, keeping its design", () => {
    const source = board(
      `<button class="mob-btn" data-piece="button" data-key="gear" aria-label="Équipement : Équipement 1"><span>Équipement 1</span></button>` +
        row('IC5146', 'Nébuleuse du Cocon', 'IC5146', '7.2') +
        row('M76', 'Petite Haltère', 'M76', '10.1') +
        row('M57', 'Lyre', 'M57', '8.8'),
    );
    const app = [
      piece('button:gear', ['Newton 200']),
      piece('row:M106', ['M106'], { record: 'M106' }),
      piece('row:M106 / facts:facts', []),
      piece('row:M106 / facts:facts / fact:mag', ['Mag', '8.4']),
      piece('row:M51', ['Galaxie du Tourbillon', 'M51'], { record: 'M51' }),
      piece('row:M51 / facts:facts', []),
      piece('row:M51 / facts:facts / fact:mag', ['Mag', '8.4']),
      piece('row:M51 / facts:facts / fact:size', ['Taille', "13.7'"]),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(problems).toEqual([]);
    expect(out).toContain('aria-label="Équipement : Newton 200"><span>Newton 200</span>');
    // The first row is M106 with no designation line and no size; the second M51; the third row goes.
    expect(out).toContain(
      '<button class="mob-row" data-piece="row" data-record="M106"><span class="mob-row-title">M106</span><div',
    );
    expect(out).toContain(
      'data-record="M51"><span class="mob-row-title">Galaxie du Tourbillon</span><span class="sub">M51</span>',
    );
    expect(out).not.toContain('M57');
    expect(out.match(/data-key="size"/g)).toHaveLength(1);
    expect(out).toContain('<span class="v">13.7\'</span>');
    // The head stays as written.
    expect(
      out.startsWith(
        '<!doctype html><html lang="fr"><head><title>B</title><style>.a>b{}</style></head>',
      ),
    ).toBe(true);
  });

  it('turns choices on and off with the attribute the board uses, and changes nothing when the data is the same', () => {
    const source = board(
      `<button class="mob-row" data-piece="choice-row" data-value="rating" aria-checked="true"><span>Intérêt</span></button>` +
        `<label class="mob-row" data-piece="choice-row" data-value="name"><span>Nom</span><input type="radio"></label>`,
    );
    const app = [
      piece('choice-row:rating', ['Intérêt'], { value: 'rating' }),
      piece('choice-row:name', ['Nom'], { value: 'name', on: true }),
    ];
    const { source: out, changes } = alignBoard(source, app);
    expect(changes).toEqual(['choice-row:rating : désactivé', 'choice-row:name : activé']);
    expect(out).toContain('aria-checked="false"');
    expect(out).toContain('<input type="radio" checked="">');
    const same = [piece('choice-row:rating', ['Intérêt'], { value: 'rating', on: true }), app[1]];
    const again = alignBoard(
      source.replace('<input type="radio">', '<input type="radio" checked>'),
      same,
    );
    expect(again.changes).toEqual([]);
  });

  it('leaves rows drawn another way than in the app as they are', () => {
    const source = board(
      `<button class="mob-row" data-piece="row" data-record="M57"><span>Lyre</span><span>Magnitude 8.8</span>` +
        `<span class="mob-badge" data-piece="badge" data-value="type">PN</span></button>`,
    );
    const app = [
      piece('row:M51', ['Tourbillon'], { record: 'M51' }),
      piece('row:M51 / badge:type', ['Galaxie'], { value: 'type' }),
      piece('row:M51 / facts:facts', []),
    ];
    const { source: out, changes, problems } = alignBoard(source, app);
    expect(out).toBe(source);
    expect(changes).toEqual([]);
    expect(problems).toEqual([
      "row : dessinés autrement que dans l'app (planche : badge ; app : badge,facts), laissés tels quels",
    ]);
  });

  it("keeps a page's title, pairs a lone unnamed sheet, and takes the texts outside every piece", () => {
    const source = board(
      `<h1 class="mob-topbar-title" data-piece="topbar-title">Andromède</h1><span>NGC7000</span>` +
        `<div class="mob-sheet" data-piece="sheet"><h2>Andromède</h2></div>`,
    );
    const titled = [
      piece('topbar-title:M51', ['Tourbillon'], { record: 'M51' }),
      piece('screen', ['M51']),
      piece('sheet:frame.move', ['Tourbillon']),
    ];
    const one = alignBoard(source, titled);
    expect(one.problems).toEqual([]);
    expect(one.source).toContain(
      '<h1 class="mob-topbar-title" data-piece="topbar-title" data-record="M51">Tourbillon</h1><span>M51</span>',
    );
    expect(one.source).toContain('data-piece="sheet" data-key="frame.move"><h2>Tourbillon</h2>');
    // No title in the app: the board keeps its own.
    const untitled = alignBoard(source, [piece('screen', ['NGC7000'])]);
    expect(untitled.source).toContain('>Andromède</h1>');
  });

  it('pairs a lone sheet named by another record, and gives a line as many as the app shows', () => {
    const line = (n: string) =>
      `<div class="mob-integration" data-piece="line"><span class="mob-badge" data-piece="badge" data-record="f${n}">F${n}</span></div>`;
    const source = board(
      `<div class="mob-sheet" data-piece="sheet" data-record="M31"><h2>Andromède</h2>` +
        `<div class="mob-fact" data-piece="fact" data-key="name"><span>Nom</span><span>M31.jpg</span></div></div>` +
        line('1') +
        line('2') +
        line('3'),
    );
    const app = [
      piece('sheet:NGC6888', ['Croissant'], { record: 'NGC6888' }),
      piece('sheet:NGC6888 / fact:name', ['Nom', 'Cygnus.jpg']),
      piece('line:mob-integration-1', []),
      piece('line:mob-integration-1 / badge:Ha', ['Ha'], { record: 'Ha' }),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain('data-record="NGC6888"><h2>Croissant</h2>');
    expect(out).toContain('<span>Cygnus.jpg</span>');
    expect(out.match(/data-piece="line"/g)).toHaveLength(1);
  });

  it('takes away an item of a list of records though its words are an interface text', () => {
    const chip = (label: string, record = '') =>
      `<span class="mob-chip" data-piece="chip"${record ? ` data-record="${record}"` : ''}>${label}</span>`;
    const source = board(
      `<div class="mob-chip-row">${chip('LRGB', 'LRGB')}${chip('Galaxies')}${chip('2025', '2025')}</div>`,
    );
    const { source: out } = alignBoard(source, [piece('chip:LRGB', ['LRGB'], { record: 'LRGB' })]);
    expect(out).toContain('>LRGB</span>');
    expect(out).not.toContain('Galaxies');
    expect(out).not.toContain('2025');
  });

  it('keeps the rows of a list the app shows no row of: drawn another way, never emptied', () => {
    const source = board(
      `<div class="list"><div class="entry"><button class="drag"></button><div class="mob-row" data-piece="row" data-record="a"><span>A</span></div></div>` +
        `<div class="entry"><button class="drag"></button><div class="mob-row" data-piece="row" data-record="b"><span>B</span></div></div></div>`,
    );
    const { source: out } = alignBoard(source, [piece('search:find', [''])]);
    expect(out).toBe(source);
  });

  it('takes a row away with its entry, and with the piece that follows each row alike', () => {
    const entries = board(
      `<div class="list"><div class="entry"><button class="drag"></button><div class="mob-row" data-piece="row" data-record="a"><span>A</span></div></div>` +
        `<div class="entry"><button class="drag"></button><div class="mob-row" data-piece="row" data-record="b"><span>B</span></div></div></div>`,
    );
    const one = alignBoard(entries, [piece('row:a', ['A'], { record: 'a' })]).source;
    expect(one.match(/class="entry"/g)).toHaveLength(1);
    expect(one.match(/class="drag"/g)).toHaveLength(1);
    const choice = (name: string) =>
      `<div class="form"><div class="mob-seg" aria-label="${name}"><button data-piece="segment" data-value="apply">Appliquer</button></div></div>`;
    const followed = board(
      `<div class="panel"><div class="mob-row" data-piece="row" data-record="a"><span>A</span></div>${choice('A')}` +
        `<div class="mob-row" data-piece="row" data-record="b"><span>B</span></div>${choice('B')}</div>`,
    );
    const two = alignBoard(followed, [
      piece('row:a', ['A'], { record: 'a' }),
      piece('segment:apply', ['Appliquer'], { value: 'apply' }),
    ]).source;
    expect(two).not.toContain('aria-label="B"');
    expect(two.match(/class="form"/g)).toHaveLength(1);
  });

  it('leaves the page under a sheet as it is when it is another page than the app shows', () => {
    const source = board(
      `<h2 data-piece="section-header" data-key="plan.summary">Résumé</h2>` +
        `<h2 data-piece="section-header" data-key="plan.count">4 objets</h2>` +
        `<button class="mob-row" data-piece="row" data-record="pe-1"><span>Galaxie</span></button>` +
        `<section data-piece="sheet" data-key="window"><h3 data-piece="topbar-title" data-key="window.title">Fenêtre</h3>` +
        `<div data-piece="fact" data-key="window.start"><span>Début</span><span>21:00</span></div></section>`,
    );
    const out = alignBoard(source, [
      piece('fact:results.maxAlt', ['Alt. max', '36°'], { layer: '' }),
      piece('fact:results.size', ['Taille', '1.5°'], { layer: '' }),
      piece('sheet:window', [], { layer: 'sheet:window' }),
      piece('sheet:window / topbar-title:window.title', ['Fenêtre'], { layer: 'sheet:window' }),
      piece('sheet:window / fact:window.start', ['Début', '22:33'], { layer: 'sheet:window' }),
    ]);
    expect(out.source).toContain('4 objets');
    expect(out.source).toContain('Galaxie');
    expect(out.source).toContain('22:33');
    expect(out.problems.join('\n')).toContain('page sous la feuille');
  });

  it('keeps an unnamed piece that shows a text of the app, and takes away one that shows only data', () => {
    const facts = board(
      `<div class="mob-facts" data-piece="facts">` +
        `<div class="mob-fact" data-piece="fact" data-key="mag"><span class="l">Mag</span><span class="v">4.0</span></div>` +
        `<div class="mob-fact" data-piece="fact"><span class="l">Équipement</span><span class="v">Askar FRA400</span></div>` +
        `<div class="mob-fact" data-piece="fact"><span class="l">Zorglub</span><span class="v">12</span></div></div>`,
    );
    const out = alignBoard(facts, [
      piece('facts:facts', [], {}),
      piece('facts:facts / fact:mag', ['Mag', '4.0']),
    ]).source;
    expect(out).toContain('Équipement');
    expect(out).not.toContain('Zorglub');
  });

  it('leaves whole a data piece drawn with another number of texts, and never touches the map', () => {
    const source = board(
      `<div class="mob-map" data-piece="map"><span>Carte du ciel</span><span>M31.jpg</span></div>` +
        `<div class="mob-fact" data-piece="fact" data-key="integ"><span>Intégration</span><span>40 × 300 s</span><span class="mob-badge" data-piece="badge">Ha</span><span>32 × 300 s</span></div>`,
    );
    const { source: out, problems } = alignBoard(source, [
      piece('map:map', ['Un doigt : déplacer', 'M13.jpg']),
      piece('fact:integ', ['Intégration', '60 × 180 s Ha']),
    ]);
    expect(out).toBe(source);
    expect(problems).toContain(
      "fact:integ : dessiné autrement que dans l'app, textes laissés tels quels",
    );
  });

  it("gives an empty field the app's placeholder when it is data, never an interface one", () => {
    const source = board(
      `<input class="mob-field" data-piece="field" data-key="nameFr" placeholder="Galaxie d'Andromède">` +
        `<input class="mob-field" data-piece="field" data-key="find" placeholder="Rechercher une photo…">`,
    );
    const { source: out, problems } = alignBoard(source, [
      piece('field:nameFr', [], { text: "Grand Amas d'Hercule", typed: [''] }),
      piece('field:find', [], { text: 'Rechercher…', typed: [''] }),
    ]);
    expect(out).toContain('placeholder="Grand Amas d\'Hercule"');
    expect(out).toContain('placeholder="Rechercher une photo…"');
    expect(problems).toContain(
      "field:find : texte indicatif « Rechercher une photo… » sur la planche, « Rechercher… » dans l'app",
    );
  });

  it('keeps the texts of an interface piece the app does not give, and the inside of a piece drawn another way', () => {
    const source = board(
      `<div class="mob-sheet" data-piece="sheet" data-key="night"><h2>Nuit</h2><span>octobre</span><span>3</span></div>` +
        `<button data-piece="button" data-key="ratingN=4"><span data-piece="rating" class="stars">★★★★</span></button>`,
    );
    const { source: out, changes } = alignBoard(source, [
      piece('sheet:night', ['Nuit']),
      piece('button:ratingN=4', ['4+']),
    ]);
    expect(out).toContain('<h2>Nuit</h2><span>octobre</span><span>3</span>');
    expect(out).toContain('data-piece="rating"');
    expect(changes).toEqual([]);
  });

  it('keeps each row under its heading, unpins a list the app shows from its top, and copies a badge of its value', () => {
    const badge = (value: string, text: string, cls = 'b') =>
      `<span class="${cls}" data-piece="badge" data-value="${value}">${text}</span>`;
    const line = (id: string, more = '') =>
      `<div class="r" data-piece="row" data-record="${id}"><span>${id}</span>${badge('type', 'PN')}${more}</div>`;
    const source = board(
      `<div class="search" data-piece="search" data-key="find"><input placeholder="Rechercher"></div>` +
        `<div class="mob-scroll dso-end">${line('M57')}${line('M27')}` +
        `<h3 data-piece="section-header" data-key="outside">Hors de vos critères (2)</h3>` +
        `${line('M8', badge('warn', 'Trop basse', 'warn'))}${line('IC1805')}</div>`,
    );
    const app = [
      piece('search:find', [], { typed: ['Andromède'] }),
      piece('row:M32', ['M32'], { record: 'M32' }),
      piece('row:M32 / badge:type', ['E'], { value: 'type' }),
      piece('section-header:outside', ['Hors de vos critères (1)']),
      piece('row:M31', ['M31'], { record: 'M31' }),
      piece('row:M31 / badge:type', ['Sb'], { value: 'type' }),
      piece('row:M31 / badge:warn', ['Trop grande'], { value: 'warn' }),
      piece('row:M31 / badge:mosaic', ['Mosaïque'], { value: 'mosaic' }),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(out).toContain('<input placeholder="Rechercher" value="Andromède">');
    expect(out).toContain('<div class="mob-scroll">');
    expect(out.indexOf('data-record="M32"')).toBeLessThan(out.indexOf('Hors de vos critères (1)'));
    expect(out.indexOf('Hors de vos critères (1)')).toBeLessThan(out.indexOf('data-record="M31"'));
    expect(out).not.toMatch(/M57|M27|M8|IC1805/);
    expect(out).toContain(
      '<span class="warn" data-piece="badge" data-value="warn">Trop grande</span>',
    );
    expect(problems).toContain(
      "row:M31 / badge:mosaic : dans l'app, aucune pièce « badge » de valeur mosaic à copier sur la planche",
    );
  });

  it("gives the unmarked filter badges of a board the app's filters, in order, named by their place", () => {
    const pair = (time: string, filter: string) =>
      `<span>${time}</span><span class="mob-badge filter-ha" data-piece="badge">${filter}</span>`;
    const source = board(
      `<div class="mob-fact" data-piece="fact" data-key="integ"><span>Intégration</span><span>` +
        pair('40 × 300 s', 'Antlia 3nm H-Alpha Pro') +
        pair('32 × 300 s', 'Antlia 3nm OIII Pro') +
        `</span></div>`,
    );
    const { source: out } = alignBoard(source, [
      piece('fact:integ', ['Intégration', '60 × 180 s', '20 × 180 s']),
      piece('fact:integ / badge:1', ['Ha'], { record: 'Ha' }),
      piece('fact:integ / badge:2', ['OIII'], { record: 'OIII' }),
    ]);
    expect(out).not.toContain('Antlia');
    expect(out).toMatch(/data-piece="badge"[^>]*>Ha</);
    expect(out).toMatch(/data-piece="badge"[^>]*>OIII</);
    expect(out.indexOf('>Ha<')).toBeLessThan(out.indexOf('>OIII<'));
  });

  it('pairs a badge only with one of its value, or of its text when the board leaves it unmarked', () => {
    const source = board(
      `<div data-piece="row" data-record="M31"><span class="mosaic" data-piece="badge">Mosaïque</span></div>` +
        `<div data-piece="row" data-record="M45"><span class="mosaic" data-piece="badge">Mosaïque</span></div>`,
    );
    const { source: out, problems } = alignBoard(source, [
      piece('row:M42', [], { record: 'M42' }),
      piece('row:M42 / badge:mosaic', ['Mosaïque'], { value: 'mosaic' }),
      piece('row:SH2-264', [], { record: 'SH2-264' }),
      piece('row:SH2-264 / badge:warn', ['Trop grande'], { value: 'warn' }),
    ]);
    expect(out).toContain(
      'data-record="M42"><span class="mosaic" data-piece="badge" data-value="mosaic">Mosaïque</span>',
    );
    expect(out).toContain('data-record="SH2-264"></div>');
    expect(problems).toEqual([
      "row:SH2-264 / badge:warn : dans l'app, aucune pièce « badge » de valeur warn à copier sur la planche",
    ]);
  });

  it('never puts data in the place of an interface text outside the pieces', () => {
    const source = board(`<h2>Carte du ciel</h2><span>NGC7000</span>`);
    const { source: out, problems } = alignBoard(source, [
      piece('screen', ['Dessiner une région', 'M51']),
    ]);
    expect(out).toContain('<h2>Carte du ciel</h2><span>M51</span>');
    expect(problems).toEqual([
      "texte hors des pièces : « Carte du ciel » sur la planche, « Dessiner une région » dans l'app",
    ]);
  });

  it('lists what it cannot carry over', () => {
    const source = board(
      `<button class="mob-icon-btn" data-piece="icon-button" data-key="shuffle"></button>`,
    );
    const app = [piece('topbar-button:random', [])];
    expect(alignBoard(source, app).problems).toEqual([
      "icon-button:shuffle : sur la planche, pas dans l'app",
      "topbar-button:random : dans l'app, pas sur la planche",
    ]);
  });

  it('greys out a button the app greys out, and gives back one the app offers', () => {
    const source = board(
      `<button class="mob-btn" data-piece="button" data-key="save"><span>Enregistrer</span></button>` +
        `<button class="mob-btn" data-piece="button" data-key="go" disabled><span>Aller</span></button>`,
    );
    const app = [
      piece('button:save', ['Enregistrer'], { off: true }),
      piece('button:go', ['Aller'], { off: false }),
    ];
    const { source: out, changes } = alignBoard(source, app);
    expect(out).toContain('data-key="save" disabled=""><span>Enregistrer');
    expect(out).toContain('data-key="go"><span>Aller');
    expect(changes).toEqual(['button:save : grisé', 'button:go : disponible']);
  });

  it('pairs the rows in sight when the app shows its list scrolled', () => {
    const item = (name: string) =>
      `<div class="mob-row" data-piece="row"><span class="mob-row-title">${name}</span></div>`;
    const add = `<div class="mob-row" data-piece="row" data-key="add"><span class="mob-row-title">Ajouter</span></div>`;
    const source = board(add + item('Celestron C6') + item('Celestron C8'));
    const app = [
      piece('row:add', ['Ajouter'], { out: true, scrolled: true }),
      piece('row:?', ['Askar 130PHQ'], { id: '', out: true, scrolled: true }),
      piece('row:?', ['Askar ACL200'], { id: '', out: true, scrolled: true }),
      piece('row:?', ['Celestron C8'], { id: '' }),
      piece('row:?', ['Celestron C9.25'], { id: '' }),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).not.toContain('Askar');
    // The row of the interface stays as it is: no data is written into it.
    expect(out).toContain(add);
    expect(out.indexOf('Celestron C8')).toBeLessThan(out.indexOf('Celestron C9.25'));
  });

  it('keeps a row the app shows under a dialog: it is not scrolled away', () => {
    const item = (rec: string) =>
      `<div class="mob-row" data-piece="check-row" data-record="${rec}"><span class="mob-row-title">${rec}</span></div>`;
    const source = board(item('SN 2026aaiv') + item('AT 2026acui'));
    const app = [
      piece('check-row:1', ['SN 2026aaiv'], { record: 'SN 2026aaiv', out: true }),
      piece('check-row:2', ['AT 2026acui'], { record: 'AT 2026acui' }),
    ];
    const { source: out, changes } = alignBoard(source, app);
    expect(out).toContain(item('SN 2026aaiv'));
    expect(changes).toEqual([]);
  });

  it("keeps a fact the board draws scrolled under the head of its sheet, with the app's value", () => {
    const fact = (key: string, label: string, value: string) =>
      `<div class="mob-fact" data-piece="fact" data-key="${key}"><span>${label}</span><span>${value}</span></div>`;
    const source = board(
      fact('gear', 'Équipement', 'Équipement 1') + fact('notes', 'Notes', 'Nuit claire'),
    );
    const app = [
      piece('fact:gear', ['Équipement', 'Newton 200'], { out: true, scrolled: true }),
      // Under a dialog, not drawn on the board: left out.
      piece('fact:binning', ['Binning', '1x1'], { out: true }),
      piece('fact:notes', ['Notes', 'Seeing moyen']),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain(
      fact('gear', 'Équipement', 'Newton 200') + fact('notes', 'Notes', 'Seeing moyen'),
    );
  });

  it("gives each row the buttons of the app's row, copied from another row of the board", () => {
    const trash = `<button class="mob-icon-btn" data-piece="icon-button" data-key="del" aria-label="Supprimer"></button>`;
    const item = (name: string, extra = '') =>
      `<div class="mob-row" data-piece="check-row"><span class="mob-row-title">${name}</span>${extra}<input type="checkbox"></div>`;
    const source = board(item('GSO Newton', trash) + item('Celestron C6'));
    const app = [
      piece('check-row:?', ['Askar 130PHQ'], { id: '' }),
      piece('check-row:?', ['Mon Newton'], { id: '' }),
      piece('check-row:? / icon-button:del', []),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(problems).toEqual([]);
    // The first row loses its button, the second gets one, in the same place before the tick box.
    expect(out).toContain(
      '<span class="mob-row-title">Askar 130PHQ</span><input type="checkbox"></div>',
    );
    expect(out).toContain(`<span class="mob-row-title">Mon Newton</span>${trash}<input`);
  });

  it("gives each text the app's look, only where an element holds that text alone", () => {
    const source = board(
      `<div class="mob-row" data-piece="row"><span class="mob-row-title">Pléiades</span>` +
        `<span class="mob-row-sub"><span class="m-mono">02:00 – 04:30</span></span></div>` +
        `<div class="mob-row" data-piece="row"><span class="mob-row-title">M31.fits</span>` +
        `<span class="mob-row-sub m-secondary mob-status--success">✓ Déjà résolue</span></div>` +
        `<div class="mob-row" data-piece="row"><span class="m-mono"><span>Andromède</span> <b>12</b></span></div>`,
    );
    const app = [
      piece('row:?', ['Pléiades', "Pas encore de fenêtre d'observation"], { looks: ['', ''] }),
      piece('row:?', ['M13.jpg', 'À résoudre'], { looks: ['', 'mob-status--warn'] }),
      piece('row:?', ['Cassiopée', '3'], { looks: ['m-mono', ''] }),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(out).toContain(
      `<span class="mob-row-sub"><span class="">Pas encore de fenêtre d'observation</span></span>`,
    );
    expect(out).toContain(
      '<span class="mob-row-sub m-secondary mob-status--warn">À résoudre</span>',
    );
    // The third row's look holds both texts: left as drawn, and said.
    expect(out).toContain('<b>3</b>');
    expect(problems).toContain('row:? : aspect de « 3 » laissé tel quel');
  });
  it('keeps each chip under its heading, with the app scrolled further down the form', () => {
    const head = (key: string) =>
      `<h3 class="mob-section-header" data-piece="section-header" data-key="${key}">${key}</h3>`;
    const chip = (name: string) =>
      `<span class="mob-chip" data-piece="chip" data-record="${name}">${name}</span>`;
    const rows = `<div><button class="mob-row" data-piece="row" data-key="addPoi"><span>Ajouter</span></button></div>`;
    const source = board(
      head('objects') +
        `<div class="mob-chip-row">${chip('M31')}${chip('M32')}</div>` +
        head('poi') +
        rows +
        head('labels') +
        `<div class="mob-chip-row">${chip('LRGB')}${chip('Galaxies')}</div>` +
        head('notes'),
    );
    const app = [
      piece('section-header:objects', ['objects'], { out: true }),
      piece('chip:NGC7000', ['NGC7000'], { record: 'NGC7000', out: true }),
      piece('chip:IC5070', ['IC5070'], { record: 'IC5070', out: true }),
      piece('chip:LBN270', ['LBN270'], { record: 'LBN270', out: true }),
      piece('section-header:poi', ['poi']),
      piece('chip:C/2023 A3', ['C/2023 A3'], { record: 'C/2023 A3' }),
      piece('row:addPoi', ['Ajouter']),
      piece('section-header:labels', ['labels'], { out: true }),
      piece('chip:LRGB', ['LRGB'], { record: 'LRGB', out: true }),
      piece('section-header:notes', ['notes'], { out: true }),
    ];
    const { source: out, problems } = alignBoard(source, app);
    // The objects scrolled out of sight are still the objects of the first heading, all of them; the board draws no
    // chip under the second heading, so none is made up from a label's; every heading and row stays, in order.
    expect(out).toContain(
      `${head('objects')}<div class="mob-chip-row">${chip('NGC7000')}${chip('IC5070')}${chip('LBN270')}</div>${head('poi')}` +
        `${rows}${head('labels')}<div class="mob-chip-row">${chip('LRGB')}</div>${head('notes')}`,
    );
    expect(problems).toContain(
      "chip:C/2023 A3 : dans l'app, aucune pièce « chip » à copier sur la planche",
    );
  });
  it("writes the app's data the board's way: its minus sign and its quotes", () => {
    expect(inBoardWriting('\u221210 °C', '-12 °C')).toBe('\u221212 °C');
    expect(inBoardWriting('-10 °C', '\u221212 °C')).toBe('-12 °C');
    expect(inBoardWriting("'M31'", 'NGC 7000')).toBe("'NGC 7000'");
    // The hyphens of a date are no sign; a value the app quotes itself is left as it is.
    expect(inBoardWriting('\u221210 °C', '2025-08-23')).toBe('2025-08-23');
    expect(inBoardWriting("'M31'", "'NGC 7000'")).toBe("'NGC 7000'");
    expect(inBoardWriting('M31', 'NGC 7000')).toBe('NGC 7000');
    // The same words written otherwise keep the board's writing whole: the comparison sees the apostrophe.
    expect(
      inBoardWriting("jusqu'à sa date d'observation", 'jusqu\u2019à sa date d\u2019observation'),
    ).toBe("jusqu'à sa date d'observation");
  });
  it('gives a sheet the rows of the app though it draws a search bar where the app has a field', () => {
    const card = (k: string, v: string) =>
      `<div class="mob-row" data-piece="row" data-record="${k}"><span class="k">${k}</span><span class="v">${v}</span></div>`;
    const source = board(
      `<section class="mob-sheet" data-piece="sheet" data-key="headers"><input class="mob-search" data-piece="search" data-key="filter">` +
        card('SIMPLE', 'T') +
        card('OBJECT', "'M31'") +
        card('BITPIX', '16') +
        `</section>`,
    );
    const app = [
      piece('sheet:headers', ['En-têtes']),
      piece('sheet:headers / field:filter', []),
      piece('sheet:headers / row:1', ['SIMPLE', 'T'], { record: 'SIMPLE' }),
      piece('sheet:headers / row:2', ['OBJECT', 'NGC 7000'], { record: 'OBJECT' }),
    ];
    const { source: out } = alignBoard(source, app);
    // The row the app does not show goes; the board's quotes stay around the app's value; the search bar stays.
    expect(out).not.toContain('BITPIX');
    expect(out).toContain(`<span class="v">'NGC 7000'</span>`);
    expect(out).toContain('data-piece="search"');
  });
  it("keeps another page's title and texts of the interface, while a fact's label follows its fact", () => {
    const source = board(
      `<h1 class="mob-topbar-title" data-piece="topbar-title" data-key="sn">Paramètres</h1>` +
        `<button class="mob-btn" data-piece="button" data-key="type"><span>Paramètres</span></button>` +
        `<div class="mob-fact" data-piece="fact" data-key="obs"><span>Paramètres</span><span>Jardin</span></div>`,
    );
    const app = [
      piece('topbar-title:ast', ['Réinitialiser']),
      piece('button:type', ['Réinitialiser']),
      piece('fact:bin', ['Réinitialiser', '1x1']),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(out).toContain('data-key="sn">Paramètres</h1>');
    // The same button with another chosen value: data.
    expect(out).toContain('data-key="type"><span>Réinitialiser</span>');
    expect(out).toContain('data-key="bin"><span>Réinitialiser</span><span>1x1</span>');
    expect(problems.some((p: string) => p.includes('laissé tel quel'))).toBe(true);
  });
  it('takes away an item of a list of values the app does not show, though it is named by its words', () => {
    const change = (attr: string, text: string) =>
      `<label class="mob-row" data-piece="check-row" ${attr}><span>${text}</span><input type="checkbox" checked></label>`;
    const source = board(
      change('data-value="observationDate"', 'Date') + change('data-key="integ"', 'Intégration'),
    );
    const app = [
      piece('check-row:observationDate', ['Date'], {
        id: 'observationDate',
        value: 'observationDate',
        on: true,
      }),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).not.toContain('Intégration');
    expect(out).toContain('data-value="observationDate"');
  });
  it('pairs a line with the line of the app holding the same fields, so a line the app does not show goes whole', () => {
    const line = (label: string, key: string) =>
      `<div class="mob-field-row" data-piece="line"><span>${label}</span><input class="mob-field" data-piece="field" data-key="${key}"></div>`;
    const source = board(
      line('Gain', 'gain') +
        line('Offset', 'offset') +
        line('Temp', 'temp') +
        line('Binning', 'bin'),
    );
    const app = [
      piece('line:mob-field-row-1', ['Gain']),
      piece('line:mob-field-row-1 / field:gain', []),
      piece('line:mob-field-row-2', ['Temp']),
      piece('line:mob-field-row-2 / field:temp', []),
      piece('line:mob-field-row-3', ['Binning']),
      piece('line:mob-field-row-3 / field:bin', []),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(problems).toEqual([]);
    expect(out).not.toContain('Offset');
    expect(out).toContain(line('Gain', 'gain') + line('Temp', 'temp') + line('Binning', 'bin'));
  });
  it('keeps every text of a line drawn another way, though it has as many as the app', () => {
    const drawn =
      `<div class="mob-integration" data-piece="line"><label>Filtre</label><input data-piece="field" data-key="filter">` +
      `<span>s</span><span>= 2h00</span></div>`;
    const app = [
      piece('line:mob-integration-1', ['s', '= 3h00', 'Filtres']),
      piece('line:mob-integration-1 / badge:Ha', ['Ha'], { record: 'Ha' }),
    ];
    const { source: out } = alignBoard(board(drawn), app);
    expect(out).toContain('<label>Filtre</label>');
    expect(out).toContain('<span>s</span><span>= 2h00</span>');
  });
  it('never mixes the texts of a dialog listing other lines than the app', () => {
    const source = board(
      `<div data-piece="dialog" data-key="warn"><h2>Attention</h2><p>M42.fit</p><p>Centre hors photo</p></div>`,
    );
    const app = [
      piece('dialog:warn', ['Attention', 'M13.fits', 'Proportions', 'Échantillonnage', 'Centre']),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain('<h2>Attention</h2><p>M42.fit</p><p>Centre hors photo</p>');
  });
  it("gives a board's pager the app's other pages of objects and the swipe dots", () => {
    const chip = (rec: string) =>
      `<button class="mob-chip" data-piece="chip" data-record="${rec}">${rec}</button>`;
    const source = board(
      `<div data-piece="sheet" data-record="NGC6888"><div class="mob-pager"><div class="mob-pager-track">` +
        `<div class="mob-pager-page" aria-label="Page 1 sur 1">${chip('NGC6888')}${chip('IC5070')}</div>` +
        `</div></div></div>`,
    );
    const at = (x: number) => ({ x, w: 80 });
    const app = [
      piece('sheet:NGC6888', ['NGC6888'], { record: 'NGC6888' }),
      piece('sheet:NGC6888 / chip:NGC6888', ['NGC6888'], { record: 'NGC6888', ...at(16) }),
      piece('sheet:NGC6888 / chip:IC5070', ['IC5070'], { record: 'IC5070', ...at(104) }),
      // On the second page, out of sight.
      piece('sheet:NGC6888 / chip:LBN270', ['LBN270'], {
        record: 'LBN270',
        out: true,
        scrolled: true,
        ...at(420),
      }),
      piece('sheet:NGC6888 / pager-dots:pager-dots', [], {
        x: 190,
        w: 24,
        box: { x: 0, y: 0, w: 404, h: 24 },
      }),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain(
      `<div class="mob-pager-page" aria-label="Page 1 sur 2">${chip('NGC6888')}${chip('IC5070')}</div>` +
        `<div class="mob-pager-page" aria-label="Page 2 sur 2">${chip('LBN270')}</div></div>` +
        `<div class="mob-pager-dots" data-piece="pager-dots" role="img" aria-label="Page 1 sur 2">` +
        `<span class="mob-pager-dot mob-pager-dot--on"></span><span class="mob-pager-dot"></span></div>`,
    );
  });
  it("gives a board's list one item for each line the app writes after a bullet", () => {
    const source = board(
      `<div data-piece="dialog" data-key="warn"><h2>Attention</h2><p>M42.fit ne correspond pas :</p><ul><li>Centre hors photo</li><li>Objet M42</li><li>Télescope</li></ul></div>`,
    );
    const app = [
      piece('dialog:warn', [
        'Attention',
        'M13.fits ne correspond pas :\n• Proportions\n• Objet principal\n• Messier de la photo\n• Messier du fichier\n• Échantillonnage',
      ]),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain(
      '<h2>Attention</h2><p>M13.fits ne correspond pas :</p><ul><li>Proportions</li><li>Objet principal</li><li>Messier de la photo</li><li>Messier du fichier</li><li>Échantillonnage</li></ul>',
    );
  });
  it("gives a filter's badge the colours of the app's band", () => {
    // Named by the marking after the app's badge of the same line (scripts/mark-boards.mjs), drawn with the board's.
    const badge = (cls: string, rec: string, text: string) =>
      `<div class="mob-integration" data-piece="line"><span class="mob-badge ${cls}" data-piece="badge" data-record="${rec}">${text}</span></div>`;
    const source = board(
      badge('filter-l', 'Ha', 'L') + badge('filter-ha', 'Optolong L-eXtreme', 'Antlia'),
    );
    const app = [
      piece('line:mob-integration-1', []),
      piece('line:mob-integration-1 / badge:1', ['Ha'], { record: 'Ha' }),
      piece('line:mob-integration-2', []),
      piece('line:mob-integration-2 / badge:1', ['Optolong L-eXtreme'], {
        record: 'Optolong L-eXtreme',
      }),
    ];
    const { source: out, problems } = alignBoard(source, app);
    expect(out).toContain('class="mob-badge filter-ha" data-piece="badge" data-record="Ha">Ha<');
    expect(problems).toContain(
      'badge:1 : couleur du filtre « Optolong L-eXtreme » laissée telle quelle',
    );
  });
});
