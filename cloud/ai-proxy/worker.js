// Proxy seguro de IA para Vision ICLVD Pro (Cloudflare Worker, cero dependencias).
// Las claves API viven SOLO en las variables secretas del servidor (wrangler secret put ...),
// jamás dentro del instalador .exe ni en el repositorio de GitHub.
//
// Variables de entorno / secrets requeridos:
// - PRO_LICENSE_TOKENS : lista separada por comas de tokens válidos de iglesias Pro (ej: "igl-1:xxx,igl-2:yyy")
// - GROQ_API_KEY       : opcional (primario STT + respaldo LLM)
// - GEMINI_API_KEY     : opcional (primario LLM para resúmenes largos)
// - OPENAI_API_KEY     : opcional (respaldo final STT + LLM)

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_STT_PER_MIN = 25;
const RATE_MAX_SUMMARY_PER_MIN = 6;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB por chunk
const MAX_JSON_BYTES = 256 * 1024; // 256 KB

const rateBuckets = new Map();

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function constantTimeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (sA.length !== sB.length) return false;
  let diff = 0;
  for (let i = 0; i < sA.length; i += 1) {
    diff |= sA.charCodeAt(i) ^ sB.charCodeAt(i);
  }
  return diff === 0;
}

function verifyLicense(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const allowedRaw = String(env.PRO_LICENSE_TOKENS || '');
  const allowedList = allowedRaw.split(',').map((t) => t.trim()).filter(Boolean);
  for (const allowed of allowedList) {
    if (constantTimeEqual(token, allowed)) {
      return token.slice(0, 24);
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

async function handleTranscribe(request, env, clientId) {
  if (!checkRateLimit(`stt:${clientId}`, RATE_MAX_STT_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite por minuto alcanzado. Reintenta en unos segundos.' }, 429);
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_AUDIO_BYTES) {
    return jsonResponse({ ok: false, error: 'El fragmento de audio excede 10 MB.' }, 413);
  }

  const incomingForm = await request.formData();
  const file = incomingForm.get('file');
  if (!file || typeof file === 'string') {
    return jsonResponse({ ok: false, error: 'Falta archivo de audio.' }, 400);
  }
  const language = String(incomingForm.get('language') || 'es');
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
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores STT configurados.' }, 503);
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
      return jsonResponse({ ok: true, provider: p.name, text: String(data.text || '').trim() });
    } catch {
      lastError = `Timeout/error en ${p.name}`;
    }
  }
  return jsonResponse({ ok: false, shouldFallback: true, error: lastError }, 502);
}

async function handleSummarize(request, env, clientId) {
  if (!checkRateLimit(`sum:${clientId}`, RATE_MAX_SUMMARY_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite de resúmenes por minuto alcanzado.' }, 429);
  }

  const rawText = await request.text();
  if (rawText.length > MAX_JSON_BYTES) {
    return jsonResponse({ ok: false, error: 'Payload demasiado grande.' }, 413);
  }

  let payload;
  try {
    payload = JSON.parse(rawText || '{}');
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido.' }, 400);
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (!messages.length) {
    return jsonResponse({ ok: false, error: 'Falta campo messages.' }, 400);
  }

  const chain = [];
  if (env.GEMINI_API_KEY) chain.push({ name: 'gemini', type: 'gemini', key: env.GEMINI_API_KEY, model: 'gemini-2.0-flash' });
  if (env.GROQ_API_KEY) chain.push({ name: 'groq', type: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: 'llama-3.3-70b-versatile' });
  if (env.OPENAI_API_KEY) chain.push({ name: 'openai', type: 'openai', url: 'https://api.openai.com/v1/chat/completions', key: env.OPENAI_API_KEY, model: 'gpt-4o-mini' });

  if (!chain.length) {
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores LLM configurados.' }, 503);
  }

  let lastError = 'Error al generar resumen.';
  for (const p of chain) {
    try {
      if (p.type === 'gemini') {
        const systemMsg = messages.find((m) => m.role === 'system')?.content || '';
        const userMsg = messages.find((m) => m.role === 'user')?.content || '';
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.key },
            body: JSON.stringify({
              ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
              contents: [{ role: 'user', parts: [{ text: userMsg }] }],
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
        if (text) return jsonResponse({ ok: true, provider: 'gemini', model: p.model, summary: text });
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
      if (text) return jsonResponse({ ok: true, provider: p.name, model: p.model, summary: text });
      lastError = `${p.name} devolvió respuesta vacía.`;
    } catch {
      lastError = `Timeout/error en ${p.name}`;
    }
  }

  return jsonResponse({ ok: false, error: lastError }, 502);
}

const RATE_MAX_TRANSLATE_PER_MIN = 40;

async function handleTranslate(request, env, clientId) {
  if (!checkRateLimit(`tr:${clientId}`, RATE_MAX_TRANSLATE_PER_MIN)) {
    return jsonResponse({ ok: false, error: 'Límite de traducción por minuto alcanzado.' }, 429);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_JSON_BYTES) {
      return jsonResponse({ ok: false, error: 'Payload demasiado grande.' }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido.' }, 400);
  }

  const text = String(body?.text || '').trim().slice(0, 1200);
  const targetLang = String(body?.targetLang || 'English').trim().slice(0, 40);
  if (!text) {
    return jsonResponse({ ok: false, error: 'Falta texto a traducir.' }, 400);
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
    return jsonResponse({ ok: false, error: 'Proxy sin proveedores LLM configurados.' }, 503);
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
        if (translated) return jsonResponse({ ok: true, provider: 'gemini', model: p.model, translation: translated });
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
      if (translated) return jsonResponse({ ok: true, provider: p.name, model: p.model, translation: translated });
    } catch {
      lastError = `Timeout/error en ${p.name}`;
    }
  }

  return jsonResponse({ ok: false, error: lastError }, 502);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/ai/health') {
      return jsonResponse({
        ok: true,
        service: 'vision-iclvd-ai-proxy',
        sttConfigured: Boolean(env.GROQ_API_KEY || env.OPENAI_API_KEY),
        llmConfigured: Boolean(env.GEMINI_API_KEY || env.GROQ_API_KEY || env.OPENAI_API_KEY),
      });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405);
    }

    const clientId = verifyLicense(request, env);
    if (!clientId) {
      return jsonResponse({ ok: false, error: 'Token de licencia Pro inválido o faltante.' }, 401);
    }

    if (url.pathname === '/api/ai/transcribe') {
      return handleTranscribe(request, env, clientId);
    }
    if (url.pathname === '/api/ai/summarize') {
      return handleSummarize(request, env, clientId);
    }
    if (url.pathname === '/api/ai/translate') {
      return handleTranslate(request, env, clientId);
    }

    return jsonResponse({ ok: false, error: 'Endpoint no encontrado.' }, 404);
  },
};
