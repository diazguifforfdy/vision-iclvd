// Motor de búsqueda e índice bíblico normalizado (100% offline, sin duplicar la fuente de verdad).
// Construye en segundo plano (rebanadas idle no bloqueantes) un índice invertido de tokens,
// mapa O(1) de libro/capítulo y contador de vocabulario frecuente para consultas < 1 ms en cabina.

let indexedVerses = [];
let chapterMap = new Map();
let bookListNorm = [];
let tokenToVerseIds = new Map();
let prefix3ToWords = new Map();
let termFreq = new Map();
let scratchHits = new Uint8Array(0);
let scratchStamp = new Uint16Array(0);
let currentStamp = 1;

let activeFingerprint = '';
let activeSourceRef = null;
let buildState = null; // { source, bookIdx, items, chapMap, booksNorm, tokMap, prefMap, freqMap, fingerprint }
let built = false;
let lastUpdatedAt = 0;
const indexListeners = new Set();
const adHocBibleCache = new WeakMap();

export const normalizeBibleText = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const READING_STOP = new Set([
  'para', 'como', 'pero', 'porque', 'cuando', 'donde', 'quien', 'todo', 'toda',
  'todos', 'todas', 'esta', 'este', 'esto', 'estos', 'aqui', 'ahora', 'entonces',
  'sobre', 'entre', 'hasta', 'desde', 'segun', 'contra', 'dice', 'dijo', 'senor',
  'dios', 'cristo', 'jesus', 'amen', 'hermanos', 'biblia', 'capitulo', 'verso',
]);

export function computeBibleFingerprint(bibliaArray) {
  if (!Array.isArray(bibliaArray) || bibliaArray.length === 0) return 'empty';
  let chapCount = 0;
  let verseCount = 0;
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < bibliaArray.length; i += 1) {
    const b = bibliaArray[i];
    const name = String(b?.book || b?.nombre || '');
    const chaps = b?.chapters || [];
    chapCount += chaps.length;
    for (let c = 0; c < name.length; c += 1) {
      hash ^= name.charCodeAt(c);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    if (chaps.length > 0) {
      const firstVerses = chaps[0]?.verses || [];
      const lastVerses = chaps[chaps.length - 1]?.verses || [];
      verseCount += firstVerses.length + (chaps.length > 1 ? lastVerses.length : 0);
      const sample = `${firstVerses[0] || ''}|${lastVerses[lastVerses.length - 1] || ''}`;
      for (let k = 0; k < sample.length; k += 4) {
        hash ^= sample.charCodeAt(k);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
    }
  }
  return `b:${bibliaArray.length}:${chapCount}:${verseCount}:${hash.toString(36)}`;
}

function notifyBibleListeners() {
  for (const fn of indexListeners) {
    try { fn(getBibleIndexStats()); } catch { /* ignore */ }
  }
}

export function onBibleIndexUpdated(listener) {
  if (typeof listener !== 'function') return () => {};
  indexListeners.add(listener);
  return () => indexListeners.delete(listener);
}

function createBuildJob(bibliaArray, fingerprint) {
  return {
    source: bibliaArray || [],
    fingerprint,
    bookIdx: 0,
    items: [],
    chapMap: new Map(),
    booksNorm: [],
    tokMap: new Map(),
    prefMap: new Map(),
    freqMap: new Map(),
    timerId: null,
  };
}

function indexSingleBook(job, book) {
  if (!book) return;
  const bookName = book.book || book.nombre || '';
  const bookNorm = normalizeBibleText(bookName);
  if (!bookNorm) return;

  job.booksNorm.push({ bookObj: book, canonicalBook: bookName, bookNorm });
  const bookTokens = bookNorm.split(' ').filter((t) => t.length >= 3);

  const chapters = book.chapters || [];
  for (let c = 0; c < chapters.length; c += 1) {
    const chap = chapters[c];
    const chapNum = Number(chap.chapter);
    const verses = chap.verses || [];
    job.chapMap.set(`${bookNorm}|${chapNum}`, {
      canonicalBook: bookName,
      chapter: chapNum,
      verses, // Referencia directa: no duplica el arreglo fuente
    });

    for (let v = 0; v < verses.length; v += 1) {
      const vText = verses[v];
      const textStr = typeof vText === 'string' ? vText : String(vText || '');
      const norm = normalizeBibleText(textStr);
      const verseId = job.items.length;

      job.items.push({
        libro: bookName,
        capitulo: chapNum,
        numero: v + 1,
        texto: textStr, // Referencia directa al string original
        _norm: norm,
        _bookNorm: bookNorm,
      });

      const seenInVerse = new Set();
      const words = norm ? norm.split(' ') : [];
      for (let w = 0; w < words.length; w += 1) {
        const tok = words[w];
        if (tok.length < 3 || seenInVerse.has(tok)) continue;
        seenInVerse.add(tok);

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
        postings.push(verseId);

        if (tok.length >= 4 && !READING_STOP.has(tok) && !/^\d+$/.test(tok)) {
          job.freqMap.set(tok, (job.freqMap.get(tok) || 0) + 1);
        }
      }

      for (let bt = 0; bt < bookTokens.length; bt += 1) {
        const bTok = bookTokens[bt];
        if (seenInVerse.has(bTok)) continue;
        seenInVerse.add(bTok);
        let postings = job.tokMap.get(bTok);
        if (!postings) {
          postings = [];
          job.tokMap.set(bTok, postings);
          const p3 = bTok.slice(0, 3);
          let bucket = job.prefMap.get(p3);
          if (!bucket) {
            bucket = [];
            job.prefMap.set(p3, bucket);
          }
          bucket.push(bTok);
        }
        postings.push(verseId);
      }
    }
  }
}

function finalizeBuildJob(job) {
  indexedVerses = job.items;
  chapterMap = job.chapMap;
  bookListNorm = job.booksNorm;
  tokenToVerseIds = job.tokMap;
  prefix3ToWords = job.prefMap;
  termFreq = job.freqMap;
  if (scratchHits.length < indexedVerses.length) {
    scratchHits = new Uint8Array(indexedVerses.length);
    scratchStamp = new Uint16Array(indexedVerses.length);
    currentStamp = 1;
  }
  activeFingerprint = job.fingerprint;
  activeSourceRef = job.source;
  built = true;
  buildState = null;
  lastUpdatedAt = Date.now();
  notifyBibleListeners();
}

function scheduleNextSlice(job) {
  const schedule =
    typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? (fn) => window.requestIdleCallback(fn, { timeout: 600 })
      : (fn) => setTimeout(fn, 16);

  job.timerId = schedule(() => {
    if (buildState !== job) return;
    const end = Math.min(job.source.length, job.bookIdx + 10);
    while (job.bookIdx < end) {
      indexSingleBook(job, job.source[job.bookIdx]);
      job.bookIdx += 1;
    }
    if (job.bookIdx >= job.source.length) {
      finalizeBuildJob(job);
    } else {
      scheduleNextSlice(job);
    }
  });
}

// Completa de inmediato cualquier rebanada pendiente si llega una consulta antes del idle
export function ensureBibleIndexBuilt(optionalBibliaArray = null) {
  if (Array.isArray(optionalBibliaArray) && optionalBibliaArray.length > 0) {
    const fp = computeBibleFingerprint(optionalBibliaArray);
    if (fp !== activeFingerprint && (!buildState || buildState.fingerprint !== fp)) {
      buildBibleIndex(optionalBibliaArray, { immediate: true });
      return;
    }
  }
  if (!built && buildState) {
    const job = buildState;
    while (job.bookIdx < job.source.length) {
      indexSingleBook(job, job.source[job.bookIdx]);
      job.bookIdx += 1;
    }
    finalizeBuildJob(job);
  }
}

// Registra o actualiza la fuente bíblica en segundo plano solo cuando cambia su huella
export function buildBibleIndex(bibliaArray, options = {}) {
  const arr = Array.isArray(bibliaArray) ? bibliaArray : [];
  const fp = computeBibleFingerprint(arr);

  if (built && fp === activeFingerprint && !options.force) {
    return getBibleIndexStats();
  }
  if (buildState && buildState.fingerprint === fp && !options.force && !options.immediate) {
    return getBibleIndexStats();
  }

  built = false;
  const job = createBuildJob(arr, fp);
  buildState = job;

  if (options.immediate || arr.length <= 6) {
    ensureBibleIndexBuilt();
  } else {
    scheduleNextSlice(job);
  }
  return getBibleIndexStats();
}

function nextScratchStamp() {
  currentStamp += 1;
  if (currentStamp >= 65530) {
    scratchStamp.fill(0);
    currentStamp = 1;
  }
  return currentStamp;
}

function collectCandidateIdsForTokens(tokens, minTokenHits = 1) {
  if (tokens.length === 0 || indexedVerses.length === 0) return null;
  const longTokens = tokens.filter((t) => t.length >= 3);
  if (longTokens.length === 0) return null;

  const stamp = nextScratchStamp();
  const candidates = [];
  const tokenStamp = new Uint16Array(indexedVerses.length);
  let tokRound = 0;

  for (let t = 0; t < longTokens.length; t += 1) {
    const tok = longTokens[t];
    tokRound += 1;
    const p3 = tok.slice(0, 3);
    const words = prefix3ToWords.get(p3);
    if (!words) continue;

    for (let w = 0; w < words.length; w += 1) {
      const dictWord = words[w];
      if (!dictWord.startsWith(tok)) continue;
      const postings = tokenToVerseIds.get(dictWord);
      if (!postings) continue;

      for (let p = 0; p < postings.length; p += 1) {
        const vid = postings[p];
        if (tokenStamp[vid] === tokRound) continue;
        tokenStamp[vid] = tokRound;

        if (scratchStamp[vid] !== stamp) {
          scratchStamp[vid] = stamp;
          scratchHits[vid] = 1;
        } else {
          scratchHits[vid] += 1;
        }
        if (scratchHits[vid] === minTokenHits) {
          candidates.push(vid);
        }
      }
    }
  }
  return candidates;
}

// Búsqueda rápida multi-término insensible a acentos sobre el índice invertido
export function suggestBible(query, limit = 50) {
  ensureBibleIndexBuilt();
  const qNorm = normalizeBibleText(query);
  if (!qNorm || indexedVerses.length === 0) return [];

  const tokens = qNorm.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const longCount = tokens.filter((t) => t.length >= 3).length;
  const minRequired = tokens.length >= 3 ? Math.max(2, Math.ceil(tokens.length * 0.6)) : tokens.length;
  const minIndexHits = longCount >= 2 ? Math.max(1, Math.min(longCount, minRequired - 1)) : 1;

  const candidateIds = collectCandidateIdsForTokens(tokens, minIndexHits);
  const exactMatches = [];
  const scoredMatches = [];

  const inspectVerse = (item) => {
    const hay = item._norm;
    if (hay.includes(qNorm)) {
      exactMatches.push({
        libro: item.libro,
        capitulo: item.capitulo,
        numero: item.numero,
        texto: item.texto,
      });
      return exactMatches.length >= limit;
    }

    if (tokens.length > 1) {
      let hits = 0;
      for (let t = 0; t < tokens.length; t += 1) {
        const tok = tokens[t];
        if (hay.includes(tok) || item._bookNorm.includes(tok)) {
          hits += 1;
        }
      }
      if (hits >= minRequired) {
        scoredMatches.push({
          libro: item.libro,
          capitulo: item.capitulo,
          numero: item.numero,
          texto: item.texto,
          _hits: hits,
        });
      }
    }
    return false;
  };

  if (candidateIds && candidateIds.length > 0) {
    candidateIds.sort((a, b) => a - b);
    for (let i = 0; i < candidateIds.length; i += 1) {
      if (inspectVerse(indexedVerses[candidateIds[i]])) break;
    }
  } else {
    // Respaldo lineal para consultas de 2 letras o subcadenas internas
    for (let i = 0; i < indexedVerses.length; i += 1) {
      if (inspectVerse(indexedVerses[i])) break;
    }
  }

  if (scoredMatches.length > 1) {
    scoredMatches.sort((a, b) => b._hits - a._hits);
  }

  return exactMatches
    .concat(scoredMatches.slice(0, limit).map(({ _hits, ...rest }) => rest))
    .slice(0, limit);
}

/**
 * Detecta si el pastor o lector está leyendo un versículo en voz alta aunque NO haya dicho el libro/capítulo.
 * Usa el índice invertido de tokens para evaluar solo versículos candidatos (< 1 ms).
 */
export function matchLiveBibleReading(transcript, limit = 3) {
  ensureBibleIndexBuilt();
  const clean = normalizeBibleText(transcript).slice(-240);
  if (clean.length < 18 || indexedVerses.length === 0) return [];

  const tokens = clean.split(' ').filter((w) => w.length >= 4 && !READING_STOP.has(w));
  if (tokens.length < 3) return [];

  const uniqueTokens = Array.from(new Set(tokens.slice(-12)));
  if (uniqueTokens.length < 3) return [];

  const rawWords = clean.split(' ').filter(Boolean).slice(-18);
  const trigrams = [];
  for (let i = 0; i <= rawWords.length - 3; i += 1) {
    const tri = `${rawWords[i]} ${rawWords[i + 1]} ${rawWords[i + 2]}`;
    if (tri.length >= 11) trigrams.push(tri);
  }

  // Prefiltra versículos con al menos 2 tokens coincidentes en el índice invertido
  const candidateIds = collectCandidateIdsForTokens(uniqueTokens, 2) || [];
  const scored = [];

  for (let c = 0; c < candidateIds.length; c += 1) {
    const item = indexedVerses[candidateIds[c]];
    const hay = item._norm;

    let tokenHits = 0;
    for (let t = 0; t < uniqueTokens.length; t += 1) {
      if (hay.includes(uniqueTokens[t])) tokenHits += 1;
    }
    if (tokenHits < 3) continue;

    let triHits = 0;
    for (let g = 0; g < trigrams.length; g += 1) {
      if (hay.includes(trigrams[g])) triHits += 1;
    }

    const score = (tokenHits / Math.min(7, uniqueTokens.length)) * 0.65 + Math.min(0.45, triHits * 0.22);
    if (score >= 0.48 || triHits >= 1) {
      scored.push({
        book: item.libro,
        chapter: item.capitulo,
        verse: item.numero,
        text: item.texto,
        ref: `${item.libro} ${item.capitulo}:${item.numero}`,
        confidence: triHits >= 1 && tokenHits >= 4 ? 'lectura' : 'tema',
        score: Math.min(0.99, score),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

function getAdHocChapterMap(bibliaArray) {
  let cached = adHocBibleCache.get(bibliaArray);
  if (cached) return cached;
  cached = new Map();
  for (let i = 0; i < bibliaArray.length; i += 1) {
    const b = bibliaArray[i];
    const canonicalBook = b?.book || b?.nombre || '';
    const bNorm = normalizeBibleText(canonicalBook);
    const chaps = b?.chapters || [];
    for (let c = 0; c < chaps.length; c += 1) {
      const chapNum = Number(chaps[c].chapter);
      cached.set(`${bNorm}|${chapNum}`, {
        canonicalBook,
        chapter: chapNum,
        verses: chaps[c].verses || [],
      });
    }
  }
  adHocBibleCache.set(bibliaArray, cached);
  return cached;
}

// Resolución O(1) de libro + capítulo + versículo sobre el índice activo (o caché ligero para arreglos externos)
export function getIndexedBibleVerse(book, chapter, verse = 1, fallbackBiblia = null, clampVerse = true) {
  const bNorm = normalizeBibleText(book);
  const chapNum = Number(chapter);
  if (!bNorm || !chapNum) return null;

  let mapToUse = null;
  if (Array.isArray(fallbackBiblia) && fallbackBiblia.length > 0) {
    if (built && fallbackBiblia === activeSourceRef) {
      mapToUse = chapterMap;
    } else {
      mapToUse = getAdHocChapterMap(fallbackBiblia);
    }
  } else {
    ensureBibleIndexBuilt();
    mapToUse = chapterMap;
  }

  const entry = mapToUse.get(`${bNorm}|${chapNum}`);
  if (!entry || !entry.verses || entry.verses.length === 0) return null;

  const requested = Number(verse) || 1;
  if (!clampVerse && (requested < 1 || requested > entry.verses.length)) return null;
  const safeVerse = Math.min(Math.max(1, requested), entry.verses.length);
  return {
    book: entry.canonicalBook,
    chapter: chapNum,
    verse: safeVerse,
    totalVerses: entry.verses.length,
    text: entry.verses[safeVerse - 1] || '',
    ref: `${entry.canonicalBook} ${chapNum}:${safeVerse}`,
  };
}

/**
 * Parsea una cita bíblica directa escrita por el operador:
 * Ej: "Juan 3:16", "apoc 10 7", "1 cor 13:4", "isaias 52", "sal 23 1"
 */
export function parseBibleCitation(query, bibliaArray = []) {
  const clean = normalizeBibleText(query);
  const source = Array.isArray(bibliaArray) && bibliaArray.length > 0 ? bibliaArray : activeSourceRef || [];
  if (!clean || source.length === 0) return null;

  const m = clean.match(/^(\d?\s*[a-z]+(?:\s+[a-z]+)?)\s+(\d+)(?:\s+(\d+))?$/);
  if (!m) return null;

  const rawBook = m[1].replace(/\s+/g, ' ').trim();
  const chapterNum = Number(m[2]);
  const verseNum = m[3] ? Number(m[3]) : 1;
  if (!chapterNum || chapterNum < 1) return null;

  let matchedBook = null;
  if (built && source === activeSourceRef && bookListNorm.length > 0) {
    matchedBook =
      bookListNorm.find((b) => b.bookNorm === rawBook)?.bookObj ||
      bookListNorm.find((b) => b.bookNorm.startsWith(rawBook))?.bookObj ||
      (rawBook.length >= 3 ? bookListNorm.find((b) => b.bookNorm.includes(rawBook))?.bookObj : null);
  } else {
    matchedBook =
      source.find((b) => normalizeBibleText(b.book || b.nombre) === rawBook) ||
      source.find((b) => normalizeBibleText(b.book || b.nombre).startsWith(rawBook)) ||
      (rawBook.length >= 3 ? source.find((b) => normalizeBibleText(b.book || b.nombre).includes(rawBook)) : null);
  }
  if (!matchedBook) return null;

  const resolved = getIndexedBibleVerse(matchedBook.book || matchedBook.nombre, chapterNum, verseNum, source, true);
  if (!resolved) return null;

  return {
    book: resolved.book,
    chapter: resolved.chapter,
    verse: resolved.verse,
    hasExplicitVerse: Boolean(m[3]),
    text: resolved.text,
  };
}

export function getBibleVocabularyTerms(maxTerms = 1400) {
  ensureBibleIndexBuilt();
  if (termFreq.size === 0) return [];
  return Array.from(termFreq.entries())
    .filter(([word, count]) => count >= 3 && word.length >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxTerms);
}

export function getBibleIndexStats() {
  return {
    ready: built,
    updating: Boolean(buildState),
    fingerprint: activeFingerprint || buildState?.fingerprint || 'empty',
    booksCount: bookListNorm.length,
    versesCount: indexedVerses.length,
    tokensCount: tokenToVerseIds.size,
    updatedAt: lastUpdatedAt,
  };
}

export default {
  normalizeBibleText,
  computeBibleFingerprint,
  buildBibleIndex,
  ensureBibleIndexBuilt,
  suggestBible,
  matchLiveBibleReading,
  getIndexedBibleVerse,
  parseBibleCitation,
  getBibleVocabularyTerms,
  getBibleIndexStats,
  onBibleIndexUpdated,
};
