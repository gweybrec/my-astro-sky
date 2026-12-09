import { describe, expect, it } from 'vitest';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A screen draws with the design system's classes, its tokens and the shared components: a pixel value written in a
// page's own styles (its style block, an inline style, a style built in its code) is a look of its own the boards do not
// share, and the comparison with the boards cannot trace it to a token. Every property counts here, borders and
// background sizes too (`scripts/check-no-nudges.mjs` covers offsets and sizes in the whole app). `0px` is no length;
// comments are not styles.
const root = join(__dirname, '..');
const pages = globSync('src/pages/**/*.vue', { cwd: root }).map((f) => f.replace(/\\/g, '/'));

const PIXELS = /(?<![\w.-])(\d*\.?\d+)px(?![\w-])/g;

/** The pixel values of a page's text, comments left out: `line: text` for each, `0px` aside. */
function pixelsOf(text: string): string[] {
  const clean = text
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(
      /(^|[^:'"`\\])\/\/.*$/gm,
      (m, lead: string) => lead + ' '.repeat(m.length - lead.length),
    );
  return clean
    .split(/\r?\n/)
    .flatMap((line, i) =>
      [...line.matchAll(PIXELS)]
        .filter((m) => Number(m[1]) !== 0)
        .map((m) => `${i + 1}: ${m[0]} in « ${line.trim()} »`),
    );
}

/**
 * The pixel values already in the pages, each to be decided with its mockup (a token, a named variable, or the value
 * kept): file, a text of the line that holds it, and the value. Nothing may be added here without that decision.
 */
const TO_DECIDE: { file: string; line: string; value: string }[] = [
  // The components page (development builds only): the height of the demo box of a scrolling list.
  { file: 'src/pages/DevComponentsPage.vue', line: '--demo-height: 240px', value: '240px' },
  { file: 'src/pages/gallery/SolveHint.vue', line: 'border: 1px solid', value: '1px' },
  // The magnifier's ring and its cross hair.
  { file: 'src/pages/IdentifyStarsPage.vue', line: "- 2px'", value: '2px' },
  { file: 'src/pages/IdentifyStarsPage.vue', line: 'center / 1px 100%', value: '1px' },
  { file: 'src/pages/IdentifyStarsPage.vue', line: 'center / 100% 1px', value: '1px' },
  { file: 'src/pages/sky/SkyTimeBar.vue', line: 'border: 1px solid', value: '1px' },
  { file: 'src/pages/StatisticsCatalogPage.vue', line: 'border-bottom: 1px solid', value: '1px' },
];

describe('pixel values in the pages', () => {
  it('found the pages', () => {
    expect(pages).toContain('src/pages/TargetsPage.vue');
    expect(pages).toContain('src/pages/sky/SkyTimeBar.vue');
  });

  it('finds a pixel value in a style, a binding and code, never in a comment or as 0px', () => {
    const page = [
      '<template><div style="margin-top: 4px" :style="{ width: `12px` }" /></template>',
      '<!-- 30px in a comment -->',
      '<script>const gap = "calc(1rem - 2px)"; // 8px in a comment',
      '/* 9px */ const none = "0px";</script>',
      '<style>.a { border: 1px solid; }</style>',
    ].join('\n');
    expect(pixelsOf(page).map((p) => p.split(' in ')[0])).toEqual([
      '1: 4px',
      '1: 12px',
      '3: 2px',
      '5: 1px',
    ]);
  });

  it.each(pages)('%s writes no pixel value of its own', (file) => {
    const found = pixelsOf(readFileSync(join(root, file), 'utf8')).filter(
      (p) =>
        !TO_DECIDE.some(
          (d) => d.file === file && p.includes(d.line) && p.split(' in ')[0].endsWith(d.value),
        ),
    );
    expect(found).toEqual([]);
  });

  it('lists no value that is gone from its page', () => {
    const gone = TO_DECIDE.filter((d) => {
      const text = readFileSync(join(root, d.file), 'utf8');
      return !pixelsOf(text).some(
        (p) => p.includes(d.line) && p.split(' in ')[0].endsWith(d.value),
      );
    });
    expect(gone).toEqual([]);
  });
});
