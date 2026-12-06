// Motor de búsqueda bíblica optimizado (sin bloqueo del hilo principal).
// Reemplaza la indexación pesada de Fuse.js sobre 31.102 versículos por un índice
// normalizado ligero con construcción diferida (idle) y búsqueda < 10 ms.

let indexedVerses = [];
let pendingSource = null;
let built = false;

const normalize = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function buildNow(bibliaArray) {
  const items = [];
  (bibliaArray || []).forEach((book) => {
    const bookName = book.book || book.nombre || '';
    const bookNorm = normalize(bookName);
    (book.chapters || []).forEach((chap) => {
      const chapNum = chap.chapter;
      (chap.verses || []).forEach((vText, idx) => {
        const textStr = String(vText || '');
        items.push({
          libro: bookName,
          capitulo: chapNum,
          numero: idx + 1,
          texto: textStr,
          _norm: normalize(textStr),
          _bookNorm: bookNorm,
        });
      });
    });
  });
  indexedVerses = items;
  built = true;
  pendingSource = null;
}

// Registra la fuente bíblica y construye el índice en tiempo inactivo para no congelar el arranque
export function buildBibleIndex(bibliaArray) {
  pendingSource = bibliaArray || [];
  built = false;

  const schedule =
    typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
      ? (fn) => window.requestIdleCallback(fn, { timeout: 1500 })
      : (fn) => setTimeout(fn, 120);

  schedule(() => {
    if (!built && pendingSource) {
      buildNow(pendingSource);
    }
  });
}

// Búsqueda rápida multi-término insensible a acentos, priorizando frase exacta y mayor coincidencia de palabras
export function suggestBible(query, limit = 50) {
  if (!built && pendingSource) {
    buildNow(pendingSource);
  }
  const qNorm = normalize(query);
  if (!qNorm || indexedVerses.length === 0) return [];

  const tokens = qNorm.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const exactMatches = [];
  const scoredMatches = [];

  for (let i = 0; i < indexedVerses.length; i += 1) {
    const item = indexedVerses[i];
    const hay = item._norm;

    if (hay.includes(qNorm)) {
      exactMatches.push({
        libro: item.libro,
        capitulo: item.capitulo,
        numero: item.numero,
        texto: item.texto,
      });
      if (exactMatches.length >= limit) break;
      continue;
    }

    if (tokens.length > 1) {
      let hits = 0;
      for (let t = 0; t < tokens.length; t += 1) {
        const tok = tokens[t];
        if (hay.includes(tok) || item._bookNorm.includes(tok)) {
          hits += 1;
        }
      }
      const minRequired = tokens.length >= 3 ? Math.max(2, Math.ceil(tokens.length * 0.6)) : tokens.length;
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
  }

  if (scoredMatches.length > 1) {
    scoredMatches.sort((a, b) => b._hits - a._hits);
  }

  return exactMatches
    .concat(scoredMatches.slice(0, limit).map(({ _hits, ...rest }) => rest))
    .slice(0, limit);
}

const READING_STOP = new Set([
  'para', 'como', 'pero', 'porque', 'cuando', 'donde', 'quien', 'todo', 'toda',
  'todos', 'todas', 'esta', 'este', 'esto', 'estos', 'aqui', 'ahora', 'entonces',
  'sobre', 'entre', 'hasta', 'desde', 'segun', 'contra', 'dice', 'dijo', 'senor',
  'dios', 'cristo', 'jesus', 'amen', 'hermanos', 'biblia', 'capitulo', 'verso',
]);

/**
 * Detecta si el pastor o lector está leyendo un versículo en voz alta aunque NO haya dicho el libro/capítulo.
 * Ej: "cuán hermosos son sobre los montes los pies del que trae alegres nuevas" -> Isaías 52:7.
 */
export function matchLiveBibleReading(transcript, limit = 3) {
  if (!built && pendingSource) {
    buildNow(pendingSource);
  }
  const clean = normalize(transcript).slice(-240);
  if (clean.length < 18 || indexedVerses.length === 0) return [];

  const tokens = clean.split(' ').filter((w) => w.length >= 4 && !READING_STOP.has(w));
  if (tokens.length < 3) return [];

  const uniqueTokens = Array.from(new Set(tokens.slice(-12)));
  const rawWords = clean.split(' ').filter(Boolean).slice(-18);
  const trigrams = [];
  for (let i = 0; i <= rawWords.length - 3; i += 1) {
    const tri = `${rawWords[i]} ${rawWords[i + 1]} ${rawWords[i + 2]}`;
    if (tri.length >= 11) trigrams.push(tri);
  }

  const scored = [];
  for (let i = 0; i < indexedVerses.length; i += 1) {
    const item = indexedVerses[i];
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

    const score = tokenHits / Math.min(7, uniqueTokens.length) * 0.65 + Math.min(0.45, triHits * 0.22);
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

/**
 * Parsea una cita bíblica directa escrita por el operador:
 * Ej: "Juan 3:16", "apoc 10 7", "1 cor 13:4", "isaias 52", "sal 23 1"
 */
export function parseBibleCitation(query, bibliaArray = []) {
  const clean = normalize(query);
  if (!clean || !Array.isArray(bibliaArray) || bibliaArray.length === 0) return null;

  const m = clean.match(/^(\d?\s*[a-z]+(?:\s+[a-z]+)?)\s+(\d+)(?:\s+(\d+))?$/);
  if (!m) return null;

  const rawBook = m[1].replace(/\s+/g, ' ').trim();
  const chapterNum = Number(m[2]);
  const verseNum = m[3] ? Number(m[3]) : 1;
  if (!chapterNum || chapterNum < 1) return null;

  // Buscar libro por coincidencia exacta, inicio de nombre o abreviatura sin número
  let matchedBook = bibliaArray.find((b) => normalize(b.book || b.nombre) === rawBook);
  if (!matchedBook) {
    matchedBook = bibliaArray.find((b) => normalize(b.book || b.nombre).startsWith(rawBook));
  }
  if (!matchedBook && rawBook.length >= 3) {
    matchedBook = bibliaArray.find((b) => normalize(b.book || b.nombre).includes(rawBook));
  }
  if (!matchedBook) return null;

  const chapters = matchedBook.chapters || [];
  const chapObj = chapters.find((c) => Number(c.chapter) === chapterNum);
  if (!chapObj) return null;

  const verses = chapObj.verses || [];
  const clampedVerse = Math.max(1, Math.min(verses.length || 1, verseNum));
  return {
    book: matchedBook.book || matchedBook.nombre,
    chapter: chapterNum,
    verse: clampedVerse,
    hasExplicitVerse: Boolean(m[3]),
    text: verses[clampedVerse - 1] || '',
  };
}

export default {
  buildBibleIndex,
  suggestBible,
  matchLiveBibleReading,
  parseBibleCitation,
};
