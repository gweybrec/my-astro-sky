import { describe, expect, it } from 'vitest';
import { alignBoard, inBoardWriting, withTextsUnder } from '../../scripts/align-boards.mjs';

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

  it("keeps, of several rows, the one the board draws in the app's state", () => {
    const photo = (n: number, title: string, state: string, more = '') =>
      `<div class="mob-row" data-piece="row" data-record="${n}"><span class="mob-row-title">${title}</span><span>${state}</span>${more}</div>`;
    const { source } = alignBoard(
      board(
        photo(1, 'M31.fits', '✓ Déjà résolue') + photo(2, 'M45.jpg', 'À résoudre', '<svg></svg>'),
      ),
      [piece('row:1', ['M13.jpg', 'À résoudre'], { record: 'a' })],
    );
    expect(source).toContain('M13.jpg</span><span>À résoudre</span><svg></svg>');
    expect(source).not.toContain('Déjà résolue');
  });

  it("keeps a row's explanation, a confirm button's state, and a page the app opens as another", () => {
    const rows = alignBoard(
      board(
        '<div class="mob-row" data-piece="row" data-key="k"><span class="mob-row-title">Étoiles</span><span class="mob-row-sub">Touchez trois étoiles dans la photo.</span></div>' +
          '<div class="mob-row" data-piece="row" data-key="more"><span class="mob-row-title">Deneb</span></div>' +
          '<button class="mob-btn mob-btn--confirm" data-piece="button" data-key="modal.validate">Valider</button>',
      ),
      [
        piece('row:k', ['Étoiles', 'En attente']),
        piece('button:modal.validate', ['Valider'], { off: true }),
      ],
    );
    expect(rows.source).toContain('Touchez trois étoiles dans la photo.');
    expect(rows.source).not.toContain('disabled');
    const sheet = alignBoard(
      board(
        '<h1 data-piece="topbar-title" data-key="a">Importer 3 photos</h1>' +
          row('M31', 'M31', '', '3') +
          '<div data-piece="sheet" data-key="s"></div>',
      ),
      [piece('topbar-title:a', ['Photo à ajouter']), piece('row:1', ['M42'], { record: 'M42' })],
    );
    expect(sheet.source).not.toContain('M42');
  });

  it("keeps the order of a dialog's lines, and draws a bar as long as its count", () => {
    const { source } = alignBoard(
      board(
        '<div data-piece="dialog" data-key="d"><h2>Confirmer</h2><p>• Tous les setups<br>• 3 sur 12 photo(s)</p><p class="red">Définitif.</p></div>' +
          '<div data-piece="progress-row" data-key="c"><b>Sharpless</b><u>23 / 313</u><div style="width: 100%"><div style="height: 100%; width: 7%"></div></div></div>',
      ),
      [
        piece('dialog:d', ['Confirmer', 'Définitif.', '• Tous les setups\n• 3 sur 10 photo(s)']),
        piece('progress-row:c', ['Sharpless', '46 / 270']),
      ],
    );
    expect(source).toContain(
      '<p>• Tous les setups<br>• 3 sur 10 photo(s)</p><p class="red">Définitif.</p>',
    );
    expect(source).toContain('<div style="width: 100%"><div style="height: 100%; width: 17%">');
  });

  it('leaves how far a work under way is as the board draws it', () => {
    const { source } = alignBoard(
      board('<div data-piece="progress-row" data-key="c"><b>Création…</b><u>42 %</u></div>'),
      [piece('progress-row:c', ['Création…', '0 %'])],
    );
    expect(source).toContain('<u>42 %</u>');
  });

  it('draws a row as another row with as many texts, each text then in its own place', () => {
    const named = (n: number, title: string, name: string, mag: string) =>
      `<div class="cat-obj" data-piece="row" data-record="${n}"><b>${title}</b>${name && `<i>${name}</i>`}<u>${mag}</u></div>`;
    const { source } = alignBoard(
      board(
        named(1, 'NGC 891', 'Ruban', 'Mag 9.9') +
          named(2, 'NGC 752', '', 'Mag 5.7') +
          named(3, 'NGC 404', 'Fantôme', 'Mag 10.3'),
      ),
      [
        piece('row:1', ['NGC 891', 'Mag 10.0'], { record: '1' }),
        piece('row:2', ['NGC 7000', 'Amérique', 'Mag 4.0'], { record: '2' }),
        piece('row:3', ['NGC 404', 'Fantôme', 'Mag 10.6'], { record: '3' }),
        piece('row:4', ['NGC 7640', 'Mag 11.0'], { record: '4' }),
      ],
    );
    expect(source).toContain('<b>NGC 891</b><u>Mag 10.0</u>');
    expect(source).toContain('<b>NGC 7000</b><i>Amérique</i><u>Mag 4.0</u>');
    expect(source).toContain('<b>NGC 404</b><i>Fantôme</i><u>Mag 10.6</u>');
    expect(source).toContain('<b>NGC 7640</b><u>Mag 11.0</u>');
    // The one row without a name takes one, and the row added has none: drawn as that row was.
    const added = alignBoard(
      board(named(1, 'NGC 7000', 'Amérique', 'Mag 4.0') + named(2, 'NGC 6995', '', 'Mag 7.0')),
      [
        piece('row:1', ['NGC 7000', 'Amérique', 'Mag 4.0'], { record: '1' }),
        piece('row:2', ['NGC 6992', 'Voile', 'Mag 7.0'], { record: '2' }),
        piece('row:3', ['NGC 6910', 'Mag 7.4'], { record: '3' }),
      ],
    );
    expect(added.source).toContain('<b>NGC 6992</b><i>Voile</i><u>Mag 7.0</u>');
    expect(added.source).toContain('<b>NGC 6910</b><u>Mag 7.4</u>');
  });

  it('gives a filter row the window with no filter, titled by the interface', () => {
    const { source, problems } = alignBoard(
      board(
        '<button class="mob-row" data-piece="row" data-record="1"><b>OIII</b><i>22:30 – 00:00</i><u>30 × 180 s</u></button>',
      ),
      [piece('row:1', ["Fenêtre d'observation", '02:01 – 04:54', '57 × 180 s'], { record: 'w2' })],
    );
    expect(problems).toEqual([]);
    expect(source).toContain("<b>Fenêtre d'observation</b><i>02:01 – 04:54</i><u>57 × 180 s</u>");
  });

  it('gives a row its data when the app has a warning on it the board draws nowhere', () => {
    const plan = (n: number, title: string, badge = '') =>
      `<button class="mob-row" data-piece="row" data-record="${n}"><b>${title}</b><i>2 objets</i>${badge}</button>`;
    const live =
      '<span class="mob-badge" data-piece="badge" data-key="live.badge" data-value="success">En direct</span>';
    const { source, problems } = alignBoard(
      board(plan(1, 'Cygne', live) + plan(2, 'Nuit du 2026-09-19')),
      [
        piece('row:1', ['Nuit d’hiver', '6 objets'], { record: '1' }),
        piece('row:1 / badge:live.badge=success', ['En direct'], { value: 'success' }),
        piece('row:2', ['Nuit passée', '1 objets'], { record: '2' }),
        piece('row:2 / badge:targets.plan.datePassed=warn', ['Date passée'], { value: 'warn' }),
      ],
    );
    expect(source).toContain('<b>Nuit passée</b><i>1 objets</i>');
    expect(source).not.toContain('Date passée');
    expect(problems.some((p: string) => p.includes('datePassed'))).toBe(true);
  });

  it('takes the texts of a page under a sheet from the same page read uncovered', () => {
    const page = (record: string, leaves: string[], ...over: ReturnType<typeof piece>[]) => [
      piece('topbar-title:1', ['Orion'], { record }),
      ...over,
      piece('screen:screen', leaves),
    ];
    const covered = page('pe-1', [], piece('sheet:filters', ['Filtres']));
    const textsOf = (screens: Record<string, { pieces: ReturnType<typeof piece>[] }>) =>
      withTextsUnder(covered, screens).find((p: { kind: string }) => p.kind === 'screen').leaves;
    const entry = { pieces: page('pe-1', ['M42']) };
    expect(textsOf({ entry, other: { pieces: page('pe-2', ['M31']) } })).toEqual(['M42']);
    // Another record's page, or two readings that differ: nothing is guessed.
    expect(textsOf({ other: { pieces: page('pe-2', ['M31']) } })).toEqual([]);
    expect(textsOf({ entry, twin: { pieces: page('pe-1', ['M43']) } })).toEqual([]);
  });

  it('keeps a row drawn at another step, and the suggestion a board highlights', () => {
    const line = (attrs: string, title: string) =>
      `<button class="mob-row" data-piece="row" ${attrs}><span class="mob-row-title">${title}</span></button>`;
    const { source, problems } = alignBoard(
      board(
        `<div data-key="targets.title">${line('role="option" aria-selected="true"', 'Deneb')}</div>` +
          line('data-record="1"', 'Sadr') +
          '<div class="mob-row" data-piece="row" data-record="2"><span class="mob-row-lead">3</span><span>En attente</span></div>',
      ),
      [
        piece('row:targets.title', ['Deneb']),
        piece('row:targets.title#2', ['Denebola']),
        piece('row:1', ['En attente'], { record: '1' }),
        piece('row:2', ['2', 'En attente'], { record: '2' }),
      ],
    );
    expect(source).toContain('aria-selected="true"><span class="mob-row-title">Deneb</span>');
    expect(source).toContain('<span class="mob-row-title">Sadr</span>');
    expect(source).toContain('<span class="mob-row-title">Denebola</span>');
    expect(source).toContain('<span class="mob-row-lead">3</span>');
    expect(problems.filter((p: string) => p.includes('une autre étape'))).toHaveLength(2);
  });

  it("keeps the board's own wording of a message and of a photo's state, and says so", () => {
    const message =
      "astrometry.net n'a pas encore fini, la résolution continue de son côté. Le résultat sera récupéré automatiquement.";
    const source = board(
      '<button class="mob-photo-card" data-piece="photo-tile" data-record="a"><span class="mob-photo-card-picture">' +
        '<span class="mob-photo-state m-caption">Non terminée</span></span><span class="mob-photo-card-caption">' +
        '<span class="mob-photo-card-name">M31</span></span></button><div class="toast" data-piece="toast">Revenez plus tard.</div>',
    );
    const { source: out, problems } = alignBoard(source, [
      piece('photo-tile:1', ['En cours', 'Orion'], {
        record: 'a',
        looks: ['mob-photo-state', 'mob-photo-card-name'],
      }),
      piece('toast:toast', [message]),
    ]);
    expect(out).toContain('Non terminée');
    expect(out).toContain('<span class="mob-photo-card-name">Orion</span>');
    expect(out).toContain('Revenez plus tard.');
    expect(problems).toHaveLength(2);
  });

  it("keeps the board's own title and button, but takes the app's count and chosen value", () => {
    const source = board(
      '<h1 class="mob-topbar-title" data-piece="topbar-title" data-key="observatory.edit">Lieu d\'observation</h1>' +
        '<button class="mob-btn" data-piece="button" data-key="observatory.compute">Gérer les régions…</button>' +
        '<button class="mob-btn mob-btn--field" data-piece="button" data-key="gear">Équipement 1</button>',
    );
    const { source: out, problems } = alignBoard(source, [
      piece('topbar-title:observatory.edit', ["Modifier l'observatoire"]),
      piece('button:observatory.compute', ['Calculer']),
      piece('button:gear', ['— Aucun —']),
    ]);
    expect(out).toContain("Lieu d'observation");
    expect(out).toContain('Gérer les régions…');
    expect(out).toContain('— Aucun —');
    expect(problems).toHaveLength(2);
    const one = alignBoard(
      board(
        '<h1 class="mob-topbar-title" data-piece="topbar-title" data-key="mobile.gallery.importOne">Importer 4 photos</h1>',
      ),
      [piece('topbar-title:mobile.gallery.importOne', ['Importer 1 photo'])],
    );
    expect(one.source).toContain('Importer 1 photo');
    // The photo's name the app adds to the title is not written on a board that leaves it out.
    const named = alignBoard(
      board(
        '<h1 class="mob-topbar-title" data-piece="topbar-title" data-key="modal.manualIdentifyTitle">Identifier les étoiles</h1>',
      ),
      [piece('topbar-title:modal.manualIdentifyTitle', ['Identifier les étoiles — M13'])],
    );
    expect(named.source).not.toContain('M13');
    expect(named.problems).toHaveLength(1);
  });

  it("puts each text of a photo's card in its own place: state, name, chips by kind", () => {
    const tile = (n: string, inner: string, tags: string) =>
      `<button class="mob-photo mob-photo-card" data-piece="photo-tile" data-record="${n}" aria-label="${n}">` +
      `<span class="mob-photo-card-picture"><svg></svg>${inner}</span><span class="mob-photo-card-caption">` +
      `<span class="mob-photo-card-name">${n}</span>${tags}</span></button>`;
    const source = board(
      tile(
        'M31.jpg',
        '',
        '<span class="mob-tags"><span class="mob-tag mob-tag--setup m-caption">C6</span>' +
          '<span class="mob-tag mob-tag--poi m-caption" style="--poi-color:#5fd0c0"><svg></svg>C/2023 A3</span></span>',
      ) + tile('M42.jpg', '<span class="mob-photo-state m-caption">À résoudre</span>', ''),
    );
    const { source: out, problems } = alignBoard(source, [
      piece('photo-tile:1', ['Résolution', 'Orion'], {
        record: 'a',
        looks: ['mob-photo-state mob-photo-state--busy', 'mob-photo-card-name'],
      }),
      piece('photo-tile:2', ['Cygne', 'Newton', 'C/2025 R2', 'NGC7000', '+7'], {
        record: 'b',
        looks: [
          'mob-photo-card-name',
          ...['setup', 'poi', 'dso', 'more'].map((k) => `mob-tag--${k}`),
        ],
      }),
    ]);
    expect(problems).toEqual([]);
    expect(out).toContain(
      '<span class="mob-photo-state m-caption mob-photo-state--busy"><span class="auto-solve-spinner" aria-hidden="true"></span>Résolution</span></span>' +
        '<span class="mob-photo-card-caption"><span class="mob-photo-card-name">Orion</span></span>',
    );
    expect(out).toContain('aria-label="Cygne"');
    expect(out).toContain(
      '<span class="mob-photo-card-name">Cygne</span><span class="mob-tags">' +
        '<span class="mob-tag mob-tag--setup m-caption">Newton</span>',
    );
    expect(out).toContain(
      'style="--poi-color:#5fd0c0"><svg></svg>C/2025 R2</span><span class="mob-tag m-caption">NGC7000</span>',
    );
    expect(out).toContain(
      '<span class="mob-tag mob-tag--more m-caption" aria-label="7 de plus">+7</span>',
    );
    expect(out).not.toContain('À résoudre');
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

  it('leaves them whole too when they have the places of the app rows, never with the badges of another object', () => {
    const source = board(
      `<button class="mob-row" data-piece="row" data-record="M57"><span>Lyre</span><span>Magnitude 8.8</span>` +
        `<span class="mob-badge" data-piece="badge" data-value="type">PN</span></button>`,
    );
    // Read by place (lib/pieces.mjs): the app's first row is `row:1`, as the board's.
    const app = [
      piece('row:1', ['Tourbillon'], { record: 'M51' }),
      piece('row:1 / badge:type', ['Galaxie'], { value: 'type' }),
      piece('row:1 / facts:facts', []),
    ];
    const { source: out, changes } = alignBoard(source, app);
    expect(out).toBe(source);
    expect(changes).toEqual([]);
  });

  it('keeps a chip under its heading when its place in the form is another chip of the app', () => {
    const chip = (text: string) =>
      `<span class="mob-chip" data-piece="chip" data-record="${text}">${text}</span>`;
    const heading = (key: string) =>
      `<h2 class="mob-section-header" data-piece="section-header" data-key="${key}">${key}</h2>`;
    const source = board(
      `${heading('objects')}<div>${chip('M31')}</div>${heading('points')}${heading('labels')}<div>${chip('LRGB')}</div>`,
    );
    const app = [
      piece('section-header:objects', ['objects']),
      piece('chip:1', ['M31'], { record: 'M31' }),
      piece('section-header:points', ['points']),
      piece('chip:2', ['C/2023 A3'], { record: 'C/2023 A3' }),
      piece('section-header:labels', ['labels']),
      piece('chip:3', ['LRGB'], { record: 'LRGB' }),
    ];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain(`data-key="labels">labels</h2><div>${chip('LRGB')}</div>`);
  });

  it("gives a row drawn another way the app's data, whole or not at all", () => {
    const old = (name: string, id: string, mag: string, height: string, hour: string) =>
      `<button class="mob-row" data-piece="row" data-record="${id}"><span>${name}</span><span>${id}</span>` +
      `<span>Magnitude ${mag} · </span><span>${height}</span><span>${hour}</span></button>`;
    const app = (id: string, names: string[], best: string) => [
      piece(`row:${id}`, names, { record: id }),
      piece(`row:${id} / facts:facts`, []),
      piece(`row:${id} / facts:facts / fact:mag`, ['Mag', '8.4']),
      piece(`row:${id} / facts:facts / fact:best`, ['Au plus haut', best]),
    ];
    const source = board(
      old('Cocon', 'IC5146', '7.2', '89°', '22:33') + old('Haltère', 'M76', '10.1', '87°', '02:18'),
    );
    const { source: out } = alignBoard(source, [
      ...app('M51', ['Tourbillon', 'M51'], '23:16 (47°)'),
      ...app('M101', ['M101'], '03:36 (61°)'),
    ]);
    expect(out).toContain(
      '<span>Tourbillon</span><span>M51</span><span>Magnitude 8.4 · </span><span>47°</span><span>23:16</span>',
    );
    expect(out).toContain(
      '<span>M101</span><span>Magnitude 8.4 · </span><span>61°</span><span>03:36</span>',
    );
    // No height in the app: the rows stay as drawn.
    const left = alignBoard(source, app('M51', ['Tourbillon', 'M51'], 'jamais')).source;
    expect(left).toContain('Cocon');
    expect(left).not.toContain('Tourbillon');
  });

  it("moves a row's warning to the row the app has it on, writes a filter's token, reads a message as one text", () => {
    const late = '<i data-piece="badge" data-key="plan.past" data-value="warn">Date passée</i>';
    const plan = (place: number, name: string, badge = '') =>
      `<button class="mob-row" data-piece="row" data-record="${place}"><span>${name}</span>${badge}</button>`;
    const app = [
      piece('row:p1', ['Galaxies'], { record: 'p1' }),
      piece('row:p2', ['Nuit passée'], { record: 'p2' }),
      piece('row:p2 / badge:plan.past=warn', ['Date passée'], {
        id: 'plan.past=warn',
        value: 'warn',
      }),
    ];
    const { source } = alignBoard(board(plan(1, 'Galaxies', late) + plan(2, 'Nuit passée')), app);
    expect(source.replace(/data-record="p/g, 'data-record="')).toContain(
      plan(1, 'Galaxies') + plan(2, 'Nuit passée', late),
    );

    const swatch = (colour: string) =>
      `<button data-piece="choice-row" data-value="f"><span class="mob-swatch" style="background:${colour}"></span><span>Filtre</span></button>`;
    const filter = piece('choice-row:f', ['Filtre'], {
      value: 'f',
      paint: { swatches: ['rgba(170,221,255,1)'] },
    });
    const tokens = [
      ['--filter-ha-text', '#ff9999'],
      ['--filter-custom-text', '#aaddff'],
    ];
    expect(
      alignBoard(board(swatch('var(--filter-ha-text)')), [filter], { tokens }).source,
    ).toContain(swatch('var(--filter-custom-text)'));

    const dialog = (message: string) =>
      `<div data-piece="dialog" data-key="d"><h2>Supprimer</h2><p>${message}</p></div>`;
    expect(
      alignBoard(board(dialog('Supprimer « Nuit du <span>2026-10-03</span> » ?')), [
        piece('dialog:d', ['Supprimer', 'Supprimer « Nuit d’hiver » ?']),
      ]).source,
    ).toContain(dialog('Supprimer « Nuit d’hiver » ?'));
  });

  it('copies a row with its entry and its drag handle, and aligns one that carries a warning of its own', () => {
    const entry = (name: string) =>
      `<div class="mob-entry"><button class="mob-drag" data-piece="drag-handle" data-record="${name}"></button>` +
      `<div class="mob-row" data-piece="row" data-record="${name}"><span>${name}</span></div></div>`;
    const rows = ['M1', 'M2', 'M3'].map((n) => piece(`row:${n}`, [n], { record: n }));
    const { source } = alignBoard(board(entry('M1') + entry('M2')), rows);
    expect(source.match(/<div class="mob-entry"><button/g)).toHaveLength(3);

    const moved = '<b data-piece="badge" data-key="comet.adjusted" data-value="type">Ajusté</b>';
    const result = (name: string, more = '') =>
      `<label class="mob-row" data-piece="check-row" data-record="${name}"><span>${name}</span>${more}</label>`;
    const undo = '<button data-piece="button" data-key="undo">Revenir</button>';
    const aligned = alignBoard(board(result('Toro', moved + undo) + result('Lyyli')), [
      piece('check-row:a', ['2022 CA38'], { record: 'a' }),
      piece('check-row:a / button:undo', ['Revenir'], { off: true }),
      piece('check-row:b', ['2023 TA162'], { record: 'b' }),
    ]).source;
    expect(aligned).toContain(`<span>2022 CA38</span>${moved}${undo}`);
    expect(aligned).toContain('<span>2023 TA162</span>');
  });

  it('ticks the row the app ticks, and keeps records under their heading', () => {
    const tick = '<i class="trail"><svg><polyline points="20 6 9 17 4 12"></polyline></svg></i>';
    const filter = (name: string, more = '') =>
      `<button class="mob-row" data-piece="row" data-record="${name}"><span>${name}</span>${more}</button>`;
    const heading = (key: string) =>
      `<h3 data-piece="section-header" data-key="${key}">${key}</h3>`;
    const app = (name: string, on = false) =>
      piece(`row:${name}`, [name], {
        record: name,
        paint: { icons: on ? [{ shape: 'viewBox=0 0 24 24;polyline points=20 6 9 17 4 12' }] : [] },
      });
    const { source } = alignBoard(
      board(heading('recent') + filter('Ha') + filter('L') + heading('all') + filter('R', tick)),
      [
        piece('section-header:recent', ['recent']),
        app('Ha', true),
        piece('section-header:all', ['all']),
        app('L'),
        app('R'),
      ],
    );
    expect(source).toContain(
      heading('recent') + filter('Ha', tick) + heading('all') + filter('L') + filter('R'),
    );
  });

  it("draws a list from the app's first rows, though an object of the board is further down, out of sight", () => {
    const line = (id: string) =>
      `<button class="mob-row" data-piece="row" data-record="${id}"><span>${id}</span></button>`;
    const { source } = alignBoard(board(line('M1') + line('M57')), [
      piece('row:M1', ['M1'], { record: 'M1' }),
      piece('row:M82', ['M82'], { record: 'M82', out: true }),
      piece('row:M57', ['M57'], { record: 'M57', out: true }),
    ]);
    expect(source).toContain('<span>M82</span>');
    expect(source).not.toContain('M57');
  });

  it("paints a record's swatch in its colour and gives a calendar the app's month and chosen day", () => {
    const region =
      '<button data-piece="choice-row" data-value="r1"><span class="mob-swatch" style="background:#4a9eff"></span><span>Zone</span></button>';
    const colour = piece('choice-row:r1', ['Zone'], {
      value: 'r1',
      paint: { swatches: ['rgba(74,163,255,1)'] },
    });
    const painted = alignBoard(board(region), [colour]).source;
    expect(painted).toContain('style="background:#4aa3ff"');
    expect(alignBoard(painted, [colour]).changes).toEqual([]);

    const cell = (text: string, on = false) =>
      `<i>${text ? `<b${on ? ' aria-current="date"' : ''}>${text}</b>` : ''}</i>`;
    const month = (blanks: number, count: number, chosen: number) =>
      cell('').repeat(blanks) +
      Array.from({ length: count }, (_, i) => cell(`${i + 1}`, i + 1 === chosen)).join('');
    const sheet = (title: string, cells: string) =>
      `<section data-piece="sheet" data-key="night"><div class="mob-date-calendar"><p>${title}</p><div>${cells}</div></div></section>`;
    const days = Array.from({ length: 30 }, (_, i) => `${i + 1}`);
    const app = piece('sheet:night', ['novembre 2026', ...days], {
      styles: ['novembre 2026', ...days].map((t) => ({ color: t === '28' ? 'b' : 'a' })),
    });
    const { source } = alignBoard(board(sheet('octobre 2026', month(3, 31, 3))), [app]);
    // 1 November 2026 is a Sunday.
    expect(source).toContain(sheet('novembre 2026', month(6, 30, 28)));
  });

  it('changes nothing on a board that shows what the app shows: a half-ticked box, a list for bullets', () => {
    const box =
      '<label class="mob-row" data-piece="check-row" data-key="mobile.targets.all"><span>Tous</span><input type="checkbox" checked="" data-indeterminate=""></label>';
    const half = piece('check-row:mobile.targets.all', ['Tous'], { on: 'mixed' });
    expect(alignBoard(board(box), [half]).changes).toEqual([]);
    const ticked = alignBoard(board(box), [{ ...half, on: true }]).source;
    expect(ticked).not.toContain('data-indeterminate');
    expect(alignBoard(ticked, [half]).source).toContain('data-indeterminate');
    const list =
      '<div data-piece="dialog" data-key="d"><p>Attention</p><ul><li>Un</li><li>Deux</li></ul></div>';
    expect(
      alignBoard(board(list), [piece('dialog:d', ['Attention\n• Un\n• Deux'])]).changes,
    ).toEqual([]);
  });

  it('knows the rows of a board marked by places by their words, though the app shows the list scrolled', () => {
    const line = (place: number, name: string) =>
      `<button class="mob-row" data-piece="row" data-record="${place}"><span>${name}</span></button>`;
    const source = board(line(1, 'Ha') + line(2, 'OIII') + line(3, 'SII'));
    const app = ['Ha', 'OIII', 'SII'].map((name, i) =>
      piece(`row:${i + 1}`, [name], { record: name, out: i < 2 }),
    );
    expect(alignBoard(source, app).changes).toEqual([]);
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

  it("gives the page's object its catalogue name when a sheet covers it in the app", () => {
    const source = board(
      `<h1 class="mob-topbar-title" data-piece="topbar-title">Amérique du Nord</h1><span>NGC7000</span><span>Alt. max</span>`,
    );
    const app = [
      piece('topbar-title:1', ['Tourbillon'], { record: 'M51' }),
      { ...piece('screen', []), leaves: [] },
    ];
    expect(alignBoard(source, app).source).toContain('<span>M51</span><span>Alt. max</span>');
    // Shown in the app among other texts than the board's: that name.
    const form = [
      { ...app[0], record: null },
      { ...app[1], leaves: ['M13', 'Nom', 'Type'] },
    ];
    expect(alignBoard(source, form).source).toContain('<span>M13</span><span>Alt. max</span>');
    // A name of its own, no catalogue's: the board's text stays.
    const region = [{ ...app[0], record: 'region-1' }, app[1]];
    expect(alignBoard(source, region).source).toContain('<span>NGC7000</span>');
  });

  it('gives the map the figures set over it (the date being set), not its drawing', () => {
    const source = board(
      `<div data-piece="map"><p>Carte du ciel</p><div><button class="mob-icon-btn" data-piece="icon-button" data-key="up">9</button><span>2026</span><span>-</span><span>10</span></div></div>`,
    );
    const app = [piece('map:map', ['2026', '11']), piece('icon-button:up', ['9'])];
    const { source: out } = alignBoard(source, app);
    expect(out).toContain('<span>2026</span><span>-</span><span>11</span>');
    expect(out).toContain('Carte du ciel');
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

  it("keeps a menu's row the app lacks, a progress bar's name, and the times of a running clock", () => {
    const row = (key: string, title: string) =>
      `<div class="mob-row" data-piece="row"${key && ` data-key="${key}"`}><span class="mob-row-title">${title}</span></div>`;
    const source = board(
      row('settings.about', 'À propos') +
        row('', "Connexion à l'ordinateur") +
        '<div data-piece="progress-row" data-key="dso.other"><span>Nébuleuses larges</span><span>22 / 22</span></div>' +
        '<div data-piece="fact" data-key="goto.utc"><span>Heure UTC</span><span>20:34:07</span></div>',
    );
    const { source: out } = alignBoard(
      source,
      [
        piece('row:settings.about', ['À propos']),
        piece('progress-row:dso.other', ['Autres', '3 / 35']),
        piece('fact:goto.utc', ['Heure UTC', '20:43:41']),
      ],
      { live: true },
    );
    expect(out).toContain("Connexion à l'ordinateur");
    expect(out).toContain('Nébuleuses larges</span><span>3 / 35');
    expect(out).toContain('20:34:07');
  });

  it('never greys out a button, nor gives one back: the state the board draws', () => {
    const source = board(
      `<button class="mob-btn" data-piece="button" data-key="save"><span>Enregistrer</span></button>` +
        `<button class="mob-btn" data-piece="button" data-key="go" disabled><span>Aller</span></button>`,
    );
    const app = [
      piece('button:save', ['Enregistrer'], { off: true }),
      piece('button:go', ['Aller'], { off: false }),
    ];
    const { source: out, changes, problems } = alignBoard(source, app);
    expect(out).toBe(source);
    expect(changes).toEqual([]);
    expect(problems).toHaveLength(2);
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

  it('draws a whole list from its top, though the app shows it scrolled', () => {
    const item = (name: string, rank: number) =>
      `<div class="mob-row" data-piece="check-row" data-record="${rank}"><span class="mob-row-title">${name}</span></div>`;
    const row = (name: string, rank: number, seen = {}) =>
      piece(`check-row:${rank}`, [name], { record: `setup-${rank}`, ...seen });
    const away = { out: true, scrolled: true };
    const app = [row('Newton 200', 1, away), row('EdgeHD 8', 2), row('Lunette 80ED', 3)];
    const whole = board(
      item('Équipement 1', 1) + item('Équipement 2', 2) + item('Équipement 3', 3),
    );
    const { source: out } = alignBoard(whole, app);
    expect(out.match(/(?<=row-title">)[^<]+/g)).toEqual(['Newton 200', 'EdgeHD 8', 'Lunette 80ED']);
    // Fewer rows than the app has: the board draws the ones in sight.
    const part = alignBoard(board(item('Équipement 1', 1) + item('Équipement 2', 2)), app);
    expect(part.source).not.toContain('Newton 200');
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

  it("counts the rows a sheet covers: the board's first row is the app's first", () => {
    const item = (place: number, name: string) =>
      `<div class="mob-row" data-piece="row" data-record="${place}"><span class="mob-row-title">${name}</span></div>`;
    const app = [
      piece('row:1', ['Albireo'], { record: 'star:95947', out: true, scrolled: false }),
      piece('row:2', ['M106'], { record: 'M106' }),
      piece('row:3', ['M51'], { record: 'M51', out: true, scrolled: false }),
    ];
    const { source: out } = alignBoard(board(item(1, 'M57') + item(2, 'M27')), app);
    expect(out.indexOf('Albireo')).toBeGreaterThan(0);
    expect(out.indexOf('Albireo')).toBeLessThan(out.indexOf('M106'));
    expect(out).not.toContain('M51');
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
        `<button class="mob-btn mob-btn--field" data-piece="button" data-key="type"><span>Paramètres</span></button>` +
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
  it('keeps the words of a line drawn another way, though it has as many as the app, its total the app has', () => {
    const drawn =
      `<div class="mob-integration" data-piece="line"><label>Filtre</label><input data-piece="field" data-key="filter">` +
      `<span>s</span><span>= 2h00</span></div>`;
    const app = [
      piece('line:mob-integration-1', ['s', '= 3h00', 'Filtres']),
      piece('line:mob-integration-1 / badge:Ha', ['Ha'], { record: 'Ha' }),
    ];
    const { source: out } = alignBoard(board(drawn), app);
    expect(out).toContain('<label>Filtre</label>');
    // The total goes with the line's fields, which take the app's values; the rest is drawn another way.
    expect(out).toContain('<span>s</span><span>= 3h00</span>');
  });
  it('copies a plain entry, never the one lifted over the list, and names each drag handle after its row', () => {
    const entry = (name: string, more = '') =>
      `<div class="mob-entry${more}><button class="mob-drag" aria-label="Déplacer ${name}" data-piece="drag-handle" data-record="${name}"></button>` +
      `<div class="mob-row" data-piece="row" data-record="${name}"><span>${name}</span></div></div>`;
    const { source } = alignBoard(
      board(entry('a.jpg', '"') + entry('b.jpg', ' mob-entry--lifted" style="top:166px"')),
      ['M1', 'M2', 'M3'].map((n) => piece(`row:${n}`, [n], { record: n })),
    );
    expect(source.match(/mob-entry--lifted" style="top:166px"/g)).toHaveLength(1);
    expect(source.match(/<div class="mob-entry"><button/g)).toHaveLength(2);
    expect(source.match(/aria-label="Déplacer M\d"/g)).toHaveLength(3);
  });

  it("gives exposures the board writes in one text the app's figures, only for the same filters", () => {
    const fact = (text: string) =>
      board(
        `<div data-piece="fact" data-key="integ"><span>Intégration</span><span>${text}</span></div>`,
      );
    const app = [
      piece('fact:integ', ['Intégration', '60 × 180 s', '20 × 240 s']),
      piece('fact:integ / badge:1', ['Ha'], { record: 'Ha' }),
      piece('fact:integ / badge:2', ['OIII'], { record: 'OIII' }),
    ];
    expect(alignBoard(fact('Ha 40 × 300 s · OIII 32 × 300 s'), app).source).toContain(
      '<span>Ha 60 × 180 s · OIII 20 × 240 s</span>',
    );
    expect(alignBoard(fact('L 40 × 300 s · OIII 32 × 300 s'), app).source).toContain(
      '<span>L 40 × 300 s · OIII 32 × 300 s</span>',
    );
  });

  it('moves the warning of a row with the line it is alone in, to the same place in the row', () => {
    const badge =
      '<span class="badges"><b data-piece="badge" data-key="plan.past" data-value="warn">Date passée</b></span>';
    const row = (name: string, more = '') =>
      `<button data-piece="row" data-record="${name}"><span class="body"><span class="title">${name}</span>${more}` +
      `<span class="sub">sous ${name}</span></span><i class="chevron"></i></button>`;
    const app = ['A', 'B'].map((n) => piece(`row:${n}`, [n, `sous ${n}`], { record: n }));
    app.push(piece('row:B / badge:plan.past=warn', ['Date passée'], { value: 'warn' }));
    const { source } = alignBoard(board(row('A', badge) + row('B')), app);
    expect(source).toContain(row('A') + row('B', badge));
  });

  it('empties the value of a button and the count beside a field the app shows none of', () => {
    const drawn =
      `<section data-piece="sheet" data-key="window"><h2>Fenêtre</h2>` +
      `<button data-piece="button" data-key="filter" aria-label="Filtre : Ha"><span>Filtre</span><span class="mob-btn-value">Ha</span></button>` +
      `<label>Pose</label><span class="mob-input-row-derived">57</span><span aria-hidden="true">×</span><span>s</span></section>`;
    const sheet = (leaves: string[], button: string[]) => [
      piece('sheet:window', leaves),
      piece('sheet:window / button:filter', button),
    ];
    const { source } = alignBoard(board(drawn), sheet(['Fenêtre', 'Pose', 's'], ['Filtre']));
    expect(source).toContain(
      'aria-label="Filtre"><span>Filtre</span><span class="mob-btn-value"></span>',
    );
    expect(source).toContain(
      '<span class="mob-input-row-derived"></span><span aria-hidden="true"></span><span>s</span>',
    );
    // With a count and a value in the app: the app's.
    const kept = alignBoard(
      board(drawn),
      sheet(['Fenêtre', 'Pose', '12', 's'], ['Filtre', 'L']),
    ).source;
    expect(kept).toContain('<span class="mob-btn-value">L</span>');
    expect(kept).toContain('<span class="mob-input-row-derived">12</span>');
  });

  it('ends a sentence where the app ends it, the names this data has not gone', () => {
    const drawn = `<p data-piece="helper" data-key="sky">Le ciel de <b>Jardin</b> : tout <b>Haie au nord</b></p>`;
    const { source } = alignBoard(board(drawn), [
      piece('helper:sky', ['Le ciel de', 'Jardin', ': tout']),
    ]);
    expect(source).toMatch(/<b>Jardin<\/b> : tout\s*<\/p>/);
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

describe('alignBoard on a desktop board', () => {
  const frame = (n: number, name: string, status: string) =>
    `<div class="fov-popup-setup-row" data-piece="frame-row" data-record="${n}"><div class="flex-1"><span>${name}</span>` +
    `${status && `<span class="status">${status}</span>`}</div></div>`;
  const card = (n: number, title: string) =>
    `<div class="target-card" data-piece="target-card" data-record="${n}"><div class="target-card-title">${title}</div></div>`;

  it("gives the frames list the app's frames, a card its title drawn as the board's other cards, and leaves a folded plan", () => {
    const { source } = alignBoard(
      board(
        frame(1, 'Nébuleuse de Mairan', 'Angle 0°') +
          frame(2, 'Pléiades', '') +
          frame(3, 'Orion · Mosaïque', '4×9') +
          '<details class="plan"><summary>Nuit passée</summary><div>' +
          card(9, 'NGC6888') +
          '</div></details>' +
          card(1, 'NGC6997') +
          card(
            2,
            '<span>Galaxie d’Andromède</span><span class="target-card-catalog-id"> M31</span>',
          ),
      ),
      [
        piece('frame-row:1', ['Nébuleuse d’Orion'], { record: '1' }),
        piece('frame-row:2', ['Pléiades'], { record: '2' }),
        piece('target-card:1', ['Nébuleuse de l’Amérique du Nord', 'NGC7000'], { record: '1' }),
        piece('target-card:2', ['Galaxie d’Andromède', 'M31'], { record: '2' }),
      ],
      { canvas: 'desktop' },
    );
    expect(source).toContain('<span>Nébuleuse d’Orion</span></div></div>');
    expect(source).not.toContain('Angle 0°');
    expect(source).not.toContain('Mosaïque');
    expect(source).toContain(
      '<div class="target-card-title"><span>Nébuleuse de l’Amérique du Nord</span><span class="target-card-catalog-id"> NGC7000</span></div>',
    );
    // What the closed fold hides is out of sight, as in the app: left as it is.
    expect(source).toContain('NGC6888');
  });
});
