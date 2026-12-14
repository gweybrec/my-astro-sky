/* global window, document -- used inside the page (locator.evaluate, waitForFunction) */
// Plays the steps of a journey on a page, the way a user acts: controls are found by what the screen shows (their
// role and name: label, tooltip, text), never by a CSS class, so that a step reads like the user's action.
//
// A step is one of:
//   { click: 'Paramètres' }                 a button (or tab, link, menu item…) by its name or tooltip; exact unless `/…/`
//   { click: { role: 'checkbox', name: 'Afficher les photos' } }
//   { click: { role: 'radio', name: 'Remplacer', group: 'EdgeHD 8' } }   the choice of that group of radio buttons
//   { click: { text: 'M42' } }              the first visible element with that text
//   { click: { title: 'Recentrer sur cet objet' } }   a clickable element that is not a button, by its tooltip
//   { click: { near: 'Jardin, Strasbourg', name: 'Modifier' } }   a control inside the row holding that text
//   { click: { selector: '.mob-photo-stage' }, at: [0.3, 0.5] }   that point of it (fractions of its box)
//   { clickMap: [0.5, 0.45] }               a point of the sky map, as fractions of its width and height
//                                           (`{ portrait, landscape }` when it differs with the phone held sideways)
//   { hoverMap: [0.5, 0.45] }               the mouse over a point of the sky map (its tooltips)
//   { dragMap: [[0.3, 0.3], [0.6, 0.3], [0.5, 0.6]] }   a stroke on the map, mouse held down (drawing a region)
//   { hover: … }                            as click, without clicking
//   { scrollTo: { text: 'Effacer les filtres' } }    scrolls a control into view (even a greyed-out one);
//                                           with `center: true`, to the middle of its list
//   { scrollTop: true }                     the shown page scrolled back to its top
//   { dblclick: { selector: '.mob-photo-stage' } }   a double tap (the phone's photo zoom)
//   { drag: { selector: '.mob-photo-stage' }, by: [-150, 0] }   pressed at the middle of a control (or `at`) and
//                                           moved by [dx, dy] px; `hold: true` keeps it pressed (a swipe caught half-way)
//   { sheetStop: 2 }                        the open phone sheet put at that stop (Ionic's breakpoints, 0 closed), where
//                                           a finger's pull leaves it; a pull by mouse lands by its speed, not always
//                                           there. A stop the sheet does not have (landscape: it holds the room) leaves it
//   { fill: { label: 'Nom', text: 'Mon site' } }   a field by its label or placeholder
//   { select: { label: 'Style de tracé', option: 'Stellarium' } }
//   { press: 'Escape' }
//   { type: 'M13' }                         typed into the field that has the focus
//   { settle: true }                        waits until nothing moves (a phone page sliding in after a tap)
//   { slow: '**/api/export**', ms: 4000 }   from now on, the page's calls to that address wait that long first (a
//                                           progress state that would be over at once on the scenario's small data)
//   { files: 'Ajouter des photos', generate: [{ name: 'm13.jpg', width: 800, height: 600 }] }
//                                           clicks the control and gives the files to the page's file chooser
//   { files: 'Restaurer une sauvegarde', prepared: 'backup' }   a file the scenario wrote when seeding (`files`)
//                                           (or named in `generate`, among the pictures, when their order counts)
//   { files: 'Choisir un fichier…', fixture: 'tests/fixtures/solve-field/LDN1235.wcs' }   a committed fixture
//   { wait: 'Résolu' }                      waits until a text is shown (up to `timeout` ms, default 20 s)
//   { check: { records: ['M31'] } }        an expectation on the way (what a choice gives, before a sheet opens again)
//   { pause: 1500 }                         last resort: an animation that leaves no sign when it ends
// An expectation (`expect` of a state) is one of, or a list of them that must all hold:
//   { records: ['M106', 'M51'] }            the rows' records (`data-record`), first ones in order: a data change
//   { dialog: 'Réglages' }                  a dialog with that name or heading is open
//   { text: 'Aucune photo' }                a text is visible
//   { hidden: { role: 'button', name: '+ Ajouter des photos' } }   a control (or a text) is no longer shown
//   { role: 'tab', name: 'Galerie', selected: true }
//   { role: 'radio', name: /^Manquants/, checked: true }   a box or a choice ticked (checked: false, not)
//   { role: 'button', name: 'Meilleures cibles', disabled: true }   a control shown greyed out
//   { focusedField: true }                  an inline editor opened: a field has the focus
//   { field: { label: 'Latitude (°N)', value: /^45\.9/ } }   a field (by its label or hint) holds that value
//   { url: '/sky/search' }                  the page's address (its path, or a RegExp on it): a phone page is shown
//   { stored: { key: 'display-settings', value: /"mapRotationDeg":5\b/ } }   what the app saved in the browser
//                                           (a change only the drawing shows: the sky's rotation)
//   { selector: '#tooltip' }               last resort: an element with no text or name of its own
import fs from 'node:fs';
import path from 'node:path';
import { plainJpeg } from './seed.mjs';
import { repo } from './start.mjs';

// The sky map's own area: the desktop's #map-container (the side panel covers the canvas's right part), the phone's
// <main class="mob-map"> of the shown page.
const MAP = '#map-container, .ion-page:not(.ion-page-hidden) main.mob-map';

const nameMatcher = (name) => {
  if (name instanceof RegExp) return name;
  if (typeof name === 'string' && name.startsWith('/') && name.lastIndexOf('/') > 0) {
    const end = name.lastIndexOf('/');
    return new RegExp(name.slice(1, end), name.slice(end + 1));
  }
  return name;
};

/**
 * Waits until what moves on screen has stopped: a moment for an animation the last action started to begin, then the
 * finite Web Animations (Ionic's sheets and page transitions; endless ones like spinners are left out), 3 s at most.
 */
export async function settle(page) {
  await page.waitForTimeout(250);
  await page
    .evaluate(() =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {})),
        ),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]),
    )
    .catch(() => {});
}

// The first of the matches, keeping them all (`candidates`): a step acting on it picks the one on top (onTop).
const pick = (list) => Object.assign(list.first(), { candidates: list });

/**
 * Of a target's visible matches, the first one the user could touch: not under a sheet or a page pushed over it
 * (the phone keeps the page below in place). With one match, or none on top, the first.
 */
export async function onTop(loc) {
  const list = loc.candidates;
  if (!list) return loc;
  const count = await list.count().catch(() => 0);
  if (count < 2) return loc;
  for (let i = 0; i < count; i++) {
    const hit = await list
      .nth(i)
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!at) return false;
        if (el.contains(at)) return true;
        // A match inside a shadow root (an Ionic control's own button) is hit through its host: walk up across the
        // shadow boundaries to see whether the element hit holds it.
        for (let n = el; n; n = n.parentNode || n.host) if (n === at) return true;
        return false;
      })
      .catch(() => false);
    if (hit) return list.nth(i);
  }
  return loc;
}

/** The locator of a control described by a step's target. */
export function locate(page, target) {
  if (typeof target === 'string' || target instanceof RegExp) {
    const name = nameMatcher(target);
    const exact = typeof name === 'string';
    return pick(
      page
        .getByRole('button', { name, exact })
        .or(page.getByRole('tab', { name, exact }))
        .or(page.getByRole('link', { name, exact }))
        .or(page.getByRole('menuitem', { name, exact }))
        .or(page.getByRole('option', { name, exact }))
        // An icon button whose only text is a symbol ("⚙") is known by its tooltip.
        .or(page.locator('button, [role=button], a').and(page.getByTitle(name, { exact })))
        .filter({ visible: true }),
    );
  }
  if (target.near) {
    const near = nameMatcher(target.near);
    const row = page
      .getByText(near, { exact: typeof near === 'string' })
      .filter({ visible: true })
      .first();
    const scope = row.locator('xpath=ancestor::*[.//button][1]');
    return locate(scope, target.name);
  }
  if (target.text)
    return pick(
      page.getByText(nameMatcher(target.text), { exact: true }).filter({ visible: true }),
    );
  if (target.label) {
    // A field is known by its label, else by the hint written in it, else by its tooltip.
    const name = nameMatcher(target.label);
    const exact = typeof name === 'string';
    return pick(
      page
        .getByLabel(name, { exact })
        .or(page.getByPlaceholder(name, { exact }))
        .or(page.locator('input, select, textarea').and(page.getByTitle(name, { exact })))
        .filter({ visible: true }),
    );
  }
  if (target.role) {
    const name = nameMatcher(target.name);
    const exact = typeof name === 'string';
    const holder = target.group
      ? page.getByRole('radiogroup', { name: target.group, exact: true })
      : page;
    let found = holder.getByRole(target.role, { name, exact });
    // An icon button is known by its tooltip (see the name branch above).
    if (target.role === 'button' && name !== undefined)
      found = found.or(page.locator('button, [role=button]').and(page.getByTitle(name, { exact })));
    return pick(found.filter({ visible: true }));
  }
  // A clickable element that is not a button, known by its tooltip (the object's name: "Recentrer sur cet objet").
  if (target.title) {
    const name = nameMatcher(target.title);
    return pick(
      page.getByTitle(name, { exact: typeof name === 'string' }).filter({ visible: true }),
    );
  }
  if (target.selector) return pick(page.locator(target.selector).filter({ visible: true }));
  throw new Error(
    `a step target needs a name, text, label, role or selector: ${JSON.stringify(target)}`,
  );
}

const describe = (step) => JSON.stringify(step);

/** The point a step names, `[fx, fy]` or one for each way the phone is held: `{ portrait, landscape }`. */
export const heldPoint = (at, { width, height }) =>
  at && !Array.isArray(at) ? at[width > height ? 'landscape' : 'portrait'] : at;

/** Plays one step; throws an Error naming the step when it cannot be done. */
export async function playStep(page, step, { timeout = 10_000, onUse, prepared = {} } = {}) {
  // The control a step acts on is noted for the coverage of controls (lib/coverage.mjs), before the action changes
  // the screen.
  const used = async (found) => {
    // Several matches: the one on top (a sheet over the map, a page over the one it was opened from).
    const loc = await onTop(found);
    if (onUse) {
      const key = await loc
        .evaluate((el) => window.__journeys?.keyOf(el)?.key ?? null, null, { timeout })
        .catch(() => null);
      onUse(key);
    }
    return loc;
  };
  try {
    if (step.click !== undefined) {
      const before = page.url();
      const target = await used(locate(page, step.click));
      // `at: [fx, fy]`: that point of the control (fractions of its box), not its middle (a mark on a photo).
      let position;
      if (step.at) {
        const box = await target.boundingBox({ timeout });
        position = { x: box.width * step.at[0], y: box.height * step.at[1] };
      }
      await target.click({ timeout, position });
      // A tap that changed the page (a phone tab, a pushed page): until it has slid in, Ionic takes the touches.
      await page.waitForTimeout(80);
      if (page.url() !== before) await settle(page);
      return;
    }
    if (step.hover !== undefined)
      return await (await used(locate(page, step.hover))).hover({ timeout });
    if (step.scrollTo !== undefined) {
      const target = await used(locate(page, step.scrollTo));
      if (!step.center) return await target.scrollIntoViewIfNeeded({ timeout });
      return await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    }
    if (step.scrollTop) {
      await settle(page);
      return await page.evaluate(() => {
        for (const el of document.querySelectorAll('.ion-page:not(.ion-page-hidden) *'))
          if (el.scrollTop > 0) el.scrollTop = 0;
      });
    }
    if (step.dblclick !== undefined)
      return await (await used(locate(page, step.dblclick))).dblclick({ timeout });
    if (step.sheetStop !== undefined) {
      // A sheet still sliding in goes back to the stop it opens at.
      await settle(page);
      await page.evaluate(async (n) => {
        const open = [...document.querySelectorAll('ion-modal.modal-sheet')].filter(
          (modal) => !modal.classList.contains('overlay-hidden'),
        );
        const modal = open.pop();
        if (!modal) throw new Error('no open sheet');
        const stops = modal.breakpoints ?? [];
        if (n < stops.length) await modal.setCurrentBreakpoint(stops[n]);
      }, step.sheetStop);
      await settle(page);
      return;
    }
    if (step.drag !== undefined) {
      // A finger pressed on the control's middle and moved: a swipe, a sheet pulled up, a frame moved on the map.
      const box = await (await used(locate(page, step.drag))).boundingBox({ timeout });
      const [dx, dy] = step.by;
      // From `at: [fx, fy]` of the control (fractions of its box), else its middle; `at: { portrait, landscape }`
      // when the point differs with the phone held sideways (a sheet covers part of the map).
      const [fx, fy] = heldPoint(step.at, page.viewportSize()) ?? [0.5, 0.5];
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      // `hold`: still pressed, the gesture caught half-way (the next photo sliding in).
      if (!step.hold) await page.mouse.up();
      return;
    }
    if (step.dragMap) {
      // A stroke through the points (fractions of the map), mouse held down: a region drawn by hand.
      const box = await page
        .locator(MAP)
        .filter({ visible: true })
        .first()
        .boundingBox({ timeout });
      const at = ([fx, fy]) => [box.x + box.width * fx, box.y + box.height * fy];
      const [first, ...rest] = step.dragMap.map(at);
      await page.mouse.move(...first);
      await page.mouse.down();
      for (const point of rest) await page.mouse.move(...point, { steps: 8 });
      return await page.mouse.up();
    }
    if (step.clickMap || step.hoverMap) {
      // The map's own area (#map-container): the side panel covers the canvas's right part.
      const map = page.locator(MAP).filter({ visible: true }).first();
      const box = await map.boundingBox({ timeout });
      const [fx, fy] = heldPoint(step.clickMap ?? step.hoverMap, page.viewportSize());
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      if (step.clickMap) return await page.mouse.click(x, y);
      await page.mouse.move(x - 5, y - 5);
      return await page.mouse.move(x, y, { steps: 4 });
    }
    if (step.fill)
      return await // `selector` as a last resort: the same hint in a window and in the one under it.
      (
        await used(
          locate(
            page,
            step.fill.selector ? { selector: step.fill.selector } : { label: step.fill.label },
          ),
        )
      ).fill(step.fill.text, {
        timeout,
      });
    if (step.select) {
      // Only a list field: a button may carry the same name (the "Observatoire" pin next to its list). With no
      // label (a label not tied to its list), the visible list that offers this option.
      let field;
      if (step.select.label === undefined) {
        field = page.locator('select', {
          has: page.locator('option', { hasText: step.select.option }),
        });
      } else {
        const name = nameMatcher(step.select.label);
        const exact = typeof name === 'string';
        field = page
          .locator('select')
          .and(page.getByLabel(name, { exact }).or(page.getByTitle(name, { exact })));
      }
      return await (
        await used(field.filter({ visible: true }).first())
      ).selectOption({ label: step.select.option }, { timeout });
    }
    if (step.press) return await page.keyboard.press(step.press);
    // After a tap that pushes a page: until it has slid in (Ionic takes the touches meanwhile).
    if (step.settle) return await settle(page);
    if (step.slow)
      // Then handed on to the context's own rule (outside addresses refused).
      return await page.route(step.slow, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, step.ms ?? 4000));
        await route.fallback().catch(() => {});
      });
    // Typed into the field that has the focus (a page that focuses its own field when it opens).
    if (step.type !== undefined) {
      // A field that takes typing: not the read-only one that only opened the page (the phone map's search).
      await page.waitForFunction(
        () => {
          const el = document.activeElement;
          return Boolean(el?.matches('input, textarea') && !el.readOnly && !el.disabled);
        },
        null,
        { timeout },
      );
      return await page.keyboard.type(step.type);
    }
    // Last resort, for an animation with no sign on the page when it ends (the map turning to an object).
    if (step.pause) return await page.waitForTimeout(step.pause);
    if (step.files) {
      // A file the scenario wrote when seeding (its `files`), or a committed fixture (path from the repository), then
      // the pictures made here. Given by path when alone: the page takes paths or contents, never both at once.
      const written = (key) => {
        if (!prepared[key]) throw new Error(`the scenario prepared no file "${key}"`);
        return prepared[key];
      };
      const read = (file) => ({
        name: path.basename(file),
        mimeType: 'application/octet-stream',
        buffer: fs.readFileSync(file),
      });
      const paths = [step.prepared].flat().filter(Boolean).map(written);
      for (const rel of [step.fixture].flat().filter(Boolean)) paths.push(path.join(repo, rel));
      const made = await Promise.all(
        (step.generate ?? []).map(async (f) =>
          typeof f === 'string'
            ? read(written(f))
            : {
                name: f.name,
                mimeType: 'image/jpeg',
                buffer: await plainJpeg({ width: f.width ?? 800, height: f.height ?? 600 }),
              },
        ),
      );
      const files = made.length ? [...paths.map(read), ...made] : paths;
      // Waiting and clicking together: a failed click must not leave the wait to fail later, unhandled.
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout }),
        used(locate(page, step.files)).then((el) => el.click({ timeout })),
      ]);
      return await chooser.setFiles(files);
    }
    // An expectation on the way (the list a sort gives, read before its sheet opens again).
    if (step.check !== undefined) return await checkExpect(page, step.check);
    if (step.wait !== undefined)
      return await page
        .getByText(nameMatcher(step.wait))
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: step.timeout ?? 20_000 });
    throw new Error('unknown step');
  } catch (err) {
    throw new Error(`step ${describe(step)} failed: ${err.message.split('\n')[0]}`, { cause: err });
  }
}

/**
 * Checks a state's expectation; throws when it does not hold within `timeout` ms. A list of expectations must all hold
 * (a control's state and the data it changes). `records`: the records the screen's rows show (their `data-record`
 * marks), first ones in order: what a data change (a sort, a filter, another setup) must give.
 */
export async function checkExpect(page, expect, { timeout = 10_000 } = {}) {
  if (!expect) return;
  if (Array.isArray(expect)) {
    for (const one of expect) await checkExpect(page, one, { timeout });
    return;
  }
  try {
    if (expect.records !== undefined) {
      const want = expect.records;
      const deadline = Date.now() + timeout;
      for (;;) {
        const shown = await page.evaluate(() =>
          [...document.querySelectorAll('[data-piece="row"][data-record]')]
            .filter((el) => el.checkVisibility() && !el.closest('[aria-hidden="true"]'))
            .map((el) => el.getAttribute('data-record')),
        );
        const head = shown.slice(0, want.length);
        if (head.join('|') === want.join('|')) return;
        if (Date.now() > deadline)
          throw new Error(
            `the rows show ${JSON.stringify(shown.slice(0, Math.max(want.length, 8)))}`,
          );
        await page.waitForTimeout(100);
      }
    }
    if (expect.dialog !== undefined) {
      const name = nameMatcher(expect.dialog);
      const dialog = page
        .getByRole('dialog', { name, exact: typeof name === 'string' })
        .or(page.getByRole('heading', { name, exact: typeof name === 'string' }))
        .filter({ visible: true })
        .first();
      return await dialog.waitFor({ timeout });
    }
    // An element with no text or name of its own to look for (the sky tooltip): by its CSS selector, as a last resort.
    // An inline editor opened: a field has the focus.
    if (expect.url !== undefined) {
      const want = expect.url; // a path is written with slashes: never read as a /…/ pattern here
      await page.waitForURL(
        (u) => (want instanceof RegExp ? want.test(u.pathname) : u.pathname === want),
        { timeout },
      );
      // The new page slides in, and Ionic's router outlet takes the touches until it has.
      return await settle(page);
    }
    if (expect.field) {
      const el = locate(page, { label: expect.field.label });
      await el.waitFor({ timeout });
      const want = nameMatcher(expect.field.value);
      const deadline = Date.now() + timeout;
      for (;;) {
        const value = await el.inputValue();
        if (want instanceof RegExp ? want.test(value) : value === want) return;
        if (Date.now() > deadline) throw new Error(`the field holds "${value}"`);
        await page.waitForTimeout(100);
      }
    }
    if (expect.stored) {
      const { key, value } = expect.stored;
      return await page.waitForFunction(
        ({ k, source, flags }) => new RegExp(source, flags).test(localStorage.getItem(k) ?? ''),
        { k: key, source: value.source, flags: value.flags },
        { timeout },
      );
    }
    if (expect.focusedField)
      return await page.waitForFunction(
        () => document.activeElement?.matches('input, textarea, select, [contenteditable]'),
        null,
        { timeout },
      );
    if (expect.selector !== undefined)
      return await page
        .locator(expect.selector)
        .filter({ visible: true })
        .first()
        .waitFor({ timeout });
    if (expect.hidden !== undefined) {
      const el =
        typeof expect.hidden === 'object' && !(expect.hidden instanceof RegExp)
          ? locate(page, expect.hidden)
          : page.getByText(nameMatcher(expect.hidden)).first();
      return await el.waitFor({ state: 'hidden', timeout });
    }
    if (expect.text !== undefined)
      return await page
        .getByText(nameMatcher(expect.text))
        .filter({ visible: true })
        .first()
        .waitFor({ timeout });
    if (expect.role) {
      const el = locate(page, { role: expect.role, name: expect.name, group: expect.group });
      await el.waitFor({ timeout });
      if (expect.selected !== undefined) {
        const selected =
          (await el.getAttribute('aria-selected')) === 'true' ||
          (await el.getAttribute('aria-pressed')) === 'true' ||
          (await el.evaluate((n) => n.classList.contains('active')));
        if (selected !== expect.selected) throw new Error(`selected is ${selected}`);
      }
      if (expect.checked !== undefined) {
        const checked = await el.isChecked();
        if (checked !== expect.checked) throw new Error(`checked is ${checked}`);
      }
      if (expect.disabled !== undefined) {
        const disabled =
          (await el.isDisabled()) || (await el.getAttribute('aria-disabled')) === 'true';
        if (disabled !== expect.disabled) throw new Error(`disabled is ${disabled}`);
      }
      return;
    }
    throw new Error('unknown expectation');
  } catch (err) {
    throw new Error(`expected ${describe(expect)}: ${err.message.split('\n')[0]}`, { cause: err });
  }
}
