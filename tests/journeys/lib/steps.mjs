/* global window, document -- used inside the page (locator.evaluate, waitForFunction) */
// Plays the steps of a journey on a page, the way a user acts: controls are found by what the screen shows (their
// role and name: label, tooltip, text), never by a CSS class, so that a step reads like the user's action.
//
// A step is one of:
//   { click: 'Paramètres' }                 a button (or tab, link, menu item…) by its name or tooltip; exact unless `/…/`
//   { click: { role: 'checkbox', name: 'Afficher les photos' } }
//   { click: { text: 'M42' } }              the first visible element with that text
//   { click: { title: 'Recentrer sur cet objet' } }   a clickable element that is not a button, by its tooltip
//   { click: { near: 'Jardin, Strasbourg', name: 'Modifier' } }   a control inside the row holding that text
//   { clickMap: [0.5, 0.45] }               a point of the sky map, as fractions of its width and height
//   { hoverMap: [0.5, 0.45] }               the mouse over a point of the sky map (its tooltips)
//   { dragMap: [[0.3, 0.3], [0.6, 0.3], [0.5, 0.6]] }   a stroke on the map, mouse held down (drawing a region)
//   { hover: … }                            as click, without clicking
//   { fill: { label: 'Nom', text: 'Mon site' } }   a field by its label or placeholder
//   { select: { label: 'Style de tracé', option: 'Stellarium' } }
//   { press: 'Escape' }
//   { files: 'Ajouter des photos', generate: [{ name: 'm13.jpg', width: 800, height: 600 }] }
//                                           clicks the control and gives the files to the page's file chooser
//   { wait: 'Résolu' }                      waits until a text is shown (up to `timeout` ms, default 20 s)
//   { pause: 1500 }                         last resort: an animation that leaves no sign when it ends
// An expectation (`expect` of a state) is one of:
//   { dialog: 'Réglages' }                  a dialog with that name or heading is open
//   { text: 'Aucune photo' }                a text is visible
//   { hidden: { role: 'button', name: '+ Ajouter des photos' } }   a control (or a text) is no longer shown
//   { role: 'tab', name: 'Galerie', selected: true }
//   { role: 'button', name: 'Meilleures cibles', disabled: true }   a control shown greyed out
//   { focusedField: true }                  an inline editor opened: a field has the focus
//   { selector: '#tooltip' }               last resort: an element with no text or name of its own
import { plainJpeg } from './seed.mjs';

const nameMatcher = (name) => {
  if (name instanceof RegExp) return name;
  if (typeof name === 'string' && name.startsWith('/') && name.lastIndexOf('/') > 0) {
    const end = name.lastIndexOf('/');
    return new RegExp(name.slice(1, end), name.slice(end + 1));
  }
  return name;
};

/** The locator of a control described by a step's target. */
export function locate(page, target) {
  if (typeof target === 'string' || target instanceof RegExp) {
    const name = nameMatcher(target);
    const exact = typeof name === 'string';
    return (
      page
        .getByRole('button', { name, exact })
        .or(page.getByRole('tab', { name, exact }))
        .or(page.getByRole('link', { name, exact }))
        .or(page.getByRole('menuitem', { name, exact }))
        .or(page.getByRole('option', { name, exact }))
        // An icon button whose only text is a symbol ("⚙") is known by its tooltip.
        .or(page.locator('button, [role=button], a').and(page.getByTitle(name, { exact })))
        .filter({ visible: true })
        .first()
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
    return page
      .getByText(nameMatcher(target.text), { exact: true })
      .filter({ visible: true })
      .first();
  if (target.label) {
    // A field is known by its label, else by the hint written in it, else by its tooltip.
    const name = nameMatcher(target.label);
    const exact = typeof name === 'string';
    return page
      .getByLabel(name, { exact })
      .or(page.getByPlaceholder(name, { exact }))
      .or(page.locator('input, select, textarea').and(page.getByTitle(name, { exact })))
      .filter({ visible: true })
      .first();
  }
  if (target.role) {
    const name = nameMatcher(target.name);
    const exact = typeof name === 'string';
    let found = page.getByRole(target.role, { name, exact });
    // An icon button is known by its tooltip (see the name branch above).
    if (target.role === 'button' && name !== undefined)
      found = found.or(page.locator('button, [role=button]').and(page.getByTitle(name, { exact })));
    return found.filter({ visible: true }).first();
  }
  // A clickable element that is not a button, known by its tooltip (the object's name: "Recentrer sur cet objet").
  if (target.title) {
    const name = nameMatcher(target.title);
    return page
      .getByTitle(name, { exact: typeof name === 'string' })
      .filter({ visible: true })
      .first();
  }
  if (target.selector) return page.locator(target.selector).filter({ visible: true }).first();
  throw new Error(
    `a step target needs a name, text, label, role or selector: ${JSON.stringify(target)}`,
  );
}

const describe = (step) => JSON.stringify(step);

/** Plays one step; throws an Error naming the step when it cannot be done. */
export async function playStep(page, step, { timeout = 10_000, onUse } = {}) {
  // The control a step acts on is noted for the coverage of controls (lib/coverage.mjs), before the action changes
  // the screen.
  const used = async (loc) => {
    if (onUse) {
      const key = await loc
        .evaluate((el) => window.__journeys?.keyOf(el)?.key ?? null, null, { timeout })
        .catch(() => null);
      onUse(key);
    }
    return loc;
  };
  try {
    if (step.click !== undefined)
      return await (await used(locate(page, step.click))).click({ timeout });
    if (step.hover !== undefined)
      return await (await used(locate(page, step.hover))).hover({ timeout });
    if (step.dragMap) {
      // A stroke through the points (fractions of the map), mouse held down: a region drawn by hand.
      const box = await page
        .locator('#map-container')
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
      const map = page.locator('#map-container').filter({ visible: true }).first();
      const box = await map.boundingBox({ timeout });
      const [fx, fy] = step.clickMap ?? step.hoverMap;
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      if (step.clickMap) return await page.mouse.click(x, y);
      await page.mouse.move(x - 5, y - 5);
      return await page.mouse.move(x, y, { steps: 4 });
    }
    if (step.fill)
      return await (
        await used(locate(page, { label: step.fill.label }))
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
    // Last resort, for an animation with no sign on the page when it ends (the map turning to an object).
    if (step.pause) return await page.waitForTimeout(step.pause);
    if (step.files) {
      const files = await Promise.all(
        (step.generate ?? []).map(async (f) => ({
          name: f.name,
          mimeType: 'image/jpeg',
          buffer: await plainJpeg({ width: f.width ?? 800, height: f.height ?? 600 }),
        })),
      );
      const chooser = page.waitForEvent('filechooser', { timeout });
      await (await used(locate(page, step.files))).click({ timeout });
      return await (await chooser).setFiles(files);
    }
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

/** Checks a state's expectation; throws when it does not hold within `timeout` ms. */
export async function checkExpect(page, expect, { timeout = 10_000 } = {}) {
  if (!expect) return;
  try {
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
      const el = locate(page, { role: expect.role, name: expect.name });
      await el.waitFor({ timeout });
      if (expect.selected !== undefined) {
        const selected =
          (await el.getAttribute('aria-selected')) === 'true' ||
          (await el.evaluate((n) => n.classList.contains('active')));
        if (selected !== expect.selected) throw new Error(`selected is ${selected}`);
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
