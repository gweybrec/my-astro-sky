import { describe, it, expect } from 'vitest';
// @ts-expect-error -- a plain script, no types
import * as desk from '../journeys/lib/pieces-desktop.mjs';
import { PIECE_KINDS } from '@myastrosky/core/piece-kinds';
import { DESK_PIECE_KINDS } from '../../src/piece-kinds';

const { overThePage, withDeskKinds, READERS, readerText } = desk;

describe('the reader of the desktop screens', () => {
  it('reads what lies over the page alone, and the page when nothing does', () => {
    const outer = (p: { path: string }) => p.path.split(':')[0];
    const tab = { path: 'button:a' };
    const win = { path: 'dialog:b / button:c' };
    expect(overThePage([tab, win], outer)).toEqual([win]);
    expect(overThePage([tab], outer)).toEqual([tab]);
  });

  it('always reads a message, which hides nothing', () => {
    const outer = (p: { path: string }) => p.path.split(':')[0];
    const tab = { path: 'button:a' };
    const win = { path: 'dialog:b' };
    const toast = { path: 'toast:toast' };
    expect(overThePage([tab, win, toast], outer)).toEqual([win, toast]);
    expect(overThePage([tab, toast], outer)).toEqual([tab, toast]);
  });

  it("gives the shared reader the desktop's list in place of the phone's", async () => {
    const page = withDeskKinds({ evaluate: (s: string) => s });
    expect(await page.evaluate(`f(${JSON.stringify(PIECE_KINDS)})`)).toBe(
      `f(${JSON.stringify(DESK_PIECE_KINDS)})`,
    );
    expect(() => page.evaluate('f({})')).toThrow(/list of kinds/);
  });

  it("is not read again for a change of the phone's list", () => {
    expect(READERS).not.toContain('packages/core/src/piece-kinds.ts');
    expect(readerText('pieceIdOf')).toContain('data-piece');
    expect(readerText('src/piece-kinds.ts')).toBeNull();
  });
});
