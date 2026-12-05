import { describe, it, expect, beforeAll } from 'vitest';
import {
  parseLyricsToStanzas,
  extraerEstrofasDetalladas,
  extraerEstrofasDeCancion,
} from '../src/utils/songUtils';
import { buildBibleIndex, matchLiveBibleReading, suggestBible } from '../src/searchBible';
import { detectSungSong } from '../src/modules/asistente/autoFollowEngine';

describe('v1.7.0 Editor de Letras y Etiquetas de Sección', () => {
  it('separa ESTROFA:, CORO: y PUENTE: sin dejarlos mezclados dentro de la letra', () => {
    const raw = `ESTROFA:
Mi confianza está puesta en nada menos
que en la sangre y la justicia del Señor

CORO:
En Cristo la roca firme estoy
Todo otro suelo es arena

PUENTE:
Cuando Él venga con trompeta`;

    const stanzas = parseLyricsToStanzas(raw);
    expect(stanzas).toHaveLength(3);
    expect(stanzas[0]).toEqual({
      tipo: 'Estrofa 1',
      texto: 'Mi confianza está puesta en nada menos\nque en la sangre y la justicia del Señor',
    });
    expect(stanzas[1].tipo).toBe('Coro');
    expect(stanzas[1].texto).not.toContain('CORO:');
    expect(stanzas[2].tipo).toBe('Puente');
  });

  it('limpia canciones ya guardadas que tenían ESTROFA:/CORO: incrustado dentro de item.texto', () => {
    const legacySong = {
      titulo: 'Mi confianza',
      estrofas: [
        { tipo: 'ESTROFA 1', texto: 'ESTROFA:\nMi confianza está puesta en nada menos' },
        { tipo: 'ESTROFA 2', texto: 'CORO:\nEn Cristo la roca firme estoy' },
      ],
    };
    const detailed = extraerEstrofasDetalladas(legacySong);
    expect(detailed[0]).toEqual({ tipo: 'Estrofa 1', texto: 'Mi confianza está puesta en nada menos' });
    expect(detailed[1]).toEqual({ tipo: 'Coro', texto: 'En Cristo la roca firme estoy' });

    const plain = extraerEstrofasDeCancion(legacySong);
    expect(plain[0]).toBe('Mi confianza está puesta en nada menos');
    expect(plain[1]).toBe('En Cristo la roca firme estoy');
  });
});

describe('v1.7.0 Detector Bíblico en Vivo y Alabanzas', () => {
  beforeAll(() => {
    buildBibleIndex([
      {
        book: 'Éxodo',
        chapters: [
          { chapter: 9, verses: Array.from({ length: 16 }, (_, i) => i === 15 ? 'Y a la verdad yo te he puesto para mostrar en ti mi poder, y para que mi nombre sea anunciado en toda la tierra.' : 'Texto') },
        ],
      },
      {
        book: 'Isaías',
        chapters: [
          { chapter: 52, verses: Array.from({ length: 7 }, (_, i) => i === 6 ? '¡Cuán hermosos son sobre los montes los pies del que trae alegres nuevas, del que anuncia la paz, del que trae nuevas del bien!' : 'Texto') },
        ],
      },
    ]);
  });

  it('detecta lectura bíblica en vivo de Isaías 52:7 aunque no se mencione la cita', () => {
    const matches = matchLiveBibleReading('cuan hermosos son sobre los montes los pies del que trae alegres nuevas del que anuncia la paz');
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].ref).toBe('Isaías 52:7');
    expect(matches[0].confidence).toBe('lectura');
  });

  it('prioriza versículos con mayor coincidencia multi-término en suggestBible', () => {
    const res = suggestBible('anuncia paz montes alegres', 3);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].libro).toBe('Isaías');
    expect(res[0].capitulo).toBe(52);
    expect(res[0].numero).toBe(7);
  });

  it('detecta alabanza cantada usando extraerLetraCancion', () => {
    const songs = [
      { titulo: 'Solo Habrá Paz', letra: 'Habrá paz en el valle para mí\nSeñor Jesús mi salvador' },
      { titulo: 'Roca Firme', estrofas: [{ tipo: 'Coro', texto: 'En Cristo la roca firme estoy' }] },
    ];
    const detected = detectSungSong('en cristo la roca firme estoy', songs, 2);
    expect(detected.length).toBeGreaterThan(0);
    expect(detected[0].song.titulo).toBe('Roca Firme');
  });
});
