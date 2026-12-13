// Índice local ligero y auto-actualizable en segundo plano para el Copiloto IA (100% offline).
// Unifica sin duplicar las fuentes de verdad:
// 1) Biblia normalizada (índice invertido + mapa O(1) de capítulos en searchBible.js)
// 2) Alabanzas normalizadas (índice incremental por firma en autoFollowEngine.js)
// 3) Mensajes / Folletos (encabezados y códigos normalizados + caché LRU FTS5 invalidable)
// 4) Vocabulario / Términos frecuentes (libros, doctrina, títulos de folletos/himnos y términos bíblicos)

import {
  buildBibleIndex,
  suggestBible,
  matchLiveBibleReading,
  getBibleVocabularyTerms,
  getBibleIndexStats,
  onBibleIndexUpdated,
  normalizeBibleText,
} from '../../searchBible';
import {
  syncSongsIndex,
  detectSungSong,
  getSongsVocabularyTerms,
  getSongsIndexStats,
  onSongsIndexUpdated,
} from './autoFollowEngine';
import {
  detectBibleReferences,
  extractSermonTopics,
  correctChurchSpeech,
  detectThematicConnections,
  getCoreDoctrinalVocabulary,
} from './sermonDetector';

const META_STORAGE_KEY = 'iclvd_copilot_index_meta_v1';
const FTS_CACHE_LIMIT = 64;

const MSG_STOP = new Set([
  'para', 'como', 'pero', 'porque', 'cuando', 'donde', 'quien', 'todo', 'toda',
  'todos', 'todas', 'esta', 'este', 'esto', 'estos', 'sobre', 'entre', 'hasta',
  'desde', 'con', 'por', 'que', 'del', 'las', 'los', 'una', 'uno', 'unos', 'unas',
]);

// ─── Estado del sub-índice de Mensajes / Folletos ────────────────────────────
let indexedMessages = [];
let tokenToMsgIds = new Map();
let codeToMsg = new Map();
let msgTermFreq = new Map();
let activeMessagesFingerprint = 'm:0';
let messagesReady = false;
let messagesUpdating = false;
let messagesUpdatedAt = 0;
const ftsLruCache = new Map(); // queryNorm -> Array

// ─── Estado del Vocabulario / Términos Frecuentes ────────────────────────────
let vocabWeights = new Map(); // term -> weight (1..6)
let vocabBuckets = new Map(); // `${first2}:${len}` -> string[]
let vocabReady = false;
let vocabRebuildTimer = null;
let persistedMeta = null;

const subscribers = new Set();

function notifySubscribers() {
  const snapshot = getCopilotIndexStats();
  for (const fn of subscribers) {
    try { fn(snapshot); } catch { /* ignore */ }
  }
}

export function subscribeCopilotIndex(listener) {
  if (typeof listener !== 'function') return () => {};
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

function loadPersistedMeta() {
  if (persistedMeta) return persistedMeta;
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      persistedMeta = parsed;
      // Hidratar vocabulario previo al instante (0 ms) mientras los índices terminan en segundo plano
      if (Array.isArray(parsed.topVocabulary) && vocabWeights.size === 0) {
        hydrateVocabularyFromPairs(parsed.topVocabulary);
      }
      return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

function savePersistedMeta() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const bibleStats = getBibleIndexStats();
    const songsStats = getSongsIndexStats();
    const topVocabulary = Array.from(vocabWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 750);

    const payload = {
      version: 1,
      updatedAt: Date.now(),
      bibleFp: bibleStats.fingerprint,
      songsFp: songsStats.fingerprint,
      messagesFp: activeMessagesFingerprint,
      counts: {
        verses: bibleStats.versesCount,
        songs: songsStats.songsCount,
        messages: indexedMessages.length,
        vocab: vocabWeights.size,
      },
      topVocabulary,
    };
    persistedMeta = payload;
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(payload));
  } catch { /* ignore quota */ }
}

// ─── Construcción y consulta de Vocabulario / Términos Frecuentes ────────────

function registerVocabBucket(word) {
  if (word.length < 5) return;
  const key = `${word.slice(0, 2)}:${word.length}`;
  let bucket = vocabBuckets.get(key);
  if (!bucket) {
    bucket = [];
    vocabBuckets.set(key, bucket);
  }
  bucket.push(word);
}

function hydrateVocabularyFromPairs(pairs) {
  const nextWeights = new Map();
  vocabBuckets = new Map();

  for (const [term, weight] of getCoreDoctrinalVocabulary()) {
    if (!term) continue;
    const prev = nextWeights.get(term) || 0;
    if (weight > prev) nextWeights.set(term, weight);
  }

  for (let i = 0; i < pairs.length; i += 1) {
    const entry = pairs[i];
    const term = Array.isArray(entry) ? entry[0] : '';
    const weight = Array.isArray(entry) ? Number(entry[1]) || 1 : 1;
    if (!term || term.length < 3) continue;
    const prev = nextWeights.get(term) || 0;
    if (weight > prev) nextWeights.set(term, weight);
  }

  for (const word of nextWeights.keys()) {
    registerVocabBucket(word);
  }
  vocabWeights = nextWeights;
  vocabReady = vocabWeights.size > 0;
}

export function rebuildCopilotVocabularyNow() {
  const nextWeights = new Map();
  const upsert = (term, weight) => {
    if (!term || /^\d+$/.test(term)) return;
    const prev = nextWeights.get(term) || 0;
    if (weight > prev) nextWeights.set(term, weight);
  };

  // 1) Libros bíblicos, alias hablados y disparadores doctrinales (máxima prioridad)
  for (const [term, weight] of getCoreDoctrinalVocabulary()) {
    upsert(term, weight);
  }

  // 2) Términos de títulos de Mensajes / Folletos
  for (const [term, freq] of msgTermFreq.entries()) {
    if (term.length >= 4) {
      upsert(term, freq >= 3 ? 4.5 : 4);
    }
  }

  // 3) Términos frecuentes y títulos de Alabanzas
  for (const [term, freq] of getSongsVocabularyTerms(900)) {
    upsert(term, freq >= 6 ? 3.5 : 3);
  }

  // 4) Vocabulario frecuente de la Biblia normalizada
  for (const [term, freq] of getBibleVocabularyTerms(1400)) {
    upsert(term, freq >= 15 ? 2.8 : 2.2);
  }

  vocabBuckets = new Map();
  vocabWeights = nextWeights;
  for (const word of vocabWeights.keys()) {
    registerVocabBucket(word);
  }
  vocabReady = true;
  savePersistedMeta();
  notifySubscribers();
}

function scheduleVocabularyRebuild(immediate = false) {
  if (immediate) {
    if (vocabRebuildTimer) {
      clearTimeout(vocabRebuildTimer);
      vocabRebuildTimer = null;
    }
    rebuildCopilotVocabularyNow();
    return;
  }
  if (vocabRebuildTimer) return;
  vocabRebuildTimer = setTimeout(() => {
    vocabRebuildTimer = null;
    rebuildCopilotVocabularyNow();
  }, 40);
}

// Distancia de edición acotada (corta temprano si supera maxDist)
function boundedEditDistance(a, b, maxDist) {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;

  const prev = new Uint8Array(lb + 1);
  const curr = new Uint8Array(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      const val = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev.set(curr);
  }
  return prev[lb];
}

/**
 * Ajusta distorsiones fonéticas ligeras de ASR contra el vocabulario indexado del proyector
 * (ej. "tesalonisenses" -> "tesalonicenses", "arrebatamento" -> "arrebatamiento") sin alterar palabras válidas.
 */
export function normalizeCopilotTranscript(rawText) {
  const base = correctChurchSpeech(rawText);
  if (!base || !vocabReady || vocabWeights.size === 0) return base;

  const parts = base.split(/(\s+)/);
  let changed = false;

  for (let i = 0; i < parts.length; i += 1) {
    const rawToken = parts[i];
    if (!rawToken || /^\s+$/.test(rawToken)) continue;

    const cleanTok = normalizeBibleText(rawToken);
    // Solo evaluar palabras largas (>= 7 letras) que NO existan ya en el vocabulario indexado
    if (cleanTok.length < 7 || /\s/.test(cleanTok) || /^\d/.test(cleanTok)) continue;
    if (vocabWeights.has(cleanTok)) continue;

    const prefix2 = cleanTok.slice(0, 2);
    const maxDist = cleanTok.length >= 11 ? 2 : 1;
    let bestWord = null;
    let bestDist = maxDist + 1;
    let bestWeight = 0;

    for (let len = cleanTok.length - 1; len <= cleanTok.length + 1; len += 1) {
      const bucket = vocabBuckets.get(`${prefix2}:${len}`);
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b += 1) {
        const candidate = bucket[b];
        const candWeight = vocabWeights.get(candidate) || 0;
        // Solo ajustar hacia términos de alto valor doctrinal/libro/título (peso >= 3.5)
        if (candWeight < 3.5) continue;
        const dist = boundedEditDistance(cleanTok, candidate, maxDist);
        if (dist <= maxDist && (dist < bestDist || (dist === bestDist && candWeight > bestWeight))) {
          bestDist = dist;
          bestWord = candidate;
          bestWeight = candWeight;
        }
      }
    }

    if (bestWord) {
      parts[i] = bestWord;
      changed = true;
    }
  }

  return changed ? parts.join('') : base;
}

// ─── Sub-índice de Mensajes / Folletos ───────────────────────────────────────

export function computeMessagesFingerprint(list = [], sizeMB = 0) {
  if (!Array.isArray(list) || list.length === 0) return `m:0:${sizeMB || 0}`;
  const first = list[0];
  const mid = list[Math.floor(list.length / 2)];
  const last = list[list.length - 1];
  const sig = `${list.length}|${sizeMB || 0}|${first?.id}:${first?.codigo}:${first?.titulo}|${mid?.id}:${mid?.codigo}|${last?.id}:${last?.codigo}:${last?.titulo}`;
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < sig.length; i += 1) {
    hash ^= sig.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `m:${list.length}:${hash.toString(36)}`;
}

export function buildMessagesHeaderIndex(list = [], sizeMB = 0, options = {}) {
  const arr = Array.isArray(list) ? list : [];
  const fp = computeMessagesFingerprint(arr, sizeMB);
  if (messagesReady && fp === activeMessagesFingerprint && !options.force) {
    return getCopilotIndexStats();
  }

  const nextEntries = [];
  const nextTokMap = new Map();
  const nextCodeMap = new Map();
  const nextFreq = new Map();

  for (let i = 0; i < arr.length; i += 1) {
    const m = arr[i];
    if (!m || !(m.titulo || m.codigo)) continue;
    const normTitle = normalizeBibleText(m.titulo || '');
    const normCode = String(m.codigo || '').trim().toLowerCase();
    const titleWords = normTitle
      .split(' ')
      .filter((w) => w.length >= 3 && !MSG_STOP.has(w) && !/^\d+$/.test(w));

    const entryId = nextEntries.length;
    const descriptor = {
      id: m.id,
      mensaje_id: m.id,
      codigo: m.codigo || '',
      titulo: m.titulo || '',
      fecha: m.fecha || '',
      fuente: m.fuente || '',
      normTitle,
      normCode,
      titleWords,
    };
    nextEntries.push(descriptor);

    if (normCode) {
      nextCodeMap.set(normCode, descriptor);
      nextCodeMap.set(normCode.replace(/[^a-z0-9]/g, ''), descriptor);
    }

    const seen = new Set();
    for (let w = 0; w < titleWords.length; w += 1) {
      const tok = titleWords[w];
      if (seen.has(tok)) continue;
      seen.add(tok);
      let postings = nextTokMap.get(tok);
      if (!postings) {
        postings = [];
        nextTokMap.set(tok, postings);
      }
      postings.push(entryId);
      if (tok.length >= 4) {
        nextFreq.set(tok, (nextFreq.get(tok) || 0) + 1);
      }
    }
  }

  // Si cambió la base de folletos, invalidar caché FTS5 para nunca servir resultados viejos
  if (fp !== activeMessagesFingerprint) {
    ftsLruCache.clear();
  }

  indexedMessages = nextEntries;
  tokenToMsgIds = nextTokMap;
  codeToMsg = nextCodeMap;
  msgTermFreq = nextFreq;
  activeMessagesFingerprint = fp;
  messagesReady = true;
  messagesUpdating = false;
  messagesUpdatedAt = Date.now();

  scheduleVocabularyRebuild(Boolean(options.immediate));
  notifySubscribers();
  return getCopilotIndexStats();
}

export async function syncMessagesIndex(mensajesApi = null, options = {}) {
  const api = mensajesApi || (typeof window !== 'undefined' ? window.electronAPI?.mensajes : null);
  if (Array.isArray(options.messagesList)) {
    return buildMessagesHeaderIndex(options.messagesList, options.sizeMB || 0, options);
  }
  if (!api?.lista) return getCopilotIndexStats();

  messagesUpdating = true;
  notifySubscribers();
  try {
    const [status, list] = await Promise.all([
      api.status ? api.status().catch(() => null) : Promise.resolve(null),
      api.lista(null),
    ]);
    if (Array.isArray(list)) {
      buildMessagesHeaderIndex(list, status?.sizeMB || 0, options);
    } else {
      messagesUpdating = false;
      notifySubscribers();
    }
  } catch {
    messagesUpdating = false;
    notifySubscribers();
  }
  return getCopilotIndexStats();
}

export async function invalidateCopilotMessagesIndex(mensajesApi = null) {
  ftsLruCache.clear();
  activeMessagesFingerprint = 'invalidated';
  messagesReady = false;
  return syncMessagesIndex(mensajesApi, { force: true });
}

/**
 * Detecta en < 1 ms si el predicador nombró el título o código de un folleto/mensaje
 * usando el índice local normalizado de encabezados (ej. "El Séptimo Sello", "63-0324E").
 */
export function matchSpokenMessages(transcript, limit = 3) {
  if (!transcript || indexedMessages.length === 0) return [];
  const rawLower = String(transcript).toLowerCase().slice(-260);
  const norm = normalizeBibleText(rawLower);
  if (norm.length < 5) return [];

  const matched = [];
  const seenIds = new Set();

  // 1) Detección instantánea de código de sermón (ej. 63-0324e, 65-1128m)
  const codeMatches = rawLower.match(/\b\d{2}-\d{4}[a-z]?\b/gi) || [];
  for (const rawCode of codeMatches) {
    const hit = codeToMsg.get(rawCode.toLowerCase()) || codeToMsg.get(rawCode.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (hit && !seenIds.has(hit.id)) {
      seenIds.add(hit.id);
      matched.push({
        id: hit.id,
        mensaje_id: hit.id,
        codigo: hit.codigo,
        titulo: hit.titulo,
        fecha: hit.fecha,
        fuente: hit.fuente,
        tipo: 'mensaje_titulo',
        snippet: `Folleto detectado por código (${hit.codigo})`,
        _score: 100,
      });
    }
  }

  // 2) Coincidencia por título de folleto usando índice invertido de palabras del título
  const tokens = norm.split(' ').filter((w) => w.length >= 3 && !MSG_STOP.has(w));
  if (tokens.length >= 2) {
    const tokenSet = new Set(tokens);
    const candidateCounts = new Map();

    for (let t = 0; t < tokens.length; t += 1) {
      const postings = tokenToMsgIds.get(tokens[t]);
      if (!postings) continue;
      for (let p = 0; p < postings.length; p += 1) {
        const mid = postings[p];
        candidateCounts.set(mid, (candidateCounts.get(mid) || 0) + 1);
      }
    }

    for (const [mid, hits] of candidateCounts.entries()) {
      if (hits < 2) continue;
      const entry = indexedMessages[mid];
      if (!entry || seenIds.has(entry.id) || entry.titleWords.length === 0) continue;

      const exactPhrase = entry.normTitle.length >= 10 && norm.includes(entry.normTitle);
      const coverage = hits / entry.titleWords.length;
      if (exactPhrase || (hits >= 2 && coverage >= 0.72) || (hits >= 3 && coverage >= 0.6)) {
        const score = (exactPhrase ? 60 : 0) + Math.round(coverage * 40) + hits * 4;
        seenIds.add(entry.id);
        matched.push({
          id: entry.id,
          mensaje_id: entry.id,
          codigo: entry.codigo,
          titulo: entry.titulo,
          fecha: entry.fecha,
          fuente: entry.fuente,
          tipo: 'mensaje_titulo',
          snippet: `${entry.codigo ? `${entry.codigo} · ` : ''}${entry.titulo}`,
          _score: score,
        });
      }
    }
  }

  matched.sort((a, b) => (b._score || 0) - (a._score || 0));
  return matched.slice(0, limit).map(({ _score, ...rest }) => rest);
}

function getCachedFtsResults(cacheKey) {
  if (!ftsLruCache.has(cacheKey)) return null;
  const val = ftsLruCache.get(cacheKey);
  ftsLruCache.delete(cacheKey);
  ftsLruCache.set(cacheKey, val);
  return val;
}

function setCachedFtsResults(cacheKey, value) {
  if (ftsLruCache.has(cacheKey)) ftsLruCache.delete(cacheKey);
  else if (ftsLruCache.size >= FTS_CACHE_LIMIT) {
    const oldestKey = ftsLruCache.keys().next().value;
    if (oldestKey !== undefined) ftsLruCache.delete(oldestKey);
  }
  ftsLruCache.set(cacheKey, value);
}

// ─── Sincronización Global y Consultas Unificadas del Copiloto ───────────────

let listenersAttached = false;

function ensureSubIndexListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  loadPersistedMeta();
  onBibleIndexUpdated(() => scheduleVocabularyRebuild(false));
  onSongsIndexUpdated(() => scheduleVocabularyRebuild(false));
}

/**
 * Sincroniza todas las fuentes del índice local en segundo plano.
 * Regenera automáticamente solo las secciones cuya huella haya cambiado.
 */
export function syncCopilotIndex({
  bibliaData = null,
  songs = null,
  mensajesApi = null,
  messagesList = null,
  immediate = false,
} = {}) {
  ensureSubIndexListeners();

  if (Array.isArray(bibliaData)) {
    buildBibleIndex(bibliaData, { immediate });
  }
  if (Array.isArray(songs)) {
    syncSongsIndex(songs, { immediate });
  }
  if (Array.isArray(messagesList)) {
    buildMessagesHeaderIndex(messagesList, 0, { immediate });
  } else if (mensajesApi || (typeof window !== 'undefined' && window.electronAPI?.mensajes)) {
    syncMessagesIndex(mensajesApi, { immediate });
  } else if (immediate) {
    scheduleVocabularyRebuild(true);
  }

  return getCopilotIndexStats();
}

export function queryCopilotCitationsAndReading(transcript, bibliaData = [], includeLiveReading = true) {
  const explicitRefs = detectBibleReferences(transcript, bibliaData);
  const liveReadingRefs = includeLiveReading ? matchLiveBibleReading(transcript, 3) : [];

  const combinedVerses = [...explicitRefs];
  for (let i = 0; i < liveReadingRefs.length; i += 1) {
    const r = liveReadingRefs[i];
    if (!combinedVerses.some((e) => e.ref === r.ref)) {
      combinedVerses.push(r);
    }
  }
  return { explicitRefs, liveReadingRefs, combinedVerses };
}

export function queryCopilotSongs(transcript, songs = null, limit = 4) {
  return detectSungSong(transcript, songs, limit);
}

export function queryCopilotThemes(transcript, bibliaData = [], maxKeywords = 5, maxThemes = 2) {
  const detectedThemes = detectThematicConnections(transcript, bibliaData, maxThemes);
  const { keywords, query } = extractSermonTopics(
    transcript,
    maxKeywords,
    vocabReady ? vocabWeights : null
  );
  return { detectedThemes, keywords, query };
}

export function queryCopilotSemanticBible(semanticQuery, limit = 4) {
  if (!semanticQuery) return [];
  return suggestBible(semanticQuery, limit) || [];
}

/**
 * Consulta combinada de Mensajes / Folletos:
 * 1) Coincidencia instantánea (< 1 ms) por título o código hablado desde el índice local en memoria.
 * 2) Consulta de párrafos FTS5 BM25 en `mensajes.db` con caché LRU sincronizada.
 */
export async function queryCopilotMessages({
  transcript = '',
  folletoQuery = '',
  mensajesApi = null,
  limit = 4,
} = {}) {
  const directTitleMatches = transcript ? matchSpokenMessages(transcript, 2) : [];
  const api = mensajesApi || (typeof window !== 'undefined' ? window.electronAPI?.mensajes : null);
  const qNorm = normalizeBibleText(folletoQuery);

  let ftsParagraphs = [];
  if (qNorm && api?.buscar) {
    const cached = getCachedFtsResults(qNorm);
    if (cached) {
      ftsParagraphs = cached;
    } else {
      try {
        const res = await api.buscar(folletoQuery);
        if (Array.isArray(res)) {
          const parrafos = res.filter((r) => r.tipo === 'parrafo' || r.texto_completo || r.snippet);
          ftsParagraphs = (parrafos.length ? parrafos : res).slice(0, Math.max(limit, 4));
          setCachedFtsResults(qNorm, ftsParagraphs);
        }
      } catch { /* ignore */ }
    }
  }

  const merged = [...directTitleMatches];
  for (let i = 0; i < ftsParagraphs.length; i += 1) {
    const item = ftsParagraphs[i];
    const key = `${item.mensaje_id || item.id}-${item.numero || 0}`;
    const exists = merged.some((m) => `${m.mensaje_id || m.id}-${m.numero || 0}` === key);
    if (!exists) merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged.slice(0, limit);
}

export function getCopilotVocabularyMap() {
  return vocabWeights;
}

export function getCopilotIndexStats() {
  const bible = getBibleIndexStats();
  const songs = getSongsIndexStats();
  return {
    ready: bible.ready && (songs.ready || songs.songsCount === 0),
    updating: bible.updating || songs.updating || messagesUpdating,
    bible,
    songs,
    messages: {
      ready: messagesReady,
      updating: messagesUpdating,
      fingerprint: activeMessagesFingerprint,
      messagesCount: indexedMessages.length,
      tokensCount: tokenToMsgIds.size,
      ftsCacheSize: ftsLruCache.size,
      updatedAt: messagesUpdatedAt,
    },
    vocabulary: {
      ready: vocabReady,
      termsCount: vocabWeights.size,
    },
  };
}
