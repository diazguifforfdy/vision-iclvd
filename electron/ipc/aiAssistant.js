// Servicio IPC de IA (Transcripción Cloud Whisper con glosario bíblico + Resumen Inteligente del Culto).
// Protege contra SSRF hacia metadatos/red interna, nunca registra claves API y usa timeouts estrictos
// para permitir fallback inmediato a Whisper Local si Starlink/internet falla durante el servicio.

const DEFAULT_BIBLICAL_PROMPT = [
  'Predicación cristiana evangélica en español.',
  'Libros y lugares bíblicos: Génesis, Éxodo, Levítico, Deuteronomio, Salmos, Proverbios, Isaías, Jeremías, Ezequiel, Daniel,',
  'Mateo, Marcos, Lucas, Juan, Hechos, Romanos, Corintios, Gálatas, Efesios, Filipenses, Colosenses, Tesalonicenses,',
  'Timoteo, Hebreos, Santiago, Pedro, Apocalipsis, Jerusalén, Getsemaní, Nazaret, Galilea, Sinaí, Nínive, Belén.',
  'Términos: Jesucristo, Espíritu Santo, Reina Valera 1960, Tabernáculo, Avivamiento, Arrebatamiento, Santificación, Fe, Gracia.',
].join(' ');

function isBlockedPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

function isAllowedAiEndpoint(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (isBlockedPrivateHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function resolveChatEndpoint(whisperOrChatEndpoint, requestedModel) {
  const raw = String(whisperOrChatEndpoint || '').trim();
  if (/\/chat\/completions\/?$/i.test(raw)) {
    return { url: raw, model: requestedModel || 'llama-3.3-70b-versatile' };
  }
  if (/api\.groq\.com/i.test(raw)) {
    return {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: requestedModel || 'llama-3.3-70b-versatile',
    };
  }
  if (/api\.openai\.com/i.test(raw)) {
    return {
      url: 'https://api.openai.com/v1/chat/completions',
      model: requestedModel || 'gpt-4o-mini',
    };
  }
  // Endpoint compatible OpenAI genérico: reemplaza /audio/transcriptions por /chat/completions
  if (/\/audio\/transcriptions\/?$/i.test(raw)) {
    return {
      url: raw.replace(/\/audio\/transcriptions\/?$/i, '/chat/completions'),
      model: requestedModel || 'gpt-4o-mini',
    };
  }
  return {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: requestedModel || 'llama-3.3-70b-versatile',
  };
}

function buildSermonSummaryMessages(payload = {}) {
  const canciones = Array.isArray(payload.canciones)
    ? payload.canciones.map((c) => `- ${c.titulo}${c.tono ? ` (${c.tono})` : ''}`).join('\n')
    : '';
  const versiculos = Array.isArray(payload.versiculos)
    ? payload.versiculos.map((v) => `- ${v.referencia}: ${String(v.texto || '').slice(0, 220)}`).join('\n')
    : '';
  const mensajes = Array.isArray(payload.mensajes)
    ? payload.mensajes.map((m) => `- ${m.titulo || m.codigo || 'Mensaje'}: ${String(m.texto || '').slice(0, 240)}`).join('\n')
    : '';
  const transcripcion = Array.isArray(payload.transcripciones)
    ? payload.transcripciones.map((t) => `[${t.hora || ''}] ${t.texto || ''}`).join('\n').slice(-18000)
    : String(payload.transcripcionTexto || '').slice(-18000);

  const systemPrompt = [
    'Eres un asistente editorial experto para iglesias cristianas de habla hispana.',
    'Tu tarea es redactar un resumen claro, fiel, reverente y listo para compartir con la congregación en español.',
    'NO inventes versículos ni hechos que no aparezcan en el material entregado.',
    'Usa exactamente esta estructura compacta:',
    '📌 TÍTULO SUGERIDO: ...',
    '🎯 IDEA CENTRAL: (2 a 3 líneas)',
    '• PUNTOS CLAVE: (3 a 5 viñetas claras)',
    '📖 CITAS DESTACADAS: (versículos o citas del mensaje mencionadas)',
    '🙏 APLICACIÓN / CONCLUSIÓN: (1 a 2 líneas para animar a la iglesia)',
  ].join('\n');

  const userContent = [
    `Servicio: ${payload.nombreServicio || 'Servicio General'}`,
    payload.predicador ? `Predicador: ${payload.predicador}` : '',
    payload.temaServicio ? `Tema indicado: ${payload.temaServicio}` : '',
    canciones ? `\nALABANZAS ENTONADAS:\n${canciones}` : '',
    versiculos ? `\nVERSÍCULOS PROYECTADOS:\n${versiculos}` : '',
    mensajes ? `\nCITAS DE MENSAJES:\n${mensajes}` : '',
    transcripcion ? `\nTRANSCRIPCIÓN DEL SERMÓN:\n${transcripcion}` : '',
    payload.notasActuales ? `\nNOTAS DEL OPERADOR:\n${payload.notasActuales}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ];
}

function registerAiAssistantHandlers({ ipcMain }) {
  ipcMain.handle('audio/transcribe', async (_event, payload) => {
    try {
      const { audioBytes, mimeType, endpoint, apiKey, model, language, prompt } = payload || {};
      if (!endpoint || !isAllowedAiEndpoint(endpoint)) {
        return { ok: false, error: 'URL de servidor Whisper no válida.', shouldFallback: true };
      }
      if (!audioBytes || !audioBytes.length) {
        return { ok: true, text: '' };
      }

      const buffer = Buffer.from(audioBytes);
      const ext = String(mimeType || '').includes('wav') ? 'wav' : 'webm';
      const blob = new Blob([buffer], { type: mimeType || 'audio/webm' });

      const form = new FormData();
      form.append('file', blob, `chunk.${ext}`);
      if (model) form.append('model', String(model));
      if (language && language !== 'auto') form.append('language', String(language));
      form.append('response_format', 'json');
      const finalPrompt = String(prompt || DEFAULT_BIBLICAL_PROMPT).trim().slice(0, 800);
      if (finalPrompt) form.append('prompt', finalPrompt);

      const headers = {};
      if (apiKey && String(apiKey).trim()) {
        headers.Authorization = `Bearer ${String(apiKey).trim()}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let resp;
      try {
        resp = await fetch(String(endpoint), {
          method: 'POST',
          headers,
          body: form,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!resp.ok) {
        const detail = await resp.text().catch(() => '');
        return {
          ok: false,
          status: resp.status,
          shouldFallback: true,
          error: `Error STT (${resp.status}): ${detail.slice(0, 140)}`,
        };
      }

      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = await resp.json();
        return { ok: true, text: String(json.text || json.transcript || '').trim() };
      }
      const text = await resp.text();
      return { ok: true, text: String(text || '').trim() };
    } catch (err) {
      return {
        ok: false,
        shouldFallback: true,
        error: err?.name === 'AbortError' ? 'Tiempo de espera agotado en transcripción.' : (err.message || String(err)),
      };
    }
  });

  ipcMain.handle('ai/summarize-sermon', async (_event, payload) => {
    try {
      const apiKey = String(payload?.apiKey || '').trim();
      if (!apiKey) {
        return {
          ok: false,
          error: 'Configura tu clave API (Groq u OpenAI) en el Asistente de Audio para generar el resumen con IA.',
        };
      }

      const { url, model } = resolveChatEndpoint(payload?.endpoint, payload?.chatModel);
      if (!isAllowedAiEndpoint(url)) {
        return { ok: false, error: 'URL de IA no válida o bloqueada por seguridad.' };
      }

      const hasContent =
        (Array.isArray(payload?.transcripciones) && payload.transcripciones.length > 0) ||
        (Array.isArray(payload?.versiculos) && payload.versiculos.length > 0) ||
        (Array.isArray(payload?.mensajes) && payload.mensajes.length > 0) ||
        (Array.isArray(payload?.canciones) && payload.canciones.length > 0) ||
        Boolean(String(payload?.notasActuales || '').trim());

      if (!hasContent) {
        return { ok: false, error: 'No hay contenido suficiente del culto todavía para resumir.' };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      let resp;
      try {
        resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.3,
            max_tokens: 900,
            messages: buildSermonSummaryMessages(payload),
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!resp.ok) {
        const detail = await resp.text().catch(() => '');
        return { ok: false, error: `Error de IA (${resp.status}): ${detail.slice(0, 160)}` };
      }

      const json = await resp.json();
      const summaryText = String(json?.choices?.[0]?.message?.content || '').trim();
      if (!summaryText) {
        return { ok: false, error: 'La IA devolvió una respuesta vacía.' };
      }
      return { ok: true, summary: summaryText, model };
    } catch (err) {
      return {
        ok: false,
        error: err?.name === 'AbortError' ? 'Tiempo de espera agotado al generar el resumen.' : (err.message || String(err)),
      };
    }
  });
}

module.exports = {
  DEFAULT_BIBLICAL_PROMPT,
  isAllowedAiEndpoint,
  resolveChatEndpoint,
  buildSermonSummaryMessages,
  registerAiAssistantHandlers,
};
