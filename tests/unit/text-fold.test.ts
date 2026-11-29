import { describe, expect, it } from 'vitest';
import { foldText, foldedWords, includesEveryWord } from '@myastrosky/core/text-fold';

describe('foldText()', () => {
  it('drops accents and lower-cases', () => {
    expect(foldText('éèêë ÉÈÊË')).toBe('eeee eeee');
    expect(foldText('àâä ç ñ ïî ôö ùûü ÿ')).toBe('aaa c n ii oo uuu y');
    expect(foldText("Nébuleuse de l'Amérique")).toBe("nebuleuse de l'amerique");
  });

  it('writes ligatures and letters without an accent mark out', () => {
    expect(foldText('Nébuleuse du Cœur')).toBe('nebuleuse du coeur');
    expect(foldText('ŒIL Æther Straße Ørsted Łódź Đ')).toBe('oeil aether strasse orsted lodz d');
  });

  it('leaves plain ASCII and Greek letters as they are, lower-cased', () => {
    expect(foldText('NGC 7000 (PK 217+14.1)')).toBe('ngc 7000 (pk 217+14.1)');
    expect(foldText('α Ori')).toBe('α ori');
    expect(foldText('')).toBe('');
  });
});

describe('foldedWords() and includesEveryWord()', () => {
  it('splits a search into folded words', () => {
    expect(foldedWords('  Nébuleuse   du CŒUR ')).toEqual(['nebuleuse', 'du', 'coeur']);
    expect(foldedWords('   ')).toEqual([]);
  });

  it('finds every word on its own, in any order', () => {
    const name = foldText("Nébuleuse de l'Amérique du Nord");
    expect(includesEveryWord(name, foldedWords('nebuleuse amerique'))).toBe(true);
    expect(includesEveryWord(name, foldedWords('nord neb'))).toBe(true);
    expect(includesEveryWord(name, foldedWords('nebuleuse europe'))).toBe(false);
    expect(includesEveryWord(name, [])).toBe(false);
  });
});
