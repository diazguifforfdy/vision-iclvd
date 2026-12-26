import { describe, it, expect } from 'vitest';
import { getDiatonicScaleTable } from '../src/utils/chords.js';
import { buildSongPack, parseSongPack, slugifySongFilename } from '../src/utils/songPack.js';

describe('Escala diatónica y grados (I-VII)', () => {
  it('genera tabla mayor en F con equivalencia americana y latina', () => {
    const table = getDiatonicScaleTable('F');
    expect(table.isMinor).toBe(false);
    expect(table.keyName).toBe('F Mayor');
    expect(table.degrees).toHaveLength(7);
    expect(table.degrees.map((d) => d.roman)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']);
    expect(table.degrees.map((d) => d.en)).toEqual(['F', 'Gm', 'Am', 'Bb', 'C', 'Dm', 'Edim']);
    expect(table.degrees.map((d) => d.es)).toEqual(['Fa', 'Solm', 'Lam', 'Sib', 'Do', 'Rem', 'Mi dis']);
  });

  it('genera tabla menor en Am correctamente', () => {
    const table = getDiatonicScaleTable('Am');
    expect(table.isMinor).toBe(true);
    expect(table.degrees[0]).toMatchObject({ roman: 'i', en: 'Am', type: 'Menor' });
    expect(table.degrees[2]).toMatchObject({ roman: 'III', en: 'C', type: 'Mayor' });
  });
});

describe('Paquetes portables offline (.vision-song.json)', () => {
  it('serializa y reimporta una alabanza preservando acordes ChordPro', () => {
    const pack = buildSongPack({
      titulo: 'Te Loamos ¡Oh Dios!',
      autor: 'Himnario',
      tono: 'F',
      categoria: 'Adoración',
      letra: '[F]Te loamos ¡Oh Dios!\nCon u[C]nánime [F]voz',
    });

    const parsed = parseSongPack(JSON.stringify(pack));
    expect(parsed.ok).toBe(true);
    expect(parsed.songs).toHaveLength(1);
    expect(parsed.songs[0].titulo).toBe('Te Loamos ¡Oh Dios!');
    expect(parsed.songs[0].tono).toBe('F');
    expect(parsed.songs[0].letra).toContain('[F]Te loamos');
  });

  it('rechaza JSON inválido o sin alabanzas', () => {
    expect(parseSongPack('{bad json').ok).toBe(false);
    expect(parseSongPack({}).ok).toBe(false);
    expect(parseSongPack({ songs: [] }).ok).toBe(false);
  });

  it('limpia nombres de archivo con acentos y símbolos', () => {
    expect(slugifySongFilename('1.- Te Loamos ¡Oh Dios! Canción')).toBe('1-te-loamos-oh-dios-cancion');
  });
});
