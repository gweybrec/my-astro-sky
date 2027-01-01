import { describe, expect, it } from 'vitest';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Both apps draw their buttons with one stylesheet, packages/core/src/buttons.css. A rule elsewhere may place a button
// (its margin, its width, its corner of the map), never give it another look: that is how the apps came to have a
// different button on each screen.
const root = join(__dirname, '../..');
const read = (file: string) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');

const BUTTONS =
  /\.(?:btn-(?:cancel|action|confirm|danger|icon)|btn--compact|display-controls-btn|mob-btn|mob-icon-btn)(?![a-zA-Z0-9]|-(?!-))/;
// A field that opens a list: the phone draws it with a button, it looks like the other fields.
const FIELD = /\.mob-btn--field/;
const LOOK =
  /^(?:background(?:-color)?|border(?:-(?:color|radius|width|style))?|box-shadow|color|font(?:-(?:size|weight|family))?|height|min-height|line-height|opacity)$/;

function rulesOf(css: string): { selector: string; look: string[] }[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    look: body
      .split(';')
      .map((line) => line.split(':')[0].trim())
      .filter((name) => LOOK.test(name)),
  }));
}

/** The selectors whose own element (the last of the selector) is a button and that change its look. */
function restyled(css: string): string[] {
  return rulesOf(css).flatMap(({ selector, look }) =>
    look.length === 0
      ? []
      : selector
          .split(/,(?![^(]*\))/)
          .map((one) => one.trim())
          .filter((one) => {
            // What it leaves out (`:not(…)`, one level of parentheses inside) is not what it is on.
            const on = one.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
            const last = on.split(/[\s>+~]+(?![^(]*\))/).pop()!;
            return BUTTONS.test(last) && !FIELD.test(last);
          })
          .map((one) => `${one} { ${look.join(', ')} }`),
  );
}

// The states only the phone has: an icon button with no ground in a row, one held for its name, one whose menu is open.
const PHONE_STATES = [
  '.mob-row .mob-icon-btn:not(:active, .mob-icon-btn--pressed, .mob-icon-btn--held) { background }',
  ".mob-icon-btn[aria-expanded='true'] { background }",
  '.mob-icon-btn--held { background }',
  '.mob-icon-btn.mob-back-btn:not(.mob-icon-btn--float) { background }',
];

// phone-components.css is left out: it carries the shared look over to Ionic's own elements (ion-button, ion-alert).
const sheets = [
  ...globSync('src/**/*.{css,vue}', { cwd: root }),
  ...globSync('apps/mobile/src/**/*.{css,vue}', { cwd: root }),
]
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !file.endsWith('/phone-components.css'));

describe('the buttons of both apps', () => {
  it('sees a button given a look of its own, and not one only placed', () => {
    expect(restyled('.x .btn-action { height: 20px; }')).toHaveLength(1);
    expect(restyled('.btn-icon--row:hover { color: red; }')).toHaveLength(1);
    expect(restyled('.x .btn-action { margin-left: auto; }')).toEqual([]);
    expect(restyled('.btn-cancel .label { color: red; }')).toEqual([]);
    expect(restyled('.row svg:not(:where(.mob-icon-btn svg)) { height: 24px; }')).toEqual([]);
    expect(restyled('.row .mob-icon-btn:not(:active) { height: 24px; }')).toHaveLength(1);
  });

  it.each(sheets)('%s gives no button a look of its own', (file) => {
    const text = read(file);
    const css = file.endsWith('.vue')
      ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
      : text;
    expect(restyled(css).filter((one) => !PHONE_STATES.includes(one))).toEqual([]);
  });

  it('no UnoCSS shortcut is a button', () => {
    expect(
      read('uno.config.ts').match(/^\s*'?(?:btn-|display-controls-btn)[a-z-]*'?\s*:/gm),
    ).toBeNull();
  });

  it('every button class the desktop uses is in the shared stylesheet', () => {
    const shared = read('packages/core/src/buttons.css');
    const used = new Set(
      globSync('src/**/*.{ts,vue}', { cwd: root }).flatMap(
        (file) => read(file).match(/(?<![\w-])btn-(?:-?[a-z]+)+(?![\w-])/g) ?? [],
      ),
    );
    // Not looks: what the code finds a button by, and the spinner of a button at work.
    const MARKERS = ['btn-gear', 'btn-open-gallery', 'btn-busy'];
    expect(
      [...used].filter((name) => !MARKERS.includes(name) && !shared.includes(`.${name}`)),
    ).toEqual([]);
  });
});
