// Servicio IPC de IA Multi-Proveedor (Groq / Google Gemini / OpenAI) con cadena de respaldo automática.
// - STT: primario (Groq u endpoint configurado) -> respaldo opcional OpenAI -> signal shouldFallback para Whisper Local.
// - Resumen LLM: Google Gemini (sermones largos) -> Groq Llama -> OpenAI (respaldo).
// - Seguridad: defensa SSRF, claves siempre en headers (nunca en query string ni logs) y timeouts estrictos.

const DEFAULT_BIBLICAL_PROMPT = [
  'Predicación cristiana evangélica en español.',
  'Libros y lugares bíblicos: Génesis, Éxodo, Levítico, Deuteronomio, Salmos, Proverbios, Isaías, Jeremías, Ezequiel, Daniel,',
  'Mateo, Marcos, Lucas, Juan, Hechos, Romanos, Corintios, Gálatas, Efesios, Filipenses, Colosenses, Tesalonicenses,',
  'Timoteo, Hebreos, Santiago, Pedro, Apocalipsis, Jerusalén, Getsemaní, Nazaret, Galilea, Sinaí, Nínive, Belén.',
  'Términos: Jesucristo, Espíritu Santo, Reina Valera 1960, Tabernáculo, Avivamiento, Arrebatamiento, Santificación, Fe, Gracia.',
].join(' ');

const HALLUCINATION_PATTERNS = [
  /gracias por ver el v[ií]deo\.?/gi,
  /suscr[ií]bete al canal\.?/gi,
  /l[ií]bete al canal\.?/gi,
  /aprende en la pr[oó]xima\.?/gi,
  /aprende en la ciudad de m[eé]xico\.?/gi,
  /subt[ií]tulos (?:realizados|creados|hechos) por[^.]*\.?/gi,
  /amara\.org/gi,
  /\[(?:m[uú]sica|music|aplausos|risas)\]/gi,
  /(?:^|\s)>>+\s*(?:[A-Za-zÁÉÍÓÚÑáéíóúñ]\s*)?$/g,
  /(?:^|\s)>>+\s*/g,
];

function cleanWhisperHallucinations(raw) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  for (const re of HALLUCINATION_PATTERNS) {
    text = text.replace(re, ' ');
  }
  text = text.replace(/\b(?:m[uú]sica|music)\b/gi, ' ');
  text = text.replace(/\s+/g, ' ').replace(/^[.,;:!?\s-]+/, '').trim();
  // Si solo quedaron 1-2 letras sueltas (ej. "Y") descartar
  if (text.length < 3) return '';
  return text;
}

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
  if (/\/api\/ai\/transcribe\/?$/i.test(raw)) {
    return {
      url: raw.replace(/\/api\/ai\/transcribe\/?$/i, '/api/ai/summarize'),
      model: requestedModel || 'proxy-auto',
    };
  }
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

function buildSttChain(payload = {}) {
  const chain = [];
  if (Array.isArray(payload.providers) && payload.providers.length > 0) {
    for (const p of payload.providers) {
      if (p && p.endpoint && isAllowedAiEndpoint(p.endpoint)) {
        chain.push({
          provider: String(p.provider || 'cloud'),
          endpoint: String(p.endpoint),
          apiKey: String(p.apiKey || '').trim(),
          model: String(p.model || '').trim(),
        });
      }
    }
  } else if (payload.endpoint && isAllowedAiEndpoint(payload.endpoint)) {
    const ep = String(payload.endpoint);
    const providerName = /api\.groq\.com/i.test(ep) ? 'groq' : /api\.openai\.com/i.test(ep) ? 'openai' : 'cloud';
    chain.push({
      provider: providerName,
      endpoint: ep,
      apiKey: String(payload.apiKey || '').trim(),
      model: String(payload.model || '').trim(),
    });
  }

  const openaiBackupKey = String(payload.openaiApiKey || '').trim();
  if (openaiBackupKey && !chain.some((c) => c.provider === 'openai')) {
    chain.push({
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: openaiBackupKey,
      model: 'whisper-1',
    });
  }

  return chain;
}

function buildSummaryChain(payload = {}) {
  const chain = [];
  const geminiKey = String(payload.geminiApiKey || '').trim();
  const primaryKey = String(payload.groqApiKey || payload.apiKey || '').trim();
  const openaiKey = String(payload.openaiApiKey || '').trim();

  // 1) Google Gemini (ideal para contexto largo de sermón completo)
  if (geminiKey) {
    chain.push({
      provider: 'gemini',
      type: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
      apiKey: geminiKey,
      model: payload.geminiModel || 'gemini-2.0-flash',
    });
  }

  // 2) Groq / endpoint primario compatible OpenAI
  if (primaryKey) {
    const resolved = resolveChatEndpoint(payload.endpoint, payload.chatModel);
    if (isAllowedAiEndpoint(resolved.url)) {
      const name = /api\.groq\.com/i.test(resolved.url) ? 'groq' : /api\.openai\.com/i.test(resolved.url) ? 'openai' : 'cloud';
      chain.push({
        provider: name,
        type: 'openai-compat',
        url: resolved.url,
        apiKey: primaryKey,
        model: resolved.model,
      });
    }
  }

  // 3) OpenAI como respaldo final si no está ya en la cadena
  if (openaiKey && !chain.some((c) => c.provider === 'openai')) {
    chain.push({
      provider: 'openai',
      type: 'openai-compat',
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: openaiKey,
      model: 'gpt-4o-mini',
    });
  }

  return chain;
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
    ? payload.transcripciones.map((t) => `[${t.hora || ''}] ${t.texto || ''}`).join('\n').slice(-24000)
    : String(payload.transcripcionTexto || '').slice(-24000);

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

async function callSingleStt(target, { buffer, mimeType, ext, language, prompt }, fetchImpl = fetch) {
  const blob = new Blob([buffer], { type: mimeType || 'audio/webm' });
  const form = new FormData();
  form.append('file', blob, `chunk.${ext}`);
  if (target.model) form.append('model', target.model);
  if (language && language !== 'auto') form.append('language', String(language));
  form.append('response_format', 'json');
  if (prompt) form.append('prompt', prompt);

  const headers = {};
  if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetchImpl(target.endpoint, {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: `Error STT (${resp.status}) [${target.provider}]: ${detail.slice(0, 120)}` };
    }
    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await resp.json();
      return { ok: true, provider: target.provider, text: cleanWhisperHallucinations(json.text || json.transcript || '') };
    }
    const text = await resp.text();
    return { ok: true, provider: target.provider, text: cleanWhisperHallucinations(text || '') };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'AbortError'
        ? `Timeout STT [${target.provider}]`
        : `${err?.message || String(err)} [${target.provider}]`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callSingleSummary(target, messages, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    let resp;
    if (target.type === 'gemini') {
      const systemMsg = messages.find((m) => m.role === 'system')?.content || '';
      const userMsg = messages.find((m) => m.role === 'user')?.content || '';
      resp = await fetchImpl(target.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': target.apiKey,
        },
        body: JSON.stringify({
          ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: userMsg }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 900 },
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const detail = await resp.text().catch(() => '');
        return { ok: false, status: resp.status, error: `Error Gemini (${resp.status}): ${detail.slice(0, 140)}` };
      }
      const json = await resp.json();
      const text = (json?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('').trim();
      if (!text) return { ok: false, error: 'Gemini devolvió una respuesta vacía.' };
      return { ok: true, provider: 'gemini', model: target.model, summary: text };
    }

    resp = await fetchImpl(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify({
        model: target.model,
        temperature: 0.3,
        max_tokens: 900,
        messages,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: `Error ${target.provider} (${resp.status}): ${detail.slice(0, 140)}` };
    }
    const json = await resp.json();
    const text = String(json?.choices?.[0]?.message?.content || '').trim();
    if (!text) return { ok: false, error: `${target.provider} devolvió una respuesta vacía.` };
    return { ok: true, provider: target.provider, model: target.model, summary: text };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'AbortError'
        ? `Tiempo de espera agotado [${target.provider}]`
        : `${err?.message || String(err)} [${target.provider}]`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runSttWithFallback(payload, fetchImpl = fetch) {
  const chain = buildSttChain(payload);
  if (!chain.length) {
    return { ok: false, error: 'URL de servidor Whisper no válida.', shouldFallback: true };
  }
  const { audioBytes, mimeType, language, prompt } = payload || {};
  if (!audioBytes || !audioBytes.length) {
    return { ok: true, text: '' };
  }

  const buffer = Buffer.from(audioBytes);
  const ext = String(mimeType || '').includes('wav') ? 'wav' : 'webm';
  const finalPrompt = String(prompt || DEFAULT_BIBLICAL_PROMPT).trim().slice(0, 800);

  let lastError = 'No se pudo transcribir el audio.';
  for (const target of chain) {
    const res = await callSingleStt(target, { buffer, mimeType, ext, language, prompt: finalPrompt }, fetchImpl);
    if (res.ok) return res;
    lastError = res.error || lastError;
  }
  return { ok: false, shouldFallback: true, error: lastError };
}

async function runSummaryWithFallback(payload, fetchImpl = fetch) {
  const chain = buildSummaryChain(payload);
  if (!chain.length) {
    return {
      ok: false,
      error: 'Configura al menos una clave API (Groq, Google Gemini u OpenAI) en el Asistente de Audio.',
    };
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

  const messages = buildSermonSummaryMessages(payload);
  let lastError = 'No se pudo generar el resumen con IA.';
  for (const target of chain) {
    const res = await callSingleSummary(target, messages, fetchImpl);
    if (res.ok) return res;
    lastError = res.error || lastError;
  }
  return { ok: false, error: lastError };
}

function registerAiAssistantHandlers({ ipcMain }) {
  ipcMain.handle('audio/transcribe', async (_event, payload) => runSttWithFallback(payload));
  ipcMain.handle('ai/summarize-sermon', async (_event, payload) => runSummaryWithFallback(payload));
}

module.exports = {
  DEFAULT_BIBLICAL_PROMPT,
  cleanWhisperHallucinations,
  isAllowedAiEndpoint,
  resolveChatEndpoint,
  buildSttChain,
  buildSummaryChain,
  buildSermonSummaryMessages,
  runSttWithFallback,
  runSummaryWithFallback,
  registerAiAssistantHandlers,
};
