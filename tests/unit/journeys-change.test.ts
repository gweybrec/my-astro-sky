import { describe, expect, it } from 'vitest';
import {
  boardBefore,
  canTell,
  changesOf,
  faultOf,
  grouped,
  newFaults,
  ofNewPieces,
  seenTwice,
  unfollowed,
  withoutMoves,
} from '../journeys/lib/change.mjs';
import { companions, counterparts, declaredIn, oneAppOnly } from '../journeys/lib/kin.mjs';
import { pathsThrough } from '../journeys/lib/record.mjs';

const piece = (path: string, more: Record<string, unknown> = {}) => {
  const box = { x: 0, y: 0, w: 100, h: 48, ...((more.box as object) ?? {}) };
  return {
    path,
    kind: path.split(' / ').at(-1)!.split(':')[0],
    text: '',
    out: false,
    cut: false,
    paint: { fills: ['red'] },
    styles: [],
    ...more,
    box,
  };
};
const everywhere = () => true;

describe('what a change did to a screen', () => {
  it('says nothing of two readings of one screen', () => {
    const screen = [piece('button:a'), piece('row:1', { text: 'M31' })];
    expect(changesOf(screen, structuredClone(screen))).toEqual([]);
  });

  it('tells a size, a place, words, a colour, what is added and removed', () => {
    const before = [piece('button:a', { text: 'Ok' }), piece('button:b'), piece('button:c')];
    const after = [
      piece('button:a', { text: 'Fermer', box: { h: 32 } }),
      piece('button:b', { box: { y: 16 }, paint: { fills: ['blue'] } }),
      piece('button:d'),
    ];
    expect(changesOf(before, after).map((c) => `${c.name} ${c.what}`)).toEqual([
      'button:c removed',
      'button:a height',
      'button:a words',
      'button:b top',
      'button:b fill',
      'button:d added',
    ]);
  });

  it('measures nothing of a piece out of sight, nor of the whole screen, which has no box', () => {
    const hidden = { out: true };
    expect(
      changesOf(
        [piece('button:a', hidden), { ...piece('screen'), box: undefined }],
        [piece('button:a', { ...hidden, box: { h: 32 } }), { ...piece('screen'), box: undefined }],
      ),
    ).toEqual([]);
  });

  it('leaves out what the build date alone pushed', () => {
    const at = (date: string, x: number) => [
      piece('row:date', { text: `Version du ${date}` }),
      piece('label:next', { box: { x } }),
    ];
    const [a, b] = [at('2026-12-20T10:11:12.123Z', 10), at('2026-12-20T19:00:01.456Z', 14)];
    expect(changesOf(a, b)).toEqual([]);
    b.push(piece('button:new'));
    expect(changesOf(a, b)).not.toEqual([]);
  });

  it('takes the last hundredth of a fade for its end', () => {
    const at = (opacity: number) => [
      piece('toast', { styles: [{ font: 'a', color: 'red', opacity }] }),
    ];
    expect(changesOf(at(0.99), at(1))).toEqual([]);
    expect(changesOf(at(0.5), at(1))).toHaveLength(1);
  });

  it('tells each thing once with its screens', () => {
    const changes = changesOf([piece('button:a')], [piece('button:a', { box: { h: 32 } })]);
    const [line, ...others] = grouped(
      new Map([
        ['one', changes],
        ['two', changes],
      ]),
    );
    expect(line.text).toBe('button: height 48 → 32');
    expect([...line.ids]).toEqual(['one', 'two']);
    expect(others).toEqual([]);
  });
});

describe('whether the board did the same', () => {
  const height = (from: number, to: number) =>
    changesOf([piece('button:a', { box: { h: from } })], [piece('button:a', { box: { h: to } })]);

  it('is silent when both changed as much, whatever already differed', () => {
    expect(unfollowed(height(48, 32), height(50, 34), everywhere)).toEqual([]);
  });

  it('is silent when both end the same', () => {
    expect(unfollowed(height(48, 32), height(44, 32), everywhere)).toEqual([]);
  });

  it('tells what one side did alone, and what was done otherwise', () => {
    const how = (app: unknown[], board: unknown[]) =>
      unfollowed(app, board, everywhere).map((c) => c.how);
    expect(how(height(48, 32), [])).toEqual(['not on the board']);
    expect(how([], height(48, 32))).toEqual(['not in the app']);
    expect(how(height(48, 32), height(48, 40))).toEqual(['otherwise']);
  });

  it('asks nothing of a piece the other side never had', () => {
    expect(unfollowed(height(48, 32), [], () => false)).toEqual([]);
  });

  it('leaves out the places when something else changed', () => {
    const top = { what: 'top' };
    expect(withoutMoves([top], [top], [{ what: 'height' }])).toEqual([]);
    expect(withoutMoves([top], [top], [])).toEqual([top]);
  });

  it('measures only what is in sight on both sides', () => {
    const tell = canTell([
      piece('button:a'),
      piece('button:b', { out: true }),
      piece('button:c', { cut: true }),
    ]);
    expect(['a', 'b', 'c', 'd'].map((k) => tell(`button:${k}`, 'height'))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(tell('button:b', 'fill')).toBe(true);
  });

  it('keeps, of the differences, those of a piece added to both', () => {
    const added = changesOf([], [piece('button:new')]);
    const differences = [
      { kind: 'gap', a: { path: 'button:new' }, b: null },
      { kind: 'gap', a: { path: 'button:old' }, b: null },
      { kind: 'data', a: { path: 'button:new' }, b: null },
    ];
    expect(ofNewPieces(differences, added, added)).toEqual([differences[0]]);
    expect(ofNewPieces(differences, added, [])).toEqual([]);
  });
});

describe('the board a screen had before', () => {
  const boards = new Map([
    ['Plan', 'the old plan'],
    ['Gallery', 'the gallery'],
  ]);

  it('is the one its state named then, when the change gives it another board', () => {
    expect(boardBefore(boards, { title: 'Plan' }, { title: 'Plan, programme' })).toBe(
      'the old plan',
    );
  });

  it('is the one it names now, for a new screen or a board drawn since', () => {
    expect(boardBefore(boards, undefined, { title: 'Gallery' })).toBe('the gallery');
    expect(boardBefore(boards, { title: 'Nothing' }, { title: 'Gallery' })).toBe('the gallery');
    expect(boardBefore(boards, undefined, { title: 'New' })).toBeUndefined();
  });
});

describe('a second look', () => {
  it('keeps what is seen twice alike, not a clock', () => {
    const height = { path: 'a', what: 'height', from: 48, to: 32 };
    const clock = (to: string) => ({ path: 'b', what: 'words', from: '20:30', to });
    expect(seenTwice([height, clock('20:31')], [height, clock('20:32')])).toEqual([height]);
  });
});

describe('new faults', () => {
  it('names a height once for all the pieces of a kind', () => {
    const at = (name: string) => faultOf({ fault: 'answers to a finger on 31 px', name, text: '' });
    expect(at('button:modal.cancel')).toBe('button: too low for a finger');
    expect(at('button:modal.cancel')).toBe(at('button:live.start'));
  });

  it('leaves out those the screen had, and tells each once', () => {
    const cut = { fault: 'text cut', name: 'row', text: 'M31' };
    const over = { fault: 'one over the other', name: 'a + b', text: '' };
    expect(newFaults([cut], [cut, over, { ...over }])).toEqual([over]);
  });
});

describe('a control too low for a finger', () => {
  const at = (px: number) => [
    { fault: `answers to a finger on ${px} px`, name: 'button', text: '' },
  ];

  it('is told when it was not, or when it is lower still', () => {
    expect(newFaults([], at(32))).toHaveLength(1);
    expect(newFaults(at(40), at(32))).toHaveLength(1);
    expect(newFaults(at(32), at(31))).toEqual([]);
    expect(newFaults(at(32), at(40))).toEqual([]);
  });
});

describe('what a change adds, and where it may be missing', () => {
  const types = (more = '') => `export interface Photo {\n  quarterTurns?: number;\n${more}}\n`;
  const uses = (name: string) => `const a = photo.${name};\n`;
  const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];
  const before = new Map([
    ['packages/core/src/types.ts', types()],
    ...files.map((f) => [f, uses('quarterTurns')] as [string, string]),
  ]);
  const after = (handled: string[]) =>
    new Map([
      ['packages/core/src/types.ts', types('  mirrored?: boolean;\n')],
      ...files.map(
        (f) =>
          [f, uses('quarterTurns') + (handled.includes(f) ? uses('mirrored') : '')] as [
            string,
            string,
          ],
      ),
    ]);

  it('reads the fields, methods and columns a file declares', () => {
    expect([
      ...declaredIn(
        '  quarterTurns?: number;\n  turnPhoto(id: string): void;\n  quarter_turns INTEGER,\n',
      ),
    ]).toEqual(['quarterTurns', 'turnPhoto']);
  });

  it('names the files that handle what it goes with, not it', () => {
    const [found] = companions(before, after(['a.ts', 'b.ts', 'c.ts']));
    expect(found).toMatchObject({ name: 'mirrored', beside: 'quarterTurns', missing: ['d.ts'] });
  });

  it('takes what it goes with from the one who knows', () => {
    const like = new Map([['mirrored', 'quarterTurns']]);
    expect(companions(before, after([]), like)[0].missing).toEqual(files);
  });

  it('knows a file by a name made from the thing', () => {
    const more = new Map([...after(['a.ts']), ['e.ts', uses('quarterTurnsOf')]]);
    const like = new Map([['mirrored', 'quarterTurns']]);
    expect(companions(before, more, like)[0].missing).toContain('e.ts');
  });

  it('is not fooled by a file that had the word already, for something else', () => {
    const word = uses('quarterTurns') + uses('mirrored');
    const [was, is] = [before, after(['a.ts'])].map((m) => new Map([...m, ['exif.ts', word]]));
    const like = new Map([['mirrored', 'quarterTurns']]);
    expect(companions(was, is, like)[0].missing).toContain('exif.ts');
  });

  it('finds nothing to say of a change that adds nothing', () => {
    expect(companions(before, before)).toEqual([]);
  });

  it('tells a new text one app alone shows', () => {
    const used = { desktop: new Set(['a', 'b']), phone: new Set(['b']) };
    expect(oneAppOnly(['a', 'b', 'c'], used)).toEqual([
      { key: 'a', app: 'desktop', other: 'phone' },
    ]);
  });
});

describe('the same part in the other app', () => {
  const list = ['obs.title', 'obs.add'];

  it('is the file naming the most of the same rare texts', () => {
    const found = counterparts({
      desktop: new Map([
        ['src/Dialog.vue', new Set([...list, 'modal.cancel'])],
        ['src/one-text.ts', new Set(['obs.title'])],
      ]),
      phone: new Map([['apps/Page.vue', new Set(list)]]),
    });
    expect(found.get('apps/Page.vue')).toEqual({ file: 'src/Dialog.vue', shared: list });
    expect(found.get('src/Dialog.vue').file).toBe('apps/Page.vue');
  });

  it('is not guessed from texts shown everywhere', () => {
    const files = ['a', 'b', 'c', 'd'].map((f) => [f, new Set(list)] as [string, Set<string>]);
    expect(
      counterparts({ desktop: new Map(files), phone: new Map([['p', new Set(list)]]) }).size,
    ).toBe(0);
  });
});

describe('the paths through the screens', () => {
  const states = [
    { id: 'main', scenario: 's', steps: [] },
    { id: 'list', from: 'main', scenario: 's', steps: [{ click: 'Liste' }] },
    { id: 'sheet', from: 'list', scenario: 's', steps: [{ click: 'Ouvrir' }] },
    { id: 'tip', from: 'main', scenario: 's', steps: [{ hover: 'Liste' }] },
    { id: 'after-tip', from: 'tip', scenario: 's', steps: [{ click: 'Liste' }] },
    { id: 'empty', scenario: 'other', steps: [] },
  ];
  const byId = new Map(states.map((s) => [s.id, s]));
  const chain = (s: { id: string }) => {
    const list = [];
    for (let at: any = s; at; at = byId.get(at.from)) list.unshift(at);
    return list;
  };

  it('goes through every screen once, along shared ways, a hover only at the end', () => {
    const paths = pathsThrough(states, chain).map((p: { id: string }[]) => p.map((s) => s.id));
    expect(paths.flat().sort()).toEqual([...byId.keys()].sort());
    expect(paths).toContainEqual(['main', 'list', 'sheet']);
    expect(paths.find((p: string[]) => p.includes('tip'))!.at(-1)).toBe('tip');
  });
});
