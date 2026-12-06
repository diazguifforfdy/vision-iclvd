import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  correctChurchSpeech,
  detectPrayerSpeech,
  extractRelevantPoints,
} from '../src/modules/asistente/sermonDetector.js';

describe('v1.9.0 Copiloto IA, Puntos Relevantes & OnlineMediaModal', () => {
  it('corrects common church ASR phonetic mistakes', () => {
    const fixed = correctChurchSpeech('con tus senticiones especiales y saburiendo en apocalipsi');
    expect(fixed).toContain('bendiciones');
    expect(fixed).toContain('sabiduría');
    expect(fixed).toContain('Apocalipsis');
  });

  it('detects congregational prayer without suppressing explicit Bible citations', () => {
    expect(detectPrayerSpeech('Señor Jesús te pedimos por cada uno de mis hermanos en el nombre de Cristo')).toBe(true);
    expect(detectPrayerSpeech('Abramos la Biblia en Isaías capítulo 52 versículo 7')).toBe(false);
  });

  it('extracts relevant sermon points while ignoring prayer lines', () => {
    const points = extractRelevantPoints([
      { hora: '19:10', texto: 'Señor Jesús te pedimos que bendigas a cada hermano en esta noche.' },
      { hora: '19:22', texto: 'La fe verdadera descansa sobre la promesa revelada de la Palabra de Dios para la Novia.' },
      { hora: '19:28', texto: 'Cuando leemos Apocalipsis 10:7 vemos que el misterio de Dios será consumado por el Espíritu.' },
    ]);
    expect(points.length).toBeGreaterThanOrEqual(2);
    expect(points.some((p) => p.texto.includes('promesa revelada'))).toBe(true);
    expect(points.some((p) => p.texto.includes('Señor Jesús te pedimos'))).toBe(false);
  });

  it('defaults OnlineMediaModal open prop to true so conditional mounting in App.jsx works', () => {
    const src = fs.readFileSync('src/components/operator/OnlineMediaModal.jsx', 'utf8');
    expect(src).toMatch(/export default function OnlineMediaModal\(\{\s*open\s*=\s*true/);
  });
});
