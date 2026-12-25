import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_BIBLICAL_PROMPT,
  isAllowedAiEndpoint,
  resolveChatEndpoint,
  buildSermonSummaryMessages,
} = require('../electron/ipc/aiAssistant.js');

describe('AI Assistant (glosario bíblico, SSRF y resumen de sermón)', () => {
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
