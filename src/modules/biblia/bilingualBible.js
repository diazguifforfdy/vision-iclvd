// Motor de Biblia Bilingüe (Español RVR1960 + Inglés KJV/Personalizada)
// Funciona 100% offline (con archivo JSON importado o caché local) y online (bible-api.com por capítulo).

export const ES_TO_EN_BOOKS = {
  'Génesis': 'Genesis',
  'Éxodo': 'Exodus',
  'Levítico': 'Leviticus',
  'Números': 'Numbers',
  'Deuteronomio': 'Deuteronomy',
  'Josué': 'Joshua',
  'Jueces': 'Judges',
  'Rut': 'Ruth',
  '1 Samuel': '1 Samuel',
  '2 Samuel': '2 Samuel',
  '1 Reyes': '1 Kings',
  '2 Reyes': '2 Kings',
  '1 Crónicas': '1 Chronicles',
  '2 Crónicas': '2 Chronicles',
  'Esdras': 'Ezra',
  'Nehemías': 'Nehemiah',
  'Ester': 'Esther',
  'Job': 'Job',
  'Salmos': 'Psalms',
  'Proverbios': 'Proverbs',
  'Eclesiastés': 'Ecclesiastes',
  'Cantares': 'Song of Solomon',
  'Isaías': 'Isaiah',
  'Jeremías': 'Jeremiah',
  'Lamentaciones': 'Lamentations',
  'Ezequiel': 'Ezekiel',
  'Daniel': 'Daniel',
  'Oseas': 'Hosea',
  'Joel': 'Joel',
  'Amós': 'Amos',
  'Abdías': 'Obadiah',
  'Jonás': 'Jonah',
  'Miqueas': 'Micah',
  'Nahúm': 'Nahum',
  'Habacuc': 'Habakkuk',
  'Sofonías': 'Zephaniah',
  'Hageo': 'Haggai',
  'Zacarías': 'Zechariah',
  'Malaquías': 'Malachi',
  'Mateo': 'Matthew',
  'Marcos': 'Mark',
  'Lucas': 'Luke',
  'Juan': 'John',
  'Hechos': 'Acts',
  'Romanos': 'Romans',
  '1 Corintios': '1 Corinthians',
  '2 Corintios': '2 Corinthians',
  'Gálatas': 'Galatians',
  'Efesios': 'Ephesians',
  'Filipenses': 'Philippians',
  'Colosenses': 'Colossians',
  '1 Tesalonicenses': '1 Thessalonians',
  '2 Tesalonicenses': '2 Thessalonians',
  '1 Timoteo': '1 Timothy',
  '2 Timoteo': '2 Timothy',
  'Tito': 'Titus',
  'Filemón': 'Philemon',
  'Hebreos': 'Hebrews',
  'Santiago': 'James',
  '1 Pedro': '1 Peter',
  '2 Pedro': '2 Peter',
  '1 Juan': '1 John',
  '2 Juan': '2 John',
  '3 Juan': '3 John',
  'Judas': 'Jude',
  'Apocalipsis': 'Revelation',
};

// Mapeo inverso normalizado (minúsculas, sin acentos) -> nombre canónico en inglés
const NORMALIZE = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^st\.?\s+|^s\.?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const EN_BOOK_ALIASES = {
  'psalm': 'Psalms',
  'psalms': 'Psalms',
  'song of songs': 'Song of Solomon',
  'song of solomon': 'Song of Solomon',
  'canticles': 'Song of Solomon',
  'revelation': 'Revelation',
  'revelations': 'Revelation',
  'acts of the apostles': 'Acts',
};

Object.values(ES_TO_EN_BOOKS).forEach((en) => {
  EN_BOOK_ALIASES[NORMALIZE(en)] = en;
});
Object.entries(ES_TO_EN_BOOKS).forEach(([es, en]) => {
  EN_BOOK_ALIASES[NORMALIZE(es)] = en;
});

function canonicalEnBook(name) {
  const n = NORMALIZE(name);
  if (EN_BOOK_ALIASES[n]) return EN_BOOK_ALIASES[n];
  // Variantes romanas: I Samuel -> 1 Samuel
  const roman = n
    .replace(/^iii\s+/, '3 ')
    .replace(/^ii\s+/, '2 ')
    .replace(/^i\s+/, '1 ');
  return EN_BOOK_ALIASES[roman] || String(name || '').trim();
}

export function getEnglishBookName(spanishBook) {
  return ES_TO_EN_BOOKS[spanishBook] || canonicalEnBook(spanishBook);
}

// Normaliza cualquier formato común de Biblia JSON en inglés a:
// { [EnglishBookName]: { [chapterNumber]: string[] (0-based verses) } }
export function normalizeEnglishBible(raw) {
  const map = {};
  if (!raw) return map;

  const setVerse = (bookName, chapNum, verseIdx, text) => {
    const en = canonicalEnBook(bookName);
    if (!en || !chapNum || verseIdx < 0) return;
    if (!map[en]) map[en] = {};
    if (!map[en][chapNum]) map[en][chapNum] = [];
    map[en][chapNum][verseIdx] = String(text || '').trim();
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      // Formato flat: [{ book, chapter, verse, text }]
      if ('verse' in item && 'text' in item) {
        setVerse(item.book || item.book_name || item.name, Number(item.chapter), Number(item.verse) - 1, item.text);
        continue;
      }
      // Formato por libro: [{ book/name, chapters: [...] }]
      const bookName = item.book || item.name || item.title;
      if (!bookName || !Array.isArray(item.chapters)) continue;
      item.chapters.forEach((ch, ci) => {
        if (Array.isArray(ch)) {
          ch.forEach((vText, vi) => setVerse(bookName, ci + 1, vi, vText));
        } else if (ch && typeof ch === 'object' && Array.isArray(ch.verses)) {
          const chNum = Number(ch.chapter) || ci + 1;
          ch.verses.forEach((v, vi) => {
            if (typeof v === 'string') setVerse(bookName, chNum, vi, v);
            else if (v && typeof v === 'object') setVerse(bookName, chNum, (Number(v.verse) || vi + 1) - 1, v.text);
          });
        }
      });
    }
    return map;
  }

  if (typeof raw === 'object') {
    // Formato { verses: [...] }
    if (Array.isArray(raw.verses)) {
      return normalizeEnglishBible(raw.verses);
    }
    // Formato diccionario { "Genesis": { "1": { "1": "In the beginning..." } } }
    for (const [bookKey, chaptersObj] of Object.entries(raw)) {
      if (!chaptersObj || typeof chaptersObj !== 'object') continue;
      for (const [chKey, versesObj] of Object.entries(chaptersObj)) {
        const chNum = Number(chKey);
        if (Number.isNaN(chNum)) continue;
        if (Array.isArray(versesObj)) {
          versesObj.forEach((vText, vi) => setVerse(bookKey, chNum, vi, vText));
        } else if (versesObj && typeof versesObj === 'object') {
          for (const [vKey, vText] of Object.entries(versesObj)) {
            const vNum = Number(vKey);
            if (!Number.isNaN(vNum)) setVerse(bookKey, chNum, vNum - 1, vText);
          }
        }
      }
    }
  }
  return map;
}

// Caché persistente para capítulos descargados online (quedan disponibles offline luego)
const CACHE_KEY = 'iclvd_en_bible_chapter_cache_v1';
let offlineEnglishMap = {};
let chapterCache = {};
const inflightChapters = new Map();

function loadChapterCache() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveChapterCache() {
  if (typeof window === 'undefined') return;
  try {
    // Limita a ~250 capítulos en localStorage para no saturar cuota
    const keys = Object.keys(chapterCache);
    if (keys.length > 250) {
      for (const k of keys.slice(0, keys.length - 250)) {
        delete chapterCache[k];
      }
    }
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(chapterCache));
  } catch {
    // ignorar cuota llena
  }
}

chapterCache = loadChapterCache();

// Versículos clave incorporados offline (KJV dominio público) como respaldo inmediato
const BUILTIN_KJV_SAMPLE = {
  'Genesis|1|1': 'In the beginning God created the heaven and the earth.',
  'Psalms|23|1': 'The LORD is my shepherd; I shall not want.',
  'Isaiah|53|5': 'But he was wounded for our transgressions, he was bruised for our iniquities: the chastisement of our peace was upon him; and with his stripes we are healed.',
  'Malachi|4|5': 'Behold, I will send you Elijah the prophet before the coming of the great and dreadful day of the LORD:',
  'Malachi|4|6': 'And he shall turn the heart of the fathers to the children, and the heart of the children to their fathers, lest I come and smite the earth with a curse.',
  'Matthew|28|19': 'Go ye therefore, and teach all nations, baptizing them in the name of the Father, and of the Son, and of the Holy Ghost:',
  'John|1|1': 'In the beginning was the Word, and the Word was with God, and the Word was God.',
  'John|3|16': 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.',
  'John|14|6': 'Jesus saith unto him, I am the way, the truth, and the life: no man cometh unto the Father, but by me.',
  'Acts|2|38': 'Then Peter said unto them, Repent, and be baptized every one of you in the name of Jesus Christ for the remission of sins, and ye shall receive the gift of the Holy Ghost.',
  'Romans|8|28': 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.',
  'Ephesians|4|5': 'One Lord, one faith, one baptism,',
  'Philippians|4|13': 'I can do all things through Christ which strengtheneth me.',
  'Hebrews|13|8': 'Jesus Christ the same yesterday, and to day, and for ever.',
  'Revelation|10|7': 'But in the days of the voice of the seventh angel, when he shall begin to sound, the mystery of God should be finished, as he hath declared to his servants the prophets.',
};

export function setOfflineEnglishBible(raw) {
  offlineEnglishMap = normalizeEnglishBible(raw);
  return Object.keys(offlineEnglishMap).length;
}

export function hasFullOfflineEnglishBible() {
  return Object.keys(offlineEnglishMap).length >= 60;
}

export async function initOfflineEnglishBible() {
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.loadEnglishBible) {
      const res = await window.electronAPI.loadEnglishBible();
      if (res && res.ok && res.data) {
        return setOfflineEnglishBible(res.data);
      }
    }
  } catch {
    // sin archivo offline aún
  }
  return 0;
}

export function getEnglishChapterSync(spanishBook, chapter) {
  const enBook = getEnglishBookName(spanishBook);
  const chNum = Number(chapter);
  if (offlineEnglishMap[enBook]?.[chNum]) {
    return offlineEnglishMap[enBook][chNum];
  }
  const cacheKey = `${enBook}|${chNum}`;
  if (Array.isArray(chapterCache[cacheKey])) {
    return chapterCache[cacheKey];
  }
  return null;
}

export function getEnglishVerseSync(spanishBook, chapter, verseNumber) {
  const ch = getEnglishChapterSync(spanishBook, chapter);
  const idx = Number(verseNumber) - 1;
  if (ch && ch[idx]) return ch[idx];
  const enBook = getEnglishBookName(spanishBook);
  return BUILTIN_KJV_SAMPLE[`${enBook}|${chapter}|${verseNumber}`] || '';
}

// Carga un capítulo completo en inglés (offline primero, luego API KJV con caché automático)
export async function fetchEnglishChapter(spanishBook, chapter) {
  const existing = getEnglishChapterSync(spanishBook, chapter);
  if (existing && existing.length > 0) return existing;

  const enBook = getEnglishBookName(spanishBook);
  const chNum = Number(chapter);
  const cacheKey = `${enBook}|${chNum}`;

  if (inflightChapters.has(cacheKey)) {
    return inflightChapters.get(cacheKey);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const req = (async () => {
    try {
      const url = `https://bible-api.com/${encodeURIComponent(`${enBook} ${chNum}`)}?translation=kjv`;
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data || !Array.isArray(data.verses) || data.verses.length === 0) return null;
      const verses = [];
      for (const v of data.verses) {
        const idx = Number(v.verse) - 1;
        if (idx >= 0) {
          verses[idx] = String(v.text || '').replace(/\s+/g, ' ').trim();
        }
      }
      chapterCache[cacheKey] = verses;
      saveChapterCache();
      return verses;
    } catch {
      return null;
    } finally {
      inflightChapters.delete(cacheKey);
    }
  })();

  inflightChapters.set(cacheKey, req);
  return req;
}

export async function getEnglishVerseAsync(spanishBook, chapter, verseNumber) {
  const syncText = getEnglishVerseSync(spanishBook, chapter, verseNumber);
  if (syncText) return syncText;
  const ch = await fetchEnglishChapter(spanishBook, chapter);
  const idx = Number(verseNumber) - 1;
  return (ch && ch[idx]) ? ch[idx] : '';
}

/**
 * Segmenta un versículo bíblico largo en párrafos cortos ordenados sin perder el hilo ni alterar el original.
 */
export function segmentLongVerse(rawText, maxChars = 155) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxChars) return clean ? [clean] : [];

  const segments = [];
  let rest = clean;

  while (rest.length > maxChars) {
    const windowStr = rest.slice(0, maxChars + 1);
    let cutIdx = -1;

    // Prioriza cortes naturales por puntuación fuerte o coma cerca del final del segmento
    for (const rx of [/[.;:!?]\s+/g, /,\s+/g]) {
      let match;
      let lastMatch = -1;
      while ((match = rx.exec(windowStr)) !== null) {
        if (match.index >= Math.floor(maxChars * 0.45)) {
          lastMatch = match.index + match[0].length;
        }
      }
      if (lastMatch > cutIdx) {
        cutIdx = lastMatch;
        break;
      }
    }

    if (cutIdx <= 0) {
      cutIdx = windowStr.lastIndexOf(' ');
    }
    if (cutIdx <= Math.floor(maxChars * 0.35)) {
      cutIdx = maxChars;
    }

    const head = rest.slice(0, cutIdx).trim();
    if (head) segments.push(head);
    rest = rest.slice(cutIdx).trim();
  }

  if (rest) segments.push(rest);
  return segments;
}

/**
 * Divide un texto en N partes proporcionales para alinear la traducción inglesa con segmentos del español.
 */
export function splitTextIntoNParts(rawText, n) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean || n <= 1) return clean ? [clean] : [];
  const words = clean.split(' ');
  if (words.length <= n) return words;
  const parts = [];
  for (let i = 0; i < n; i += 1) {
    const start = Math.round((i * words.length) / n);
    const end = Math.round(((i + 1) * words.length) / n);
    const slice = words.slice(start, end).join(' ').trim();
    if (slice) parts.push(slice);
  }
  return parts.length ? parts : [clean];
}

/**
 * Empareja palabra por palabra Español arriba / Inglés debajo en MAYÚSCULAS para vista interlineal bilingüe.
 */
export function buildWordByWordPairs(spanishText, englishText) {
  const esWords = String(spanishText || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const enWords = String(englishText || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (esWords.length === 0) return [];
  if (enWords.length === 0) {
    return esWords.map((w) => ({ es: w.toUpperCase(), en: '' }));
  }

  const pairs = [];
  for (let i = 0; i < esWords.length; i += 1) {
    const enStart = Math.floor((i * enWords.length) / esWords.length);
    const enEnd = Math.max(enStart + 1, Math.floor(((i + 1) * enWords.length) / esWords.length));
    const enChunk = enWords.slice(enStart, enEnd).join(' ');
    pairs.push({
      es: esWords[i].toUpperCase(),
      en: enChunk.toUpperCase(),
    });
  }
  return pairs;
}
