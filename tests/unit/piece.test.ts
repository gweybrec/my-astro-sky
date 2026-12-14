import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { markPiece, vPiece } from '../../src/piece';
import { DESK_PIECE_KINDS } from '../../src/piece-kinds';
import { PIECE_KINDS, pieceIdOf } from '@myastrosky/core/piece-kinds';
import BaseModal from '../../src/components/base/BaseModal.vue';

describe('the marks of the desktop pieces', () => {
  it('names a piece, and forgets the record of the item shown before', () => {
    const el = markPiece(document.createElement('div'), { kind: 'dialog', record: 'M31' });
    expect(pieceIdOf(el, DESK_PIECE_KINDS)).toBe('M31');
    expect(markPiece(el, { kind: 'dialog', key: 'targets.findTargets' })).toBe(el);
    expect(el.hasAttribute('data-record')).toBe(false);
    expect(pieceIdOf(el, DESK_PIECE_KINDS)).toBe('targets.findTargets');
  });

  it('keeps the key the build wrote', () => {
    const wrapper = mount({
      directives: { piece: vPiece },
      template: `<button v-piece="'button'" data-key="gallery.sheet.today">x</button>`,
    });
    expect(wrapper.attributes()).toEqual({
      'data-piece': 'button',
      'data-key': 'gallery.sheet.today',
    });
  });

  it('marks nothing where the template gives no piece', async () => {
    const wrapper = mount({
      directives: { piece: vPiece },
      props: ['shown'],
      template: `<input v-piece="shown ? 'check-row' : null" />`,
    });
    expect(wrapper.attributes('data-piece')).toBeUndefined();
    await wrapper.setProps({ shown: true });
    expect(wrapper.attributes('data-piece')).toBe('check-row');
    await wrapper.setProps({ shown: false });
    expect(wrapper.attributes('data-piece')).toBeUndefined();
  });

  it('names a window by the key the build gives it', () => {
    const wrapper = mount(BaseModal, { props: { title: 'x' }, attrs: { 'data-key': 'a.b' } });
    const modal = document.body.querySelector('.modal')!;
    expect(modal.getAttribute('data-piece')).toBe('dialog');
    expect(modal.getAttribute('data-key')).toBe('a.b');
    wrapper.unmount();
  });

  it('has its own list, apart from the phone', () => {
    expect(DESK_PIECE_KINDS).not.toBe(PIECE_KINDS);
    expect(Object.keys(DESK_PIECE_KINDS)).toContain('target-card');
    expect(Object.keys(PIECE_KINDS)).not.toContain('target-card');
  });
});
