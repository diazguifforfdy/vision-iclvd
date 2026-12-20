// Motor local 100% offline con índice invertido incremental de Alabanzas (sin duplicar canciones):
// 1) Mantiene un índice normalizado ligero sincronizado ante altas, ediciones o importaciones.
// 2) Detecta en < 1 ms qué alabanza se canta/nombra y en qué estrofa va la canción activa.

import { extraerLetraCancion } from '../../utils/songUtils';

const STOP_WORDS = new Set([
  'que', 'los', 'las', 'una', 'uno', 'con', 'por', 'para', 'del', 'como',
  'pero', 'mas', 'este', 'esta', 'esto', 'eso', 'esa', 'aqui', 'alla',
  'todo', 'toda', 'todos', 'todas', 'nos', 'tus', 'mis', 'sus', 'hoy',
  'cuando', 'donde', 'quien', 'porque', 'sobre', 'entre', 'hasta', 'desde',
]);

export function normalizeLyricText(raw) {
  return String(raw || '')
    .replace(/\[[^\]]+\]/g, '') // Quita acordes [G], [Am7]
    .replace(/(?:^|\n)\s*(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)\s*(?=\n|$)/gi, '\n')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function significantWords(text) {
  return normalizeLyricText(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

// ─── Índice normalizado e incremental de Alabanzas ───────────────────────────

const perSongCache = new Map(); // cacheKey -> { sig, normTitle, titleWithoutNum, titleWords, normLyrics, tokens }
let indexedSongs = [];
let tokenToSongIds = new Map();
let prefix3ToSongWords = new Map();
let songTermFreq = new Map();
let activeSongsFingerprint = '';
let songBuildJob = null;
let songsIndexReady = false;
let songsLastUpdatedAt = 0;
const songsListeners = new Set();

function quickSongRawSummary(song) {
  if (!song) return '';
  if (Array.isArray(song.estrofas) && song.estrofas.length > 0) {
    const first = typeof song.estrofas[0] === 'string' ? song.estrofas[0] : song.estrofas[0]?.texto || '';
    const lastItem = song.estrofas[song.estrofas.length - 1];
    const last = typeof lastItem === 'string' ? lastItem : lastItem?.texto || '';
    let totalLen = 0;
    for (let i = 0; i < song.estrofas.length; i += 1) {
      const e = song.estrofas[i];
      totalLen += (typeof e === 'string' ? e : e?.texto || '').length;
    }
    return `e:${song.estrofas.length}:${totalLen}:${first.slice(0, 24)}:${last.slice(-24)}`;
  }
  const raw = String(song.letra || song.le || song.contenido || '');
  return `l:${raw.length}:${raw.slice(0, 24)}:${raw.slice(-24)}`;
}

function computeSingleSongSignature(song, idx) {
  const id = song?.id ?? idx;
  const title = String(song?.titulo || song?.ti || '');
  const author = String(song?.autor || '');
  return `${id}|${title}|${author}|${quickSongRawSummary(song)}`;
}

export function computeSongsFingerprint(songs) {
  if (!Array.isArray(songs) || songs.length === 0) return 's:0';
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < songs.length; i += 1) {
    const sig = computeSingleSongSignature(songs[i], i);
    for (let c = 0; c < sig.length; c += 1) {
      hash ^= sig.charCodeAt(c);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  }
  return `s:${songs.length}:${hash.toString(36)}`;
}

function notifySongsListeners() {
  const stats = getSongsIndexStats();
  for (const fn of songsListeners) {
    try { fn(stats); } catch { /* ignore */ }
  }
}

export function onSongsIndexUpdated(listener) {
  if (typeof listener !== 'function') return () => {};
  songsListeners.add(listener);
  return () => songsListeners.delete(listener);
}

function buildOrReuseSongEntry(song, idx) {
  if (!song || !(song.titulo || song.ti)) return null;
  const sig = computeSingleSongSignature(song, idx);
  const cacheKey = String(song.id ?? `${song.titulo || song.ti}#${idx}`);
  const cached = perSongCache.get(cacheKey);
  if (cached && cached.sig === sig) {
    return { ...cached, songRef: song, cacheKey };
  }

  const normTitle = normalizeLyricText(song.titulo || song.ti);
  const rawLyrics = extraerLetraCancion(song);
  const normLyrics = normalizeLyricText(rawLyrics);
  if (!normTitle && !normLyrics) return null;

  const titleWithoutNum = normTitle.replace(/^\d+\s*/, '').trim();
  const titleWords = significantWords(titleWithoutNum);
  const tokenSet = new Set([
    ...titleWords,
    ...normLyrics.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w)),
  ]);
  const tokens = Array.from(tokenSet);

  const descriptor = {
    sig,
    normTitle,
    titleWithoutNum,
    titleWords,
    normLyrics,
    tokens,
  };
  perSongCache.set(cacheKey, descriptor);
  return { ...descriptor, songRef: song, cacheKey };
}

function createSongBuildJob(songs, fingerprint) {
  return {
    source: songs || [],
    fingerprint,
    idx: 0,
    entries: [],
    tokMap: new Map(),
    prefMap: new Map(),
    freqMap: new Map(),
    activeKeys: new Set(),
  };
}

function processSongSlice(job, sliceSize = 450) {
  const end = Math.min(job.source.length, job.idx + sliceSize);
  while (job.idx < end) {
    const entry = buildOrReuseSongEntry(job.source[job.idx], job.idx);
    job.idx += 1;
    if (!entry) continue;

    job.activeKeys.add(entry.cacheKey);
    const songId = job.entries.length;
    job.entries.push(entry);

    for (let t = 0; t < entry.tokens.length; t += 1) {
      const tok = entry.tokens[t];
      let postings = job.tokMap.get(tok);
      if (!postings) {
        postings = [];
        job.tokMap.set(tok, postings);
        const p3 = tok.slice(0, 3);
        let bucket = job.prefMap.get(p3);
        if (!bucket) {
          bucket = [];
          job.prefMap.set(p3, bucket);
        }
        bucket.push(tok);
      }
      postings.push(songId);

      if (tok.length >= 4 && !/^\d+$/.test(tok)) {
        const isTitleWord = entry.titleWords.includes(tok);
        job.freqMap.set(tok, (job.freqMap.get(tok) || 0) + (isTitleWord ? 3 : 1));
      }
    }
  }
}

function finalizeSongBuildJob(job) {
  // Limpia entradas obsoletas si se eliminaron canciones
  if (perSongCache.size > job.activeKeys.size + 50) {
    for (const key of perSongCache.keys()) {
      if (!job.activeKeys.has(key)) perSongCache.delete(key);
    }
  }
  indexedSongs = job.entries;
  tokenToSongIds = job.tokMap;
  prefix3ToSongWords = job.prefMap;
  songTermFreq = job.freqMap;
  activeSongsFingerprint = job.fingerprint;
  songBuildJob = null;
  songsIndexReady = true;
  songsLastUpdatedAt = Date.now();
  notifySongsListeners();
}

function scheduleSongSlice(job) {
  const schedule =
    typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? (fn) => window.requestIdleCallback(fn, { timeout: 500 })
      : (fn) => setTimeout(fn, 14);

  schedule(() => {
    if (songBuildJob !== job) return;
    processSongSlice(job, 450);
    if (job.idx >= job.source.length) {
      finalizeSongBuildJob(job);
    } else {
      scheduleSongSlice(job);
    }
  });
}

export function ensureSongsIndexBuilt(optionalSongs = null) {
  if (Array.isArray(optionalSongs)) {
    const fp = computeSongsFingerprint(optionalSongs);
    if (fp !== activeSongsFingerprint && (!songBuildJob || songBuildJob.fingerprint !== fp)) {
      syncSongsIndex(optionalSongs, { immediate: true });
      return;
    }
  }
  if (!songsIndexReady && songBuildJob) {
    const job = songBuildJob;
    processSongSlice(job, job.source.length);
    finalizeSongBuildJob(job);
  }
}

export function syncSongsIndex(songs = [], options = {}) {
  const list = Array.isArray(songs) ? songs : [];
  const fp = computeSongsFingerprint(list);

  if (songsIndexReady && fp === activeSongsFingerprint && !options.force) {
    return getSongsIndexStats();
  }
  if (songBuildJob && songBuildJob.fingerprint === fp && !options.force && !options.immediate) {
    return getSongsIndexStats();
  }

  songsIndexReady = false;
  const job = createSongBuildJob(list, fp);
  songBuildJob = job;

  if (options.immediate || list.length <= 250) {
    ensureSongsIndexBuilt();
  } else {
    scheduleSongSlice(job);
  }
  return getSongsIndexStats();
}

// Distancia de edición acotada <= 1 para tolerar pequeñas variaciones fonéticas/ASR en palabras >= 5 letras
export function isFuzzyWordMatch(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (la < 5 || lb < 5 || Math.abs(la - lb) > 1) return false;
  if (a[0] !== b[0] || a[1] !== b[1]) return false;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      // Transposición adyacente (ej. "magestad" / "majestad" o inversión rápida)
      if (i + 1 < la && j + 1 < lb && a[i] === b[j + 1] && a[i + 1] === b[j]) {
        edits += 1;
        i += 2;
        j += 2;
      } else {
        edits += 1;
        if (la > lb) i += 1;
        else if (lb > la) j += 1;
        else {
          i += 1;
          j += 1;
        }
      }
      if (edits > 1) return false;
    }
  }
  if (i < la || j < lb) edits += 1;
  return edits <= 1;
}

function collectCandidateSongEntries(recentWords) {
  if (indexedSongs.length === 0 || recentWords.length === 0) return indexedSongs;
  const candidateIds = new Set();

  for (let i = 0; i < recentWords.length; i += 1) {
    const tok = recentWords[i];
    if (tok.length < 3) continue;
    const p3 = tok.slice(0, 3);
    const dictWords = prefix3ToSongWords.get(p3);
    if (!dictWords) continue;

    for (let w = 0; w < dictWords.length; w += 1) {
      const dw = dictWords[w];
      if (
        dw === tok ||
        dw.startsWith(tok) ||
        (tok.length >= 5 && tok.startsWith(dw)) ||
        (tok.length >= 5 && dw.length >= 5 && isFuzzyWordMatch(tok, dw))
      ) {
        const postings = tokenToSongIds.get(dw);
        if (postings) {
          for (let p = 0; p < postings.length; p += 1) {
            candidateIds.add(postings[p]);
          }
        }
      }
    }
  }

  if (candidateIds.size === 0) return [];
  const entries = [];
  for (const id of candidateIds) {
    if (indexedSongs[id]) entries.push(indexedSongs[id]);
  }
  return entries;
}

function hasFuzzyTokenInSet(word, tokenList) {
  for (let i = 0; i < tokenList.length; i += 1) {
    const target = tokenList[i];
    if (target === word) return 1;
    if (word.length >= 5 && target.length >= 5 && isFuzzyWordMatch(word, target)) return 0.82;
  }
  return 0;
}

/**
 * Busca coincidencias de la frase reciente cantada/hablada consultando el índice completo del himnario
 * con coincidencia exacta y difusa ligera (tolerante a variaciones de transcripción en vivo).
 */
export function detectSungSong(recentTranscript, songs = null, limit = 3) {
  const cleanRecent = normalizeLyricText(recentTranscript).slice(-220);
  if (cleanRecent.length < 8) return [];

  if (Array.isArray(songs)) {
    if (songs.length === 0) return [];
    ensureSongsIndexBuilt(songs);
  } else {
    ensureSongsIndexBuilt();
  }
  if (indexedSongs.length === 0) return [];

  const recentWords = significantWords(cleanRecent);
  if (recentWords.length < 2) return [];
  const recentSet = new Set(recentWords);
  const recentUnique = Array.from(recentSet).slice(-14);

  const recentTokens = cleanRecent.split(' ').filter(Boolean);
  const trigrams = [];
  for (let i = 0; i <= recentTokens.length - 3; i += 1) {
    trigrams.push(`${recentTokens[i]} ${recentTokens[i + 1]} ${recentTokens[i + 2]}`);
  }
  const bigrams = [];
  for (let i = 0; i <= recentTokens.length - 2; i += 1) {
    const bg = `${recentTokens[i]} ${recentTokens[i + 1]}`;
    if (bg.length >= 7) bigrams.push(bg);
  }

  const candidates = collectCandidateSongEntries(recentWords);
  const scored = [];

  for (let c = 0; c < candidates.length; c += 1) {
    const entry = candidates[c];
    const { songRef, normTitle, titleWithoutNum, titleWords, normLyrics, tokens } = entry;
    let score = 0;

    // 1) Coincidencia directa del título completo dentro de lo escuchado
    if (titleWithoutNum.length >= 5 && cleanRecent.includes(titleWithoutNum)) {
      score += 65;
    }

    // 2) Coincidencia de trigramas exactos en letra o título
    let matchedTrigrams = 0;
    for (let t = 0; t < trigrams.length; t += 1) {
      const tri = trigrams[t];
      if (tri.length >= 9 && (normLyrics.includes(tri) || normTitle.includes(tri))) {
        matchedTrigrams += 1;
      }
    }
    if (matchedTrigrams > 0) {
      score += Math.min(78, matchedTrigrams * 28);
    }

    // 3) Respaldo de bigramas cuando el canto recién comienza o hay ruido ambiental
    let matchedBigrams = 0;
    if (matchedTrigrams === 0 && bigrams.length > 0) {
      for (let b = 0; b < bigrams.length; b += 1) {
        const bg = bigrams[b];
        if (normLyrics.includes(bg) || normTitle.includes(bg)) matchedBigrams += 1;
      }
      if (matchedBigrams >= 2) {
        score += Math.min(48, matchedBigrams * 16);
      } else if (matchedBigrams === 1) {
        score += 18;
      }
    }

    // 4) Coincidencia exacta o difusa en palabras significativas del título
    if (titleWords.length >= 2) {
      let titleHits = 0;
      for (let w = 0; w < titleWords.length; w += 1) {
        const tw = titleWords[w];
        if (recentSet.has(tw)) titleHits += 1;
        else if (hasFuzzyTokenInSet(tw, recentUnique) > 0) titleHits += 0.85;
      }
      if (titleHits >= 1.8 && titleHits / titleWords.length >= 0.58) {
        score += 36;
      }
    }

    // 5) Coincidencia difusa de vocabulario del himno cuando ASR altera ligeramente una palabra
    if (score < 62 && recentUnique.length >= 3) {
      let fuzzyHits = 0;
      for (let r = 0; r < recentUnique.length; r += 1) {
        const rw = recentUnique[r];
        if (tokens.includes(rw)) fuzzyHits += 1;
        else if (rw.length >= 5 && hasFuzzyTokenInSet(rw, tokens) > 0) fuzzyHits += 0.82;
      }
      const coverage = fuzzyHits / Math.min(6, recentUnique.length);
      if (fuzzyHits >= 2.6 && coverage >= 0.62) {
        score += Math.round(coverage * 42);
      }
    }

    if (score >= 38) {
      scored.push({
        song: songRef,
        confidence: Math.min(99, Math.round(score)),
      });
    }
  }

  scored.sort((a, b) => b.confidence - a.confidence);
  return scored.slice(0, limit);
}

const stanzaNormCache = new WeakMap();

function getNormalizedStanzas(stanzas) {
  let cached = stanzaNormCache.get(stanzas);
  if (cached && cached.length === stanzas.length) return cached;
  const rawNorms = stanzas.map((st) => {
    const raw = typeof st === 'string' ? st : st?.texto || '';
    const tipo = typeof st === 'object' && st?.tipo ? String(st.tipo) : '';
    const norm = normalizeLyricText(raw);
    const words = significantWords(norm);
    const explicitChorus = /\b(coro|chorus|estribillo)\b/i.test(tipo);
    return { norm, tipo, explicitChorus, words, uniqueWords: Array.from(new Set(words)) };
  });

  // Detecta también estribillos repetidos aunque no tengan etiqueta "Coro"
  const freqByNorm = new Map();
  for (const item of rawNorms) {
    if (item.norm.length >= 16) {
      freqByNorm.set(item.norm, (freqByNorm.get(item.norm) || 0) + 1);
    }
  }
  cached = rawNorms.map((item) => ({
    ...item,
    isChorus: item.explicitChorus || (freqByNorm.get(item.norm) || 0) > 1,
  }));
  stanzaNormCache.set(stanzas, cached);
  return cached;
}

/**
 * Seguimiento de estrofas por ventana deslizante (prioriza estrofa actual, siguiente y coro)
 * con umbral anti-salto para repeticiones ("x2", coros repetidos) y mosaicos.
 */
export function detectActiveStanzaIndex(recentTranscript, stanzas = [], currentIndex = -1) {
  if (!Array.isArray(stanzas) || stanzas.length === 0) return null;
  const cleanRecent = normalizeLyricText(recentTranscript).slice(-150);
  const recentWords = significantWords(cleanRecent);
  if (recentWords.length < 2) return null;
  const recentWindow = recentWords.slice(-14);
  const recentSet = new Set(recentWindow);

  const recentTokens = cleanRecent.split(' ').filter(Boolean).slice(-16);
  const bigrams = [];
  for (let i = 0; i <= recentTokens.length - 2; i += 1) {
    bigrams.push(`${recentTokens[i]} ${recentTokens[i + 1]}`);
  }

  const preparedStanzas = getNormalizedStanzas(stanzas);
  const scores = new Array(preparedStanzas.length).fill(0);
  const bigramCounts = new Array(preparedStanzas.length).fill(0);
  const hitCounts = new Array(preparedStanzas.length).fill(0);

  let bestIdx = -1;
  let bestScore = 0;

  for (let i = 0; i < preparedStanzas.length; i += 1) {
    const { norm, words, uniqueWords, isChorus } = preparedStanzas[i];
    if (words.length === 0) continue;

    let hits = 0;
    for (let u = 0; u < uniqueWords.length; u += 1) {
      const uw = uniqueWords[u];
      if (recentSet.has(uw)) hits += 1;
      else if (uw.length >= 5 && hasFuzzyTokenInSet(uw, recentWindow) > 0) hits += 0.8;
    }

    let bigramHits = 0;
    for (let b = 0; b < bigrams.length; b += 1) {
      const bg = bigrams[b];
      if (bg.length >= 6 && norm.includes(bg)) bigramHits += 1;
    }

    const coverage = hits / Math.min(8, Math.max(2, words.length));

    // Ventana deslizante centrada en: estrofa actual, estrofa siguiente inmediata y Coro
    let windowBonus = 0;
    if (currentIndex >= 0) {
      if (i === currentIndex + 1) windowBonus = 0.16;
      else if (i === currentIndex) windowBonus = 0.10;
      else if (isChorus) windowBonus = 0.13;
      else if (i === currentIndex + 2) windowBonus = 0.04;
    } else if (i === 0) {
      windowBonus = 0.05;
    }

    const score = coverage * 0.65 + Math.min(0.48, bigramHits * 0.18) + windowBonus;
    scores[i] = score;
    bigramCounts[i] = bigramHits;
    hitCounts[i] = hits;

    if (((hits >= 1.8 && bigramHits >= 1) || hits >= 2.8) && score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx < 0 || bestScore < 0.44) {
    return null;
  }

  // Umbral anti-salto cuando ya hay una estrofa activa en pantalla (evita saltos erráticos en repeticiones)
  if (currentIndex >= 0 && currentIndex < preparedStanzas.length && bestIdx !== currentIndex) {
    const currentScore = scores[currentIndex] || 0;
    const targetIsInSlidingWindow =
      bestIdx === currentIndex + 1 ||
      preparedStanzas[bestIdx]?.isChorus ||
      bestIdx === currentIndex + 2;

    if (targetIsInSlidingWindow) {
      // Si la estrofa actual sigue coincidiendo fuerte (repetición de línea/coro), exige margen claro
      if (currentScore >= 0.42 && bestScore - currentScore < 0.12) {
        return { index: currentIndex, confidence: Math.min(99, Math.round(currentScore * 100)) };
      }
    } else {
      // Salto fuera de ventana (retroceso lejano o salto de varias estrofas): exige confianza alta anti-salto
      if (bestScore < 0.66 || bestScore - currentScore < 0.22 || (bigramCounts[bestIdx] < 2 && hitCounts[bestIdx] < 3.6)) {
        return currentScore >= 0.36
          ? { index: currentIndex, confidence: Math.min(99, Math.round(currentScore * 100)) }
          : null;
      }
    }
  }

  return { index: bestIdx, confidence: Math.min(99, Math.round(bestScore * 100)) };
}

export function getSongsVocabularyTerms(maxTerms = 900) {
  ensureSongsIndexBuilt();
  if (songTermFreq.size === 0) return [];
  return Array.from(songTermFreq.entries())
    .filter(([word, count]) => count >= 2 && word.length >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxTerms);
}

export function getSongsIndexStats() {
  return {
    ready: songsIndexReady,
    updating: Boolean(songBuildJob),
    fingerprint: activeSongsFingerprint || songBuildJob?.fingerprint || 's:0',
    songsCount: indexedSongs.length,
    tokensCount: tokenToSongIds.size,
    updatedAt: songsLastUpdatedAt,
  };
}
