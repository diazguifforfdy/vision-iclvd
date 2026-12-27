// Proxy seguro de IA para Vision ICLVD Pro (Cloudflare Worker, cero dependencias).
// Las claves API viven SOLO en las variables secretas del servidor (wrangler secret put ...),
// jamás dentro del instalador .exe ni en el repositorio de GitHub.
//
// Variables de entorno / secrets requeridos:
// - PRO_LICENSE_TOKENS : lista separada por comas de tokens válidos de iglesias Pro (ej: "igl-1:xxx,igl-2:yyy")
// - GROQ_API_KEY       : opcional (primario STT + respaldo LLM)
// - GEMINI_API_KEY     : opcional (primario LLM para resúmenes largos)
// - OPENAI_API_KEY     : opcional (respaldo final STT + LLM)
// - ALLOWED_ORIGIN     : opcional (ej: "https://vision-iclvd.vercel.app" para CORS restringido)

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_STT_PER_MIN = 25;
const RATE_MAX_SUMMARY_PER_MIN = 6;
const RATE_MAX_TRANSLATE_PER_MIN = 40;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB por chunk
const MAX_JSON_BYTES = 256 * 1024; // 256 KB

const ALLOWED_TARGET_LANGS = new Set(['English', 'Portuguese', 'French', 'German', 'Italian']);
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);
const ALLOWED_AUDIO_MIMES = /^(?:audio\/(?:webm|wav|mpeg|mp3|ogg|mp4|m4a|flac)|application\/octet-stream)/i;

const textEncoder = new TextEncoder();
const rateBuckets = new Map();

function corsHeaders(request, env) {
  const origin = request?.headers?.get('Origin') || '';
  const allowedOrigin = String(env?.ALLOWED_ORIGIN || '').trim();
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  };
  if (allowedOrigin && origin === allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function constantTimeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  const len = Math.max(sA.length, sB.length);
  let diff = sA.length ^ sB.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (sA.charCodeAt(i) || 0) ^ (sB.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function hashClientId(token) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(token));
    return Array.from(new Uint8Array(digest).slice(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return token.slice(0, 48);
  }
}

async function verifyLicense(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const allowedRaw = String(env.PRO_LICENSE_TOKENS || '');
  const allowedList = allowedRaw.split(',').map((t) => t.trim()).filter(Boolean);
  for (const allowed of allowedList) {
    if (constantTimeEqual(token, allowed)) {
      return hashClientId(token);
    }
  }
  return null;
}

function checkRateLimit(key, maxPerMin) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || { count: 0, resetAt: now + RATE_WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_WINDOW_MS;
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 1000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  return bucket.count <= maxPerMin;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleTranscribe(request, env, clientId, extraHeaders) {
  if (!checkRateLimit(`stt:${clientId}`, RATE_MAX_STT_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite por minuto alcanzado. Reintenta en unos segundos.' }, 429, extraHeaders);
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_AUDIO_BYTES) {
    return jsonResponse({ ok: false, error: 'El fragmento de audio excede 10 MB.' }, 413, extraHeaders);
  }

  let incomingForm;
  try {
    incomingForm = await request.formData();
  } catch {
    return jsonResponse({ ok: false, error: 'Formulario multipart inválido.' }, 400, extraHeaders);
  }

  const file = incomingForm.get('file');
  if (!file || typeof file === 'string') {
    return jsonResponse({ ok: false, error: 'Falta archivo de audio.' }, 400, extraHeaders);
  }
  if (Number(file.size || 0) > MAX_AUDIO_BYTES) {
    return jsonResponse({ ok: false, error: 'El archivo de audio excede 10 MB.' }, 413, extraHeaders);
  }
  if (file.type && !ALLOWED_AUDIO_MIMES.test(file.type)) {
    return jsonResponse({ ok: false, error: 'Formato de audio no permitido.' }, 400, extraHeaders);
  }

  const rawLang = String(incomingForm.get('language') || 'es').trim().toLowerCase();
  const language = /^[a-z]{2}(?:-[a-z]{2})?$/.test(rawLang) || rawLang === 'auto' ? rawLang : 'es';
  const prompt = String(incomingForm.get('prompt') || '').slice(0, 800);

  const providers = [];
  if (env.GROQ_API_KEY) {
    providers.push({
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/audio/transcriptions',
      key: env.GROQ_API_KEY,
      model: 'whisper-large-v3-turbo',
    });
  }
  if (env.OPENAI_API_KEY) {
    providers.push({
      name: 'openai',
      url: 'https://api.openai.com/v1/audio/transcriptions',
      key: env.OPENAI_API_KEY,
      model: 'whisper-1',
    });
  }

  if (!providers.length) {
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores STT configurados.' }, 503, extraHeaders);
  }

  let lastError = 'Error al transcribir.';
  for (const p of providers) {
    try {
      const form = new FormData();
      form.append('file', file, file.name || 'chunk.webm');
      form.append('model', p.model);
      form.append('response_format', 'json');
      if (language && language !== 'auto') form.append('language', language);
      if (prompt) form.append('prompt', prompt);

      const resp = await fetchWithTimeout(
        p.url,
        { method: 'POST', headers: { Authorization: `Bearer ${p.key}` }, body: form },
        12000
      );
      if (!resp.ok) {
        lastError = `STT ${p.name} HTTP ${resp.status}`;
        continue;
      }
      const data = await resp.json();
      return jsonResponse({ ok: true, provider: p.name, text: String(data.text || '').trim() }, 200, extraHeaders);
    } catch (err) {
      console.error(`[proxy:stt:${p.name}]`, err?.name || 'error');
      lastError = `Timeout/error en ${p.name}`;
    }
  }
  return jsonResponse({ ok: false, shouldFallback: true, error: lastError }, 502, extraHeaders);
}

async function handleSummarize(request, env, clientId, extraHeaders) {
  if (!checkRateLimit(`sum:${clientId}`, RATE_MAX_SUMMARY_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite de resúmenes por minuto alcanzado.' }, 429, extraHeaders);
  }

  const rawText = await request.text();
  if (textEncoder.encode(rawText).byteLength > MAX_JSON_BYTES) {
    return jsonResponse({ ok: false, error: 'Payload demasiado grande.' }, 413, extraHeaders);
  }

  let payload;
  try {
    payload = JSON.parse(rawText || '{}');
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido.' }, 400, extraHeaders);
  }

  const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
  const messages = rawMessages
    .filter((m) => m && ALLOWED_ROLES.has(m.role) && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content }));
  if (!messages.length) {
    return jsonResponse({ ok: false, error: 'Falta campo messages válido.' }, 400, extraHeaders);
  }

  const chain = [];
  if (env.GEMINI_API_KEY) chain.push({ name: 'gemini', type: 'gemini', key: env.GEMINI_API_KEY, model: 'gemini-2.0-flash' });
  if (env.GROQ_API_KEY) chain.push({ name: 'groq', type: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: 'llama-3.3-70b-versatile' });
  if (env.OPENAI_API_KEY) chain.push({ name: 'openai', type: 'openai', url: 'https://api.openai.com/v1/chat/completions', key: env.OPENAI_API_KEY, model: 'gpt-4o-mini' });

  if (!chain.length) {
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores LLM configurados.' }, 503, extraHeaders);
  }

  let lastError = 'Error al generar resumen.';
  for (const p of chain) {
    try {
      if (p.type === 'gemini') {
        const systemMsg = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
        const userContents = messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.key },
            body: JSON.stringify({
              ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
              contents: userContents,
              generationConfig: { temperature: 0.3, maxOutputTokens: 900 },
            }),
          },
          25000
        );
        if (!resp.ok) {
          lastError = `Gemini HTTP ${resp.status}`;
          continue;
        }
        const json = await resp.json();
        const text = (json?.candidates?.[0]?.content?.parts || []).map((part) => part?.text || '').join('').trim();
        if (text) return jsonResponse({ ok: true, provider: 'gemini', model: p.model, summary: text }, 200, extraHeaders);
        lastError = 'Gemini devolvió respuesta vacía.';
        continue;
      }

      const resp = await fetchWithTimeout(
        p.url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model: p.model, temperature: 0.3, max_tokens: 900, messages }),
        },
        25000
      );
      if (!resp.ok) {
        lastError = `${p.name} HTTP ${resp.status}`;
        continue;
      }
      const json = await resp.json();
      const text = String(json?.choices?.[0]?.message?.content || '').trim();
      if (text) return jsonResponse({ ok: true, provider: p.name, model: p.model, summary: text }, 200, extraHeaders);
      lastError = `${p.name} devolvió respuesta vacía.`;
    } catch (err) {
      console.error(`[proxy:sum:${p.name}]`, err?.name || 'error');
      lastError = `Timeout/error en ${p.name}`;
    }
  }

  return jsonResponse({ ok: false, error: lastError }, 502, extraHeaders);
}

async function handleTranslate(request, env, clientId, extraHeaders) {
  if (!checkRateLimit(`tr:${clientId}`, RATE_MAX_TRANSLATE_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite de traducción por minuto alcanzado.' }, 429, extraHeaders);
  }

  let body;
  try {
    const raw = await request.text();
    if (textEncoder.encode(raw).byteLength > MAX_JSON_BYTES) {
      return jsonResponse({ ok: false, error: 'Payload demasiado grande.' }, 413, extraHeaders);
    }
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido.' }, 400, extraHeaders);
  }

  const text = String(body?.text || '').trim().slice(0, 1200);
  const rawLang = String(body?.targetLang || 'English').trim();
  if (!ALLOWED_TARGET_LANGS.has(rawLang)) {
    return jsonResponse({ ok: false, error: 'Idioma de destino no permitido.' }, 400, extraHeaders);
  }
  const targetLang = rawLang;
  if (!text) {
    return jsonResponse({ ok: false, error: 'Falta texto a traducir.' }, 400, extraHeaders);
  }

  const systemPrompt = [
    `You are a faithful, respectful church sermon translator from Spanish into ${targetLang}.`,
    'Translate accurately preserving biblical and doctrinal terminology (e.g., Gracia=Grace, Redención=Redemption, Unción=Anointing, Cordero=Lamb, Tabernáculo=Tabernacle, Aleluya=Hallelujah, Amén=Amen).',
    'Output ONLY the translation with no extra notes or quotation marks.',
  ].join(' ');

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: text },
  ];

  const chain = [];
  if (env.GEMINI_API_KEY) {
    chain.push({ name: 'gemini', type: 'gemini', key: env.GEMINI_API_KEY, model: 'gemini-2.0-flash' });
  }
  if (env.GROQ_API_KEY) {
    chain.push({ name: 'groq', type: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: 'llama-3.3-70b-versatile' });
  }
  if (env.OPENAI_API_KEY) {
    chain.push({ name: 'openai', type: 'openai', url: 'https://api.openai.com/v1/chat/completions', key: env.OPENAI_API_KEY, model: 'gpt-4o-mini' });
  }

  if (!chain.length) {
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores LLM configurados.' }, 503, extraHeaders);
  }

  let lastError = 'Error al traducir.';
  for (const p of chain) {
    try {
      if (p.type === 'gemini') {
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.key },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text }] }],
              generationConfig: { temperature: 0.15, maxOutputTokens: 350 },
            }),
          },
          12000
        );
        if (!resp.ok) { lastError = `Gemini HTTP ${resp.status}`; continue; }
        const json = await resp.json();
        const translated = (json?.candidates?.[0]?.content?.parts || []).map((part) => part?.text || '').join('').trim();
        if (translated) return jsonResponse({ ok: true, provider: 'gemini', model: p.model, translation: translated }, 200, extraHeaders);
        continue;
      }

      const resp = await fetchWithTimeout(
        p.url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model: p.model, temperature: 0.15, max_tokens: 350, messages }),
        },
        12000
      );
      if (!resp.ok) { lastError = `${p.name} HTTP ${resp.status}`; continue; }
      const json = await resp.json();
      const translated = String(json?.choices?.[0]?.message?.content || '').trim();
      if (translated) return jsonResponse({ ok: true, provider: p.name, model: p.model, translation: translated }, 200, extraHeaders);
    } catch (err) {
      console.error(`[proxy:tr:${p.name}]`, err?.name || 'error');
      lastError = `Timeout/error en ${p.name}`;
    }
  }

  return jsonResponse({ ok: false, error: lastError }, 502, extraHeaders);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const extraHeaders = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: extraHeaders });
    }

    if (request.method === 'GET' && url.pathname === '/api/ai/health') {
      return jsonResponse({
        ok: true,
        service: 'vision-iclvd-ai-proxy',
        sttConfigured: Boolean(env.GROQ_API_KEY || env.OPENAI_API_KEY),
        llmConfigured: Boolean(env.GEMINI_API_KEY || env.GROQ_API_KEY || env.OPENAI_API_KEY),
      }, 200, extraHeaders);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405, extraHeaders);
    }

    const clientId = await verifyLicense(request, env);
    if (!clientId) {
      return jsonResponse({ ok: false, error: 'Token de licencia Pro inválido o faltante.' }, 401, extraHeaders);
    }

    if (url.pathname === '/api/ai/transcribe') {
      return handleTranscribe(request, env, clientId, extraHeaders);
    }
    if (url.pathname === '/api/ai/summarize') {
      return handleSummarize(request, env, clientId, extraHeaders);
    }
    if (url.pathname === '/api/ai/translate') {
      return handleTranslate(request, env, clientId, extraHeaders);
    }

    return jsonResponse({ ok: false, error: 'Endpoint no encontrado.' }, 404, extraHeaders);
  },
};
