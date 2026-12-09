import { describe, it, expect } from 'vitest';
import {
  detectBibleReferences,
  detectThematicConnections,
  extractSermonTopics,
} from '../src/modules/asistente/sermonDetector.js';
import { AUDIO_PROFILES } from '../src/modules/asistente/LiveAudioAssistant.jsx';

describe('Low-latency Bible detection, audio profiles & cross-linked themes', () => {
  const mockBible = [
    {
      book: 'Hebreos',
      chapters: [
        { chapter: 11, verses: ['Es, pues, la fe la certeza de lo que se espera, la convicción de lo que no se ve.'] },
        { chapter: 6, verses: Array.from({ length: 17 }, (_, i) => `Hebreos 6:${i + 1}`) },
      ],
    },
    {
      book: 'Romanos',
      chapters: [
        { chapter: 4, verses: Array.from({ length: 21 }, (_, i) => `Romanos 4:${i + 1}`) },
      ],
    },
    {
      book: 'Apocalipsis',
      chapters: [
        { chapter: 10, verses: Array.from({ length: 7 }, (_, i) => `Apocalipsis 10:${i + 1}`) },
      ],
    },
  ];

  it('connects unspoken preached themes across Bible verses and Folleto FTS queries', () => {
    const speech =
      'Hoy quiero hablarles de cómo nuestra fe descansa sobre la promesa inmutable que Dios dio a Abraham con plena certeza.';
    const themes = detectThematicConnections(speech, mockBible, 2);
    expect(themes.length).toBeGreaterThanOrEqual(1);
    expect(themes[0].id).toBe('fe-promesa');
    expect(themes[0].verses.some((v) => v.ref === 'Hebreos 11:1')).toBe(true);
    expect(themes[0].folletoQuery).toContain('fe');
    expect(extractSermonTopics(speech).keywords).toContain('fe');
  });

  it('detects explicit Bible citations rapidly from spoken Spanish', () => {
    const refs = detectBibleReferences('abramos en hebreos capitulo 11 versiculo 1 y apocalipsis 10 7', mockBible);
    expect(refs.map((r) => r.ref)).toEqual(expect.arrayContaining(['Hebreos 11:1', 'Apocalipsis 10:7']));
  });

  it('defines distinct low-latency Voz (noise-suppressed) and Mixto audio profiles', () => {
    expect(AUDIO_PROFILES.voz.noiseSuppression).toBe(true);
    expect(AUDIO_PROFILES.voz.highpassHz).toBeGreaterThan(0);
    expect(AUDIO_PROFILES.voz.maxMs).toBeLessThan(AUDIO_PROFILES.mixto.maxMs);

    expect(AUDIO_PROFILES.mixto.noiseSuppression).toBe(false);
    expect(AUDIO_PROFILES.mixto.echoCancellation).toBe(false);
  });
});
