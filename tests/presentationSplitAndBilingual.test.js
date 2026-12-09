import { describe, it, expect } from 'vitest';
import { splitStanzasToTwoLines, parseLyricsToStanzas } from '../src/utils/songUtils.js';
import {
  segmentLongVerse,
  splitTextIntoNParts,
  buildWordByWordPairs,
} from '../src/modules/biblia/bilingualBible.js';

describe('Presentation split & bilingual word-by-word', () => {
  it('splits long song stanzas into readable 2-line blocks without altering source', () => {
    const raw = 'ESTROFA:\nLínea uno\nLínea dos\nLínea tres\nLínea cuatro\n\nCORO:\nCoro uno\nCoro dos';
    const stanzas = parseLyricsToStanzas(raw);
    expect(stanzas).toHaveLength(3);
    expect(stanzas[0]).toEqual({ tipo: 'Estrofa 1 (1/2)', texto: 'Línea uno\nLínea dos' });
    expect(stanzas[1]).toEqual({ tipo: 'Estrofa 1 (2/2)', texto: 'Línea tres\nLínea cuatro' });
    expect(stanzas[2]).toEqual({ tipo: 'Coro', texto: 'Coro uno\nCoro dos' });

    const manual = splitStanzasToTwoLines([{ tipo: 'Puente', texto: 'A\nB\nC' }], 2);
    expect(manual).toHaveLength(2);
    expect(manual[0].texto).toBe('A\nB');
    expect(manual[1].texto).toBe('C');
  });

  it('segments long Bible verses into ordered short paragraphs preserving full text order', () => {
    const longVerse =
      'Porque de tal manera amó Dios al mundo, que ha dado a su Hijo unigénito; para que todo aquel que en él cree, no se pierda, mas tenga vida eterna. Porque no envió Dios a su Hijo al mundo para condenar al mundo, sino para que el mundo sea salvo por él.';
    const parts = segmentLongVerse(longVerse, 110);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.join(' ')).toBe(longVerse);
    expect(splitTextIntoNParts('For God so loved the world that he gave his only Son', parts.length)).toHaveLength(
      parts.length
    );
  });

  it('builds uppercase ES/EN word-by-word pairs', () => {
    const pairs = buildWordByWordPairs('En el principio', 'In the beginning');
    expect(pairs).toEqual([
      { es: 'EN', en: 'IN' },
      { es: 'EL', en: 'THE' },
      { es: 'PRINCIPIO', en: 'BEGINNING' },
    ]);
  });
});
