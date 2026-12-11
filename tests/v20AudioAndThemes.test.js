import { describe, it, expect, vi } from 'vitest';

vi.mock('@xenova/transformers', () => ({
  pipeline: vi.fn(),
  env: { backends: { onnx: { wasm: {} } } },
}));

import {
  detectBibleReferences,
  detectThematicConnections,
  extractSermonTopics,
} from '../src/modules/asistente/sermonDetector.js';
import {
  AUDIO_PROFILES,
  LOCAL_IA_MODELS,
  detectHardwareTier,
  computeAdaptiveWindow,
  trimSilence16k,
  resampleTo16k,
} from '../src/modules/asistente/LiveAudioAssistant.jsx';
import {
  prepareSpeechPcm,
  HALLUCINATION_RE,
} from '../src/modules/asistente/localWhisperWorker.js';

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

  it('defines distinct low-latency Voz (noise-suppressed + vocal DSP) and Mixto audio profiles', () => {
    expect(AUDIO_PROFILES.voz.noiseSuppression).toBe(true);
    expect(AUDIO_PROFILES.voz.echoCancellation).toBe(true);
    expect(AUDIO_PROFILES.voz.highpassHz).toBeGreaterThan(0);
    expect(AUDIO_PROFILES.voz.lowpassHz).toBeGreaterThan(AUDIO_PROFILES.voz.highpassHz);
    expect(AUDIO_PROFILES.voz.compressor).toBe(true);
    expect(AUDIO_PROFILES.voz.minMs).toBeLessThan(AUDIO_PROFILES.mixto.minMs);
    expect(AUDIO_PROFILES.voz.maxMs).toBeLessThan(AUDIO_PROFILES.mixto.maxMs);
    expect(AUDIO_PROFILES.voz.overlapMs).toBeGreaterThan(0);

    expect(AUDIO_PROFILES.mixto.noiseSuppression).toBe(false);
    expect(AUDIO_PROFILES.mixto.echoCancellation).toBe(false);
    expect(AUDIO_PROFILES.mixto.compressor).toBe(false);
    expect(AUDIO_PROFILES.mixto.highpassHz).toBe(0);
  });

  it('adapts Whisper model tier and VAD window lightly between basic and advanced PCs', () => {
    expect(LOCAL_IA_MODELS.auto).toBeDefined();
    expect(detectHardwareTier({ hardwareConcurrency: 2, deviceMemory: 4 })).toBe('tiny');
    expect(detectHardwareTier({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe('tiny');
    expect(detectHardwareTier({ hardwareConcurrency: 8, deviceMemory: 16 })).toBe('base');

    const fastWin = computeAdaptiveWindow(AUDIO_PROFILES.voz, 0.28);
    const slowWin = computeAdaptiveWindow(AUDIO_PROFILES.voz, 0.9);
    expect(fastWin.maxMs).toBeLessThan(AUDIO_PROFILES.voz.maxMs);
    expect(slowWin.maxMs).toBeGreaterThan(AUDIO_PROFILES.voz.maxMs);
  });

  it('trims leading/trailing dead air, normalizes quiet pulpit speech, and skips near-silence', () => {
    const raw = new Float32Array(8000);
    // Insert quiet spoken burst in the middle (samples 2500..4500)
    for (let i = 2500; i < 4500; i += 1) {
      raw[i] = 0.08 * Math.sin(i * 0.25);
    }
    const trimmed = trimSilence16k(raw, 0.0085, 400);
    expect(trimmed.length).toBeLessThan(raw.length);
    expect(trimmed.length).toBeGreaterThanOrEqual(2000);

    const normalized = prepareSpeechPcm(trimmed);
    expect(normalized).not.toBeNull();
    const maxBefore = Math.max(...Array.from(trimmed, (v) => Math.abs(v)));
    const maxAfter = Math.max(...Array.from(normalized, (v) => Math.abs(v)));
    expect(maxAfter).toBeGreaterThan(maxBefore);

    // Pure background hiss below 0.004 is discarded in 0ms
    const nearSilent = new Float32Array(4000).fill(0.001);
    expect(prepareSpeechPcm(nearSilent)).toBeNull();

    // Common Whisper silence hallucinations are filtered out
    expect(HALLUCINATION_RE.test('Subtítulos realizados por la comunidad de Amara.org')).toBe(true);
    expect(HALLUCINATION_RE.test('Hebreos capítulo once versículo uno')).toBe(false);
  });

  it('passes through native 16kHz buffers directly and downsamples 48kHz accurately', () => {
    const chunk16 = new Float32Array(1600).fill(0.25);
    const sameRate = resampleTo16k([chunk16], 16000);
    expect(sameRate.length).toBe(1600);

    const chunk48 = new Float32Array(4800).fill(0.25);
    const downsampled = resampleTo16k([chunk48], 48000);
    expect(downsampled.length).toBe(1600);
    expect(downsampled[800]).toBeCloseTo(0.25, 4);
  });
});
