import { describe, expect, it } from 'vitest';
import { compile } from '@vue/compiler-dom';
import { addLabelKeys, keyOfExpression, pieceKeys } from '../../scripts/vue-piece-keys.mjs';

const compiled = (template: string) =>
  compile(template, { nodeTransforms: [pieceKeys], mode: 'module', prefixIdentifiers: true }).code;

describe('vue-piece-keys', () => {
  it('reads the key a t() call translates, written out or given by an expression', () => {
    expect(keyOfExpression("t('targets.sort.title')")).toEqual({ literal: 'targets.sort.title' });
    expect(keyOfExpression("t('mobile.nav.back', { n: f(1, 2) })")).toEqual({
      literal: 'mobile.nav.back',
    });
    expect(keyOfExpression('t(item.label)')).toEqual({ expression: 'item.label' });
    expect(keyOfExpression("t(ok ? 'a' : 'b', { n })")).toEqual({ expression: "ok ? 'a' : 'b'" });
    expect(keyOfExpression("aria(t('mobile.targets.fieldGear'), name)")).toEqual({
      literal: 'mobile.targets.fieldGear',
    });
    expect(keyOfExpression("ok ? t('a.b') : t('c.d')")).toBeUndefined();
    expect(
      keyOfExpression("t('mobile.format.labelValue', { label: t('targets.sort.label'), value })"),
    ).toEqual({ literal: 'targets.sort.label' });
    expect(
      keyOfExpression(
        "t('mobile.format.labelValue', { label: t('targets.skyRegion.label'), value: r ? r.name : t('targets.skyRegion.none') })",
      ),
    ).toEqual({ literal: 'targets.skyRegion.label' });
    expect(keyOfExpression("label.t('a.b')")).toBeUndefined();
    expect(keyOfExpression('t(')).toBeUndefined();
  });

  it('writes the key of a translated text on its element', () => {
    expect(compiled("<PhoneButton>{{ t('targets.horizon.south') }}</PhoneButton>")).toContain(
      '"data-key": "targets.horizon.south"',
    );
  });

  it('writes the key of a translated label, before the one of the text', () => {
    const code = compiled(
      "<PhoneRow :title=\"t('targets.sort.title')\">{{ t('other.key') }}</PhoneRow>",
    );
    expect(code).toContain('"data-key": "targets.sort.title"');
    expect(code).not.toContain('"data-key": "other.key"');
  });

  it('binds the key to the expression that gives it', () => {
    expect(
      compiled('<PhoneButton v-for="dir in dirs" :key="dir.key">{{ t(dir.label) }}</PhoneButton>'),
    ).toContain('"data-key": dir.label');
    expect(compiled("<span>{{ t(ok ? 'a' : 'b') }}</span>")).toContain(
      `"data-key": _ctx.ok ? 'a' : 'b'`,
    );
  });

  it('reads a key under a condition without stopping the page when it cannot', () => {
    expect(keyOfExpression("picker ? t(PICKERS[picker].title) : ''")).toEqual({
      expression: 'PICKERS[picker].title',
      guarded: true,
    });
    const code = compiled(`<PhoneSheet :title="picker ? t(PICKERS[picker].title) : ''" />`);
    const bound = /"data-key": (\(\(\) => .*?\)\(\))/s.exec(code)?.[1];
    expect(bound).toBeDefined();
    const read = (picker: string | null) =>
      new Function('_ctx', `return ${bound}`)({ picker, PICKERS: { telescope: { title: 'a.b' } } });
    expect(read(null)).toBeUndefined();
    expect(read('telescope')).toBe('a.b');
  });

  it('adds the key beside a label translated in code', () => {
    const code = `out.push({ label: t('dso.size'), value: size });
const o = [{ value: 'a', label: t(k.label, { n: f(1, 2) }) }];
const p = { label: t('y') }`;
    expect(addLabelKeys(code)?.toString())
      .toBe(`out.push({ label: t('dso.size'), labelKey: 'dso.size', value: size });
const o = [{ value: 'a', label: t(k.label, { n: f(1, 2) }), labelKey: k.label }];
const p = { label: t('y'), labelKey: 'y' }`);
  });

  it('leaves code alone where the label is more than the call', () => {
    expect(addLabelKeys("const a = { label: t('x') + ':', v };")).toBeNull();
    expect(addLabelKeys("const a = { text: t('x') };")).toBeNull();
  });

  it('adds the key beside a title and any other label translated in code', () => {
    expect(
      addLabelKeys("confirm({ title: t('a.title'), confirmLabel: t('a.yes') })")?.toString(),
    ).toBe(
      "confirm({ title: t('a.title'), titleKey: 'a.title', confirmLabel: t('a.yes'), confirmLabelKey: 'a.yes' })",
    );
  });

  it('writes the key of a sentence shown with its own markup', () => {
    expect(compiled(`<span v-html="t('observatory.skyNote', { name: n, sky: s })" />`)).toContain(
      '"data-key": "observatory.skyNote"',
    );
  });

  it("writes the key of a component's other translated labels under their own name", () => {
    const code = compiled(
      '<PhoneEmptyState :text="t(\'a.text\')" :button-label="t(\'a.button\')" :aria-label="t(\'a.aria\')" />',
    );
    expect(code).toContain('"data-button-label-key": "a.button"');
    expect(code).toContain('"data-key": "a.text"');
    expect(code).not.toContain('data-aria-label-key');
  });

  it('writes the key of a text handed on under its own name', () => {
    const code = compiled('<SkyCheckSheet :empty-text="t(\'display.noPoiYet\')" />');
    expect(code).toContain('"data-empty-text-key": "display.noPoiYet"');
    expect(code).not.toContain('"data-key"');
  });

  it('leaves alone an element that already carries a key', () => {
    const code = compiled('<span data-key="given">{{ t(\'a.b\') }}</span>');
    expect(code).toContain('"data-key": "given"');
    expect(code).not.toContain('"data-key": "a.b"');
  });
});
