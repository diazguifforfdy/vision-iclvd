import { describe, it, expect } from 'vitest';
import {
  buildDeepgramStreamUrl,
  float32ToInt16PCM,
  parseDeepgramMessage,
} from '../src/modules/asistente/deepgramStream';

describe('Deepgram Streaming helpers (tiempo real tipo Zoom)', () => {
  it('construye la URL WebSocket con parámetros de streaming en español', () => {
    const url = buildDeepgramStreamUrl({ model: 'nova-2', language: 'es' });
    expect(url).toContain('wss://api.deepgram.com/v1/listen?');
    expect(url).toContain('model=nova-2');
    expect(url).toContain('language=es');
    expect(url).toContain('smart_format=true');
    expect(url).toContain('interim_results=true');
    expect(url).toContain('encoding=linear16');
    expect(url).toContain('sample_rate=16000');
  });

  it('convierte Float32 [-1, 1] a Int16 PCM con clamping seguro', () => {
    const pcm = float32ToInt16PCM(new Float32Array([-1.5, -1, 0, 0.5, 1, 1.5]));
    expect(pcm).toBeInstanceOf(Int16Array);
    expect(pcm[0]).toBe(-32768);
    expect(pcm[1]).toBe(-32768);
    expect(pcm[2]).toBe(0);
    expect(pcm[3]).toBe(16384);
    expect(pcm[4]).toBe(32767);
    expect(pcm[5]).toBe(32767);
  });

  it('parsea frames interim y final de Deepgram sin lanzar errores', () => {
    const interim = parseDeepgramMessage(JSON.stringify({
      is_final: false,
      channel: { alternatives: [{ transcript: 'Porque de tal manera' }] },
    }));
    expect(interim).toEqual({ text: 'Porque de tal manera', isFinal: false, speechFinal: false });

    const finalMsg = parseDeepgramMessage(JSON.stringify({
      is_final: true,
      speech_final: true,
      channel: { alternatives: [{ transcript: 'Porque de tal manera amó Dios al mundo.' }] },
    }));
    expect(finalMsg.isFinal).toBe(true);
    expect(finalMsg.text).toBe('Porque de tal manera amó Dios al mundo.');

    expect(parseDeepgramMessage('invalid-json')).toEqual({ text: '', isFinal: false, speechFinal: false });
  });
});
