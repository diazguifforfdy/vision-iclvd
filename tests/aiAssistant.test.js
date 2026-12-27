import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_BIBLICAL_PROMPT,
  cleanWhisperHallucinations,
  isAllowedAiEndpoint,
  resolveChatEndpoint,
  buildSttChain,
  buildSummaryChain,
  buildSermonSummaryMessages,
  runSttWithFallback,
  runSummaryWithFallback,
} = require('../electron/ipc/aiAssistant.js');

describe('AI Assistant Multi-Proveedor (glosario, SSRF, fallback y resumen)', () => {
  it('filtra alucinaciones típicas de Whisper durante música o silencio', () => {
    const raw = 'Música Aquí estamos para agradecerte, Señor. Gracias por ver el video. Suscríbete al canal. >> Y';
    expect(cleanWhisperHallucinations(raw)).toBe('Aquí estamos para agradecerte, Señor.');
    expect(cleanWhisperHallucinations('>> Y')).toBe('');
    expect(cleanWhisperHallucinations('[Música]')).toBe('');
  });

  it('incluye términos bíblicos clave en el glosario por defecto', () => {
    expect(DEFAULT_BIBLICAL_PROMPT).toContain('Génesis');
    expect(DEFAULT_BIBLICAL_PROMPT).toContain('Apocalipsis');
    expect(DEFAULT_BIBLICAL_PROMPT).toContain('Espíritu Santo');
  });

  it('bloquea rangos IP privados y metadatos cloud (SSRF)', () => {
    expect(isAllowedAiEndpoint('https://api.groq.com/openai/v1/audio/transcriptions')).toBe(true);
    expect(isAllowedAiEndpoint('http://127.0.0.1:8080/inference')).toBe(true);
    expect(isAllowedAiEndpoint('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedAiEndpoint('http://192.168.1.10/api')).toBe(false);
    expect(isAllowedAiEndpoint('http://10.0.0.5/api')).toBe(false);
    expect(isAllowedAiEndpoint('file:///etc/passwd')).toBe(false);
  });

  it('deriva correctamente el endpoint de chat desde Groq u OpenAI', () => {
    expect(resolveChatEndpoint('https://api.groq.com/openai/v1/audio/transcriptions')).toEqual({
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: 'llama-3.3-70b-versatile',
    });
    expect(resolveChatEndpoint('https://api.openai.com/v1/audio/transcriptions')).toEqual({
      url: 'https://api.openai.com/v1/chat/completions',
      model: 'gpt-4o-mini',
    });
    expect(resolveChatEndpoint('https://iclvd-proxy.workers.dev/api/ai/transcribe')).toEqual({
      url: 'https://iclvd-proxy.workers.dev/api/ai/summarize',
      model: 'proxy-auto',
    });
  });

  it('construye cadenas ordenadas para STT y Resumen (Gemini -> Groq -> OpenAI)', () => {
    const sttChain = buildSttChain({
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: 'g-key',
      openaiApiKey: 'o-key',
    });
    expect(sttChain.map((c) => c.provider)).toEqual(['groq', 'openai']);

    const sumChain = buildSummaryChain({
      geminiApiKey: 'gem-key',
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: 'g-key',
      openaiApiKey: 'o-key',
    });
    expect(sumChain.map((c) => c.provider)).toEqual(['gemini', 'groq', 'openai']);
  });

  it('salta automáticamente de Groq (429) a OpenAI en STT', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'Rate limit',
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({ text: 'Porque de tal manera amó Dios al mundo' }),
      });

    const res = await runSttWithFallback(
      {
        audioBytes: new Uint8Array([1, 2, 3, 4]),
        mimeType: 'audio/webm',
        endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
        apiKey: 'g-key',
        openaiApiKey: 'o-key',
        language: 'es',
      },
      mockFetch
    );
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(res).toEqual({
      ok: true,
      provider: 'openai',
      text: 'Porque de tal manera amó Dios al mundo',
    });
  });

  it('salta automáticamente de Gemini (503) a Groq en Resumen IA', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () => 'Unavailable',
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '📌 TÍTULO SUGERIDO: La Fe' } }],
        }),
      });

    const res = await runSummaryWithFallback(
      {
        geminiApiKey: 'gem-key',
        endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
        apiKey: 'g-key',
        canciones: [{ titulo: 'Sublime Gracia' }],
      },
      mockFetch
    );
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('groq');
    expect(res.summary).toContain('La Fe');
  });

  it('construye los mensajes cruzando alabanzas, versículos, mensajes y transcripción', () => {
    const msgs = buildSermonSummaryMessages({
      nombreServicio: 'Culto Dominical',
      predicador: 'Pastor Edwin',
      canciones: [{ titulo: 'Sublime Gracia', tono: 'G' }],
      versiculos: [{ referencia: 'Juan 3:16', texto: 'Porque de tal manera amó Dios...' }],
      mensajes: [{ titulo: 'La Fe Perfecta', texto: 'La fe es la certeza...' }],
      transcripciones: [{ hora: '10:15', texto: 'Hoy hablamos de fe y perseverancia.' }],
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[1].content).toContain('Sublime Gracia (G)');
    expect(msgs[1].content).toContain('Juan 3:16');
    expect(msgs[1].content).toContain('La Fe Perfecta');
    expect(msgs[1].content).toContain('Hoy hablamos de fe y perseverancia.');
  });
});
