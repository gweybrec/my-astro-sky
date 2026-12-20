import { describe, expect, it } from 'vitest';
import {
  createStyles,
  namesIn,
  namesOf,
  reordered,
  rulesOf,
  selectorsOf,
  unoRules,
} from '../journeys/lib/styles.mjs';

const keys = (text: string) => rulesOf(text).map((r: { key: string }) => r.key);

describe('the rules of a style text', () => {
  it('one per selector, in the conditions around them', () => {
    expect(
      keys(`/* a */ .a, .b > c { x: y } @media (orientation: landscape) { .d { x: "}" } }`),
    ).toEqual(['.a', '.b > c', '@media (orientation: landscape) .d']);
    expect(rulesOf('@media (orientation: landscape) { .d { x: y } }')[0].way).toBe('landscape');
    expect(keys('.a { x: y; &:hover { z: t } .b { u: v } }')).toEqual(['.a:hover', '.a .b', '.a']);
    expect(selectorsOf(':is(.a, .b) .c, .d')).toEqual(['.a .c', '.b .c', '.d']);
  });

  it('what a selector names, without what it excludes nor its states', () => {
    expect(namesOf('ion-item.mob-row:not(.x)::part(native) > [data-a="1"]:first-child')).toEqual([
      'data-a',
      'mob-row',
      '<ion-item',
    ]);
    expect(namesOf('.p:has( > .q:first-child )')).toEqual(['p', 'q']);
  });

  it('whether two versions put the same rules in another order', () => {
    const [a, b, c] = ['.a{x:y}.b{x:y}', '.b{x:y}.a{x:y}', '.a{x:y}.n{x:y}.b{x:z}'].map(rulesOf);
    expect(reordered(a, b)).toBe(true);
    expect(reordered(a, c)).toBe(false);
  });

  it("UnoCSS's own classes as rules, the rest of its settings as one on the whole page", () => {
    const text = `export default {\n  theme: { a: 'b' },\n  shortcuts: {\n    // why\n    'btn-a': 'p-1',\n    btn: [\n      'm-1',\n    ].join(' '),\n  },\n};`;
    const rules = rulesOf(unoRules(text));
    expect(rules.map((r: { key: string }) => r.key)).toEqual([':root', '.btn-a', '.btn']);
    expect(rules[0].root).toBe(true);
  });
});

describe('where a rule is shown', () => {
  const sources: Record<string, string> = {
    'a.css': `.tag--new .in { x: var(--p) } .ghost { x: y } :root { --p: var(--q); --q: 1; --r: 2 } .in { animation: spin 1s } @keyframes spin { to { x: y } }`,
    'A.vue':
      '<template><i :class="`tag--${kind}`" /><MyPart /></template><style scoped>.s { x: y }</style>',
    'B.vue': `<template><i class="in" /></template>`,
  };
  const styles = createStyles({ files: Object.keys(sources), read: (f: string) => sources[f] });
  const shown = (...files: string[]) => [...styles.shown(new Set(files)).keys()].sort();

  it('where every name is written, a name made of parts included', () => {
    expect(namesIn(sources['A.vue'])).toMatchObject({ starts: ['tag--'] });
    expect(namesIn(sources['A.vue']).words.has('<my-part')).toBe(true);
    expect(shown('A.vue', 'B.vue')).toEqual(
      expect.arrayContaining(['.tag--new .in (a.css)', '--p (a.css)', '--q (a.css)', '.s (A.vue)']),
    );
    expect(shown('B.vue')).toEqual(['.ghost (a.css)', '.in (a.css)', '@keyframes spin (a.css)']);
  });

  it('tells the rules whose names no source writes', () => {
    expect([...styles.untold]).toEqual(['.ghost (a.css)']);
  });
});
