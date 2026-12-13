// Motor local (100% offline y de baja latencia) para analizar la transcripción
// del sermón en vivo: detecta referencias bíblicas habladas y extrae el tema/palabras clave
// para sugerir versículos y citas de los mensajes de forma discreta.

import { getIndexedBibleVerse } from '../../searchBible';

const NORMALIZE = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s:.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Aliases hablados en español e inglés -> nombre exacto del libro en bibliaData (RVR1960)
export const BOOK_PATTERNS = [
  ['1 Samuel', ['1 samuel', '1 de samuel', 'primera de samuel', 'primero de samuel', 'first samuel']],
  ['2 Samuel', ['2 samuel', '2 de samuel', 'segunda de samuel', 'segundo de samuel', 'second samuel']],
  ['1 Reyes', ['1 reyes', '1 de reyes', 'primera de reyes', 'primero de reyes', '1 kings', 'first kings']],
  ['2 Reyes', ['2 reyes', '2 de reyes', 'segunda de reyes', 'segundo de reyes', '2 kings', 'second kings']],
  ['1 Crónicas', ['1 cronicas', '1 de cronicas', 'primera de cronicas', '1 chronicles']],
  ['2 Crónicas', ['2 cronicas', '2 de cronicas', 'segunda de cronicas', '2 chronicles']],
  ['1 Corintios', ['1 corintios', '1 de corintios', 'primera de corintios', 'primera a los corintios', '1 corinthians']],
  ['2 Corintios', ['2 corintios', '2 de corintios', 'segunda de corintios', 'segunda a los corintios', '2 corinthians']],
  ['1 Tesalonicenses', ['1 tesalonicenses', '1 de tesalonicenses', 'primera de tesalonicenses', '1 thessalonians']],
  ['2 Tesalonicenses', ['2 tesalonicenses', '2 de tesalonicenses', 'segunda de tesalonicenses', '2 thessalonians']],
  ['1 Timoteo', ['1 timoteo', '1 de timoteo', 'primera de timoteo', '1 timothy']],
  ['2 Timoteo', ['2 timoteo', '2 de timoteo', 'segunda de timoteo', '2 timothy']],
  ['1 Pedro', ['1 pedro', '1 de pedro', 'primera de pedro', '1 peter']],
  ['2 Pedro', ['2 pedro', '2 de pedro', 'segunda de pedro', '2 peter']],
  ['1 Juan', ['1 juan', '1 de juan', 'primera de juan', 'primera de san juan', '1 john']],
  ['2 Juan', ['2 juan', '2 de juan', 'segunda de juan', '2 john']],
  ['3 Juan', ['3 juan', '3 de juan', 'tercera de juan', '3 john']],
  ['Génesis', ['genesis']],
  ['Éxodo', ['exodo', 'exodus']],
  ['Levítico', ['levitico', 'leviticus']],
  ['Números', ['numeros', 'numbers']],
  ['Deuteronomio', ['deuteronomio', 'deuteronomy']],
  ['Josué', ['josue', 'joshua']],
  ['Jueces', ['jueces', 'judges']],
  ['Rut', ['rut', 'ruth']],
  ['Esdras', ['esdras', 'ezra']],
  ['Nehemías', ['nehemias', 'nehemiah']],
  ['Ester', ['ester', 'esther']],
  ['Job', ['job']],
  ['Salmos', ['salmos', 'salmo', 'psalms', 'psalm']],
  ['Proverbios', ['proverbios', 'proverbio', 'proverbs']],
  ['Eclesiastés', ['eclesiastes', 'ecclesiastes']],
  ['Cantares', ['cantares', 'cantar de los cantares', 'song of solomon']],
  ['Isaías', ['isaias', 'isaiah']],
  ['Jeremías', ['jeremias', 'jeremiah']],
  ['Lamentaciones', ['lamentaciones', 'lamentations']],
  ['Ezequiel', ['ezequiel', 'ezekiel']],
  ['Daniel', ['daniel']],
  ['Oseas', ['oseas', 'hosea']],
  ['Joel', ['joel']],
  ['Amós', ['amos']],
  ['Abdías', ['abdias', 'obadiah']],
  ['Jonás', ['jonas', 'jonah']],
  ['Miqueas', ['miqueas', 'micah']],
  ['Nahúm', ['nahum']],
  ['Habacuc', ['habacuc', 'habakkuk']],
  ['Sofonías', ['sofonias', 'zephaniah']],
  ['Hageo', ['hageo', 'haggai']],
  ['Zacarías', ['zacarias', 'zechariah']],
  ['Malaquías', ['malaquias', 'malachi']],
  ['Mateo', ['san mateo', 'mateo', 'matthew']],
  ['Marcos', ['san marcos', 'marcos', 'mark']],
  ['Lucas', ['san lucas', 'lucas', 'luke']],
  ['Juan', ['san juan', 'juan', 'john']],
  ['Hechos', ['hechos de los apostoles', 'hechos', 'acts']],
  ['Romanos', ['romanos', 'romans']],
  ['Gálatas', ['galatas', 'galatians']],
  ['Efesios', ['efesios', 'ephesians']],
  ['Filipenses', ['filipenses', 'philippians']],
  ['Colosenses', ['colosenses', 'colossians']],
  ['Tito', ['tito', 'titus']],
  ['Filemón', ['filemon', 'philemon']],
  ['Hebreos', ['hebreos', 'hebrews']],
  ['Santiago', ['santiago', 'james']],
  ['Judas', ['judas', 'jude']],
  ['Apocalipsis', ['apocalipsis', 'revelacion', 'revelation']],
];

// Conversor precompilado de números hablados en español (1..150) a dígitos en una sola pasada
const SPANISH_NUMBERS = [
  ['ciento cincuenta', '150'], ['ciento cuarenta', '140'], ['ciento treinta', '130'],
  ['ciento veinte', '120'], ['ciento diez', '110'], ['cien', '100'],
  ['noventa y nueve', '99'], ['noventa y ocho', '98'], ['noventa y siete', '97'], ['noventa y seis', '96'],
  ['noventa y cinco', '95'], ['noventa y cuatro', '94'], ['noventa y tres', '93'], ['noventa y dos', '92'], ['noventa y uno', '91'], ['noventa', '90'],
  ['ochenta y nueve', '89'], ['ochenta y ocho', '88'], ['ochenta y siete', '87'], ['ochenta y seis', '86'],
  ['ochenta y cinco', '85'], ['ochenta y cuatro', '84'], ['ochenta y tres', '83'], ['ochenta y dos', '82'], ['ochenta y uno', '81'], ['ochenta', '80'],
  ['setenta y nueve', '79'], ['setenta y ocho', '78'], ['setenta y siete', '77'], ['setenta y seis', '76'],
  ['setenta y cinco', '75'], ['setenta y cuatro', '74'], ['setenta y tres', '73'], ['setenta y dos', '72'], ['setenta y uno', '71'], ['setenta', '70'],
  ['sesenta y nueve', '69'], ['sesenta y ocho', '68'], ['sesenta y siete', '67'], ['sesenta y seis', '66'],
  ['sesenta y cinco', '65'], ['sesenta y cuatro', '64'], ['sesenta y tres', '63'], ['sesenta y dos', '62'], ['sesenta y uno', '61'], ['sesenta', '60'],
  ['cincuenta y nueve', '59'], ['cincuenta y ocho', '58'], ['cincuenta y siete', '57'], ['cincuenta y seis', '56'],
  ['cincuenta y cinco', '55'], ['cincuenta y cuatro', '54'], ['cincuenta y tres', '53'], ['cincuenta y dos', '52'], ['cincuenta y uno', '51'], ['cincuenta', '50'],
  ['cuarenta y nueve', '49'], ['cuarenta y ocho', '48'], ['cuarenta y siete', '47'], ['cuarenta y seis', '46'],
  ['cuarenta y cinco', '45'], ['cuarenta y cuatro', '44'], ['cuarenta y tres', '43'], ['cuarenta y dos', '42'], ['cuarenta y uno', '41'], ['cuarenta', '40'],
  ['treinta y nueve', '39'], ['treinta y ocho', '38'], ['treinta y siete', '37'], ['treinta y seis', '36'],
  ['treinta y cinco', '35'], ['treinta y cuatro', '34'], ['treinta y tres', '33'], ['treinta y dos', '32'], ['treinta y uno', '31'], ['treinta', '30'],
  ['veintinueve', '29'], ['veintiocho', '28'], ['veintisiete', '27'], ['veintiseis', '26'],
  ['veinticinco', '25'], ['veinticuatro', '24'], ['veintitres', '23'], ['veintidos', '22'], ['veintiuno', '21'], ['veinte', '20'],
  ['diecinueve', '19'], ['dieciocho', '18'], ['diecisiete', '17'], ['dieciseis', '16'],
  ['quince', '15'], ['catorce', '14'], ['trece', '13'], ['doce', '12'], ['once', '11'], ['diez', '10'],
  ['nueve', '9'], ['ocho', '8'], ['siete', '7'], ['seis', '6'], ['cinco', '5'], ['cuatro', '4'], ['tres', '3'], ['dos', '2'], ['uno', '1'],
];

const SPOKEN_NUMBER_MAP = new Map(SPANISH_NUMBERS);
const SPOKEN_NUMBER_RE = new RegExp(
  `\\b(?:${SPANISH_NUMBERS.map(([w]) => w.replace(/\s+/g, '\\s+')).join('|')})\\b`,
  'g'
);

function replaceSpokenNumbers(text) {
  return text.replace(SPOKEN_NUMBER_RE, (match) => {
    const key = match.replace(/\s+/g, ' ');
    return SPOKEN_NUMBER_MAP.get(key) || match;
  });
}

// Expresiones precompiladas por libro + tokens disparadores O(1) para saltar libros ausentes en la frase
const COMPILED_BOOK_MATCHERS = BOOK_PATTERNS.map(([canonicalBook, aliases]) => {
  const triggerSet = new Set();
  const regexes = aliases.map((alias) => {
    const parts = alias.split(/\s+/).filter(Boolean);
    // El último token del alias es siempre el núcleo del libro (ej. 'samuel', 'juan', 'apocalipsis')
    triggerSet.add(parts[parts.length - 1]);
    return new RegExp(
      `\\b${alias.replace(/\s+/g, '\\s+')}\\s+(?:capitulo\\s+|cap\\.?\\s+)?(\\d{1,3})(?:\\s*(?::|en\\s+su\\s+vers[io]culo\\s+|en\\s+su\\s+verso\\s+|versiculos?\\s+|versos?\\s+|v\\.?\\s+|\\s+)(\\d{1,3}))?`,
      'g'
    );
  });
  return {
    canonicalBook,
    triggers: Array.from(triggerSet),
    regexes,
  };
});

// Detecta citas bíblicas explícitas en texto hablado/transcrito usando matchers precompilados y búsqueda O(1)
export function detectBibleReferences(transcript, bibliaData = []) {
  const norm = replaceSpokenNumbers(NORMALIZE(transcript));
  if (!norm || !/\d/.test(norm)) return [];

  const tokenSet = new Set(norm.split(/[\s:.-]+/).filter(Boolean));
  const hasBibliaArray = Array.isArray(bibliaData) && bibliaData.length > 0;
  const found = [];
  const seen = new Set();

  for (let b = 0; b < COMPILED_BOOK_MATCHERS.length; b += 1) {
    const { canonicalBook, triggers, regexes } = COMPILED_BOOK_MATCHERS[b];
    let triggered = false;
    for (let t = 0; t < triggers.length; t += 1) {
      if (tokenSet.has(triggers[t])) {
        triggered = true;
        break;
      }
    }
    if (!triggered) continue;

    for (let r = 0; r < regexes.length; r += 1) {
      const re = regexes[r];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(norm)) !== null) {
        const chapter = Number(m[1]);
        const verse = m[2] ? Number(m[2]) : 1;
        if (!chapter || chapter > 150) continue;

        if (!hasBibliaArray) {
          // Modo ligero de verificación sintáctica (p. ej. detectPrayerSpeech sin bibliaData)
          const key = `${canonicalBook}|${chapter}|${verse}`;
          if (seen.has(key)) continue;
          seen.add(key);
          found.push({
            book: canonicalBook,
            chapter,
            verse,
            text: '',
            ref: `${canonicalBook} ${chapter}:${verse}`,
            confidence: m[2] ? 'exacta' : 'capitulo',
          });
          continue;
        }

        const resolved = getIndexedBibleVerse(canonicalBook, chapter, verse, bibliaData, true);
        if (!resolved || !resolved.text) continue;

        const key = `${canonicalBook}|${chapter}|${resolved.verse}`;
        if (seen.has(key)) continue;
        seen.add(key);

        found.push({
          book: canonicalBook,
          chapter,
          verse: resolved.verse,
          text: resolved.text,
          ref: `${canonicalBook} ${chapter}:${resolved.verse}`,
          confidence: m[2] ? 'exacta' : 'capitulo',
        });
      }
    }
  }

  return found.slice(0, 6);
}

// Palabras vacías comunes en predicaciones en español para aislar el tema real
const STOP_WORDS = new Set([
  'para', 'como', 'pero', 'porque', 'cuando', 'donde', 'quien', 'cual', 'todo', 'toda',
  'todos', 'todas', 'esta', 'este', 'esto', 'estos', 'estas', 'ese', 'esa', 'eso', 'esos',
  'esas', 'aqui', 'alli', 'alla', 'ahora', 'antes', 'despues', 'entonces', 'tambien',
  'solo', 'solamente', 'siempre', 'nunca', 'mucho', 'mucha', 'muchos', 'poco', 'mas', 'menos',
  'muy', 'bien', 'mal', 'sobre', 'entre', 'hacia', 'hasta', 'desde', 'contra', 'durante',
  'mediante', 'segun', 'sin', 'con', 'por', 'que', 'del', 'las', 'los', 'una', 'uno', 'unos',
  'unas', 'sus', 'mis', 'tus', 'nuestro', 'nuestra', 'nuestros', 'vuestro', 'nosotros',
  'ustedes', 'ellos', 'ellas', 'ella', 'dice', 'dijo', 'decir', 'habla', 'hablando', 'estamos',
  'esta', 'estan', 'estaba', 'estaban', 'tiene', 'tienen', 'tenia', 'tener', 'puede', 'pueden',
  'hacer', 'hace', 'hizo', 'sido', 'siendo', 'vamos', 'quiero', 'queremos', 'sabemos', 'miren',
  'fijese', 'hermanos', 'hermano', 'hermana', 'amen', 'aleluya', 'gloria', 'senor', 'dios',
  'cristo', 'jesus', 'iglesia', 'biblia', 'palabra', 'capitulo', 'versiculo', 'verso', 'libro',
  'hoy', 'noche', 'manana', 'tarde', 'tiempo', 'cosa', 'cosas', 'forma', 'manera', 'parte',
  'cada', 'otro', 'otra', 'otros', 'otras', 'mismo', 'misma', 'tanto', 'tanta', 'asi', 'pues',
  'sino', 'aunque', 'mientras', 'donde', 'como', 'aqui', 'ahi', 'verdad', 'creo', 'vamos',
]);

export const SHORT_DOCTRINAL_WORDS = new Set(['fe', 'don', 'luz', 'pan', 'paz', 'rey', 'voz', 'ley', 'fin', 'ira', 'oro']);

// Extrae temas y palabras clave relevantes apoyándose opcionalmente en el vocabulario indexado del proyector
export function extractSermonTopics(transcript, maxKeywords = 5, vocabWeights = null) {
  const norm = NORMALIZE(transcript);
  if (!norm) return { keywords: [], query: '' };

  const freq = new Map();
  const words = norm.split(/\s+/);
  for (const w of words) {
    if (!w || /^\d+$/.test(w)) continue;
    const isShortDoctrinal = SHORT_DOCTRINAL_WORDS.has(w);
    if (w.length < 4 && !isShortDoctrinal) continue;
    if (STOP_WORDS.has(w)) continue;
    const vocabBoost = vocabWeights && vocabWeights.has(w) ? Math.min(1.5, (vocabWeights.get(w) || 0) * 0.25) : 0;
    freq.set(w, (freq.get(w) || 0) + (isShortDoctrinal ? 2 : 1) + vocabBoost);
  }

  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, maxKeywords)
    .map(([word]) => word);

  return {
    keywords: ranked,
    query: ranked.slice(0, 3).join(' '),
  };
}

// Catálogo de temas doctrinales y bíblicos para cruzar Biblia ↔ Folletos sin cita literal
export const THEMATIC_BIBLE_MESSAGE_CLUSTERS = [
  {
    id: 'fe-promesa',
    title: 'Fe y Promesa Inmutable',
    triggers: ['fe', 'creer', 'promesa', 'prometio', 'abraham', 'inmutable', 'certeza', 'confianza', 'dudar', 'esperanza'],
    bibleQuery: 'fe promesa abraham certeza',
    folletoQuery: 'fe promesa perfecta abraham',
    keyRefs: [
      { book: 'Hebreos', chapter: 11, verse: 1 },
      { book: 'Romanos', chapter: 4, verse: 21 },
      { book: 'Hebreos', chapter: 6, verse: 17 },
    ],
  },
  {
    id: 'gracia-redencion',
    title: 'Gracia, Sangre y Redención',
    triggers: ['gracia', 'redencion', 'redimido', 'sangre', 'cruz', 'calvario', 'perdon', 'justificacion', 'sacrificio', 'cordero', 'expiacion'],
    bibleQuery: 'gracia sangre redencion cruz',
    folletoQuery: 'gracia redencion sangre cordero',
    keyRefs: [
      { book: 'Efesios', chapter: 2, verse: 8 },
      { book: 'Efesios', chapter: 1, verse: 7 },
      { book: 'Romanos', chapter: 3, verse: 24 },
    ],
  },
  {
    id: 'espiritu-nuevo-nacimiento',
    title: 'Espíritu Santo y Nuevo Nacimiento',
    triggers: ['espiritu', 'pentecostes', 'bautismo', 'fuego', 'uncion', 'nacido', 'nacimiento', 'agua', 'regeneracion', 'consolador', 'paloma'],
    bibleQuery: 'espiritu santo nacer de nuevo',
    folletoQuery: 'bautismo espiritu santo nuevo nacimiento',
    keyRefs: [
      { book: 'Juan', chapter: 3, verse: 5 },
      { book: 'Hechos', chapter: 2, verse: 38 },
      { book: 'Romanos', chapter: 8, verse: 11 },
    ],
  },
  {
    id: 'segunda-venida-rapto',
    title: 'Segunda Venida, Trompeta y Rapto',
    triggers: ['venida', 'rapto', 'arrebatamiento', 'trompeta', 'nubes', 'voz', 'arcangel', 'parusia', 'regreso', 'esperando'],
    bibleQuery: 'trompeta arrebatados nubes venida',
    folletoQuery: 'rapto trompeta segunda venida',
    keyRefs: [
      { book: '1 Tesalonicenses', chapter: 4, verse: 16 },
      { book: '1 Corintios', chapter: 15, verse: 52 },
      { book: 'Lucas', chapter: 17, verse: 30 },
    ],
  },
  {
    id: 'sellos-revelacion',
    title: 'Los Sellos, Misterios y Revelación',
    triggers: ['sello', 'sellos', 'misterio', 'misterios', 'revelacion', 'revelado', 'septimo', 'trueno', 'truenos', 'angel', 'profeta', 'edad', 'edades'],
    bibleQuery: 'misterio septimo angel trompeta',
    folletoQuery: 'septimo sello misterio revelacion',
    keyRefs: [
      { book: 'Apocalipsis', chapter: 10, verse: 7 },
      { book: 'Amós', chapter: 3, verse: 7 },
      { book: 'Mateo', chapter: 16, verse: 17 },
    ],
  },
  {
    id: 'novia-iglesia',
    title: 'La Novia, Adopción y Unidad',
    triggers: ['novia', 'esposa', 'iglesia', 'cuerpo', 'adopcion', 'estatura', 'varon', 'perfecto', 'unidad', 'vestidura', 'lino'],
    bibleQuery: 'esposa cordero lino fino estatura',
    folletoQuery: 'novia adopcion estatura varon perfecto',
    keyRefs: [
      { book: 'Efesios', chapter: 4, verse: 13 },
      { book: 'Apocalipsis', chapter: 19, verse: 7 },
      { book: 'Romanos', chapter: 8, verse: 19 },
    ],
  },
  {
    id: 'sanidad-divina',
    title: 'Sanidad Divina y Llagas',
    triggers: ['sanidad', 'sano', 'enfermedad', 'llagas', 'herida', 'milagro', 'imposicion', 'manos', 'aceite', 'curado', 'dolencia'],
    bibleQuery: 'llagas fuimos nosotros curados',
    folletoQuery: 'sanidad divina fe llaga',
    keyRefs: [
      { book: 'Isaías', chapter: 53, verse: 5 },
      { book: '1 Pedro', chapter: 2, verse: 24 },
      { book: 'Marcos', chapter: 16, verse: 18 },
    ],
  },
  {
    id: 'oracion-intercesion',
    title: 'Oración, Vigilia y Clamor',
    triggers: ['orar', 'oracion', 'clamor', 'clama', 'clamar', 'ayuno', 'vigilia', 'intercesion', 'rodillas', 'suplica', 'humillacion'],
    bibleQuery: 'pedid dara orar sin cesar',
    folletoQuery: 'oracion clamor respuesta fe',
    keyRefs: [
      { book: 'Jeremías', chapter: 33, verse: 3 },
      { book: 'Mateo', chapter: 7, verse: 7 },
      { book: 'Santiago', chapter: 5, verse: 16 },
    ],
  },
  {
    id: 'amor-comunion',
    title: 'Amor Divino y Hermandad',
    triggers: ['amor', 'amarnos', 'caridad', 'perdonar', 'hermandad', 'misericordia', 'compasion', 'bondad', 'humildad'],
    bibleQuery: 'amor sufrido benigno caridad',
    folletoQuery: 'amor divino caridad piedra angular',
    keyRefs: [
      { book: '1 Corintios', chapter: 13, verse: 4 },
      { book: '1 Juan', chapter: 4, verse: 8 },
      { book: 'Juan', chapter: 13, verse: 34 },
    ],
  },
];

function resolveVerseFromBible(bibliaData, book, chapter, verse) {
  if (!Array.isArray(bibliaData) || bibliaData.length === 0) return null;
  const resolved = getIndexedBibleVerse(book, chapter, verse, bibliaData, false);
  if (!resolved || !resolved.text) return null;
  return {
    book: resolved.book,
    chapter: resolved.chapter,
    verse: resolved.verse,
    text: resolved.text,
    ref: resolved.ref,
    confidence: 'tema',
  };
}

export function getCoreDoctrinalVocabulary() {
  const terms = [];
  for (const [canonicalBook, aliases] of BOOK_PATTERNS) {
    for (const tok of NORMALIZE(canonicalBook).split(' ')) {
      if (tok.length >= 3 && !/^\d+$/.test(tok)) terms.push([tok, 6]);
    }
    for (const alias of aliases) {
      for (const tok of alias.split(' ')) {
        if (tok.length >= 4 && !/^\d+$/.test(tok)) terms.push([tok, 5]);
      }
    }
  }
  for (const cluster of THEMATIC_BIBLE_MESSAGE_CLUSTERS) {
    for (const trig of cluster.triggers) {
      if (trig.length >= 3) terms.push([trig, 5]);
    }
    for (const tok of `${cluster.bibleQuery} ${cluster.folletoQuery}`.split(/\s+/)) {
      if (tok.length >= 4) terms.push([tok, 4]);
    }
  }
  for (const w of SHORT_DOCTRINAL_WORDS) {
    terms.push([w, 4]);
  }
  return terms;
}

// Detecta temas implícitos cruzando Biblia y Folletos cuando el predicador desarrolla un asunto sin citarlo
export function detectThematicConnections(transcript, bibliaData = [], maxThemes = 3) {
  const clean = correctChurchSpeech(transcript);
  const norm = NORMALIZE(clean);
  if (!norm || norm.length < 8) return [];

  const tokens = norm.split(/\s+/).filter(Boolean);
  const tokenSet = new Set(tokens);
  const results = [];

  for (const cluster of THEMATIC_BIBLE_MESSAGE_CLUSTERS) {
    const matchedTerms = [];
    for (const trig of cluster.triggers) {
      if (tokenSet.has(trig) || (trig.length >= 5 && norm.includes(trig))) {
        matchedTerms.push(trig);
      }
    }
    if (matchedTerms.length === 0) continue;

    // Requiere 2+ coincidencias temáticas o 1 término doctrinal altamente específico (>= 6 letras o 'fe'/'rapto'/'sellos')
    const hasStrongSingle = matchedTerms.some((t) => t.length >= 6 || t === 'rapto' || t === 'sello' || t === 'sellos');
    if (matchedTerms.length < 2 && !hasStrongSingle) continue;

    const verses = cluster.keyRefs
      .map((r) => resolveVerseFromBible(bibliaData, r.book, r.chapter, r.verse))
      .filter(Boolean);

    results.push({
      id: cluster.id,
      title: cluster.title,
      matchedTerms: Array.from(new Set(matchedTerms)).slice(0, 4),
      score: matchedTerms.length * 2 + (hasStrongSingle ? 1 : 0),
      bibleQuery: cluster.bibleQuery,
      folletoQuery: cluster.folletoQuery,
      keyRefs: cluster.keyRefs.map((r) => `${r.book} ${r.chapter}:${r.verse}`),
      verses,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, maxThemes);
}

// Corrector fonético ligero para errores frecuentes de ASR en eco de iglesia
const CHURCH_PHONETIC_FIXES = [
  [/\bsenticiones\b/gi, 'bendiciones'],
  [/\bsaburiendo\b/gi, 'sabiduría'],
  [/\bbendision(es)?\b/gi, 'bendición$1'],
  [/\bapocalipsi\b/gi, 'Apocalipsis'],
  [/\bcorintio\b/gi, 'Corintios'],
  [/\befesio\b/gi, 'Efesios'],
  [/\bfilipense\b/gi, 'Filipenses'],
  [/\bcolosense\b/gi, 'Colosenses'],
  [/\btesalonicense\b/gi, 'Tesalonicenses'],
  [/\bhebreo\b/gi, 'Hebreos'],
  [/\bgalata\b/gi, 'Gálatas'],
  [/\bhabacu\b/gi, 'Habacuc'],
  [/\bbranjam\b|\bbranam\b/gi, 'Branham'],
  [/\btabernaculo\b/gi, 'Tabernáculo'],
  [/\bseptimo sello\b/gi, 'Séptimo Sello'],
  [/\bedades de la iglesia\b/gi, 'Edades de la Iglesia'],
];

export function correctChurchSpeech(text) {
  let out = String(text || '').trim();
  if (!out) return '';
  for (const [pattern, replacement] of CHURCH_PHONETIC_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

// Detecta si el fragmento reciente corresponde a una oración congregacional/pastoral
export function detectPrayerSpeech(text) {
  const norm = NORMALIZE(text);
  if (!norm || norm.length < 18) return false;
  // Si mencionó explícitamente libro + capítulo, NO es solo oración
  if (detectBibleReferences(text).length > 0) return false;

  const prayerMarkers = [
    /\b(senor|padre|dios)\s+(jesus|celestial|todopoderoso|bendito|amado)?\s*(te\s+)?(pedimos|damos\s+gracias|rogamos|suplicamos|agradecemos|bendice|guarda|sana|ayuda)\b/,
    /\ben\s+(el\s+)?nombre\s+de\s+(jesus|jesucristo|cristo)\b/,
    /\bte\s+(lo\s+)?pedimos\b/,
    /\bpor\s+cada\s+(uno\s+de\s+)?(mis|tus|los)\s+hermanos\b/,
    /\bcubre(nos)?\s+con\s+tu\s+sangre\b/,
  ];
  return prayerMarkers.some((rx) => rx.test(norm));
}

// Extrae los puntos más relevantes de la predicación a partir de las transcripciones guardadas
export function extractRelevantPoints(transcriptions = [], maxPoints = 6) {
  if (!Array.isArray(transcriptions) || transcriptions.length === 0) return [];

  const fullText = transcriptions.map((t) => String(t?.texto || t || '')).join(' ');
  const { keywords } = extractSermonTopics(fullText, 10);
  const kwSet = new Set(keywords);

  const scored = [];
  const seenNorm = new Set();

  for (const entry of transcriptions) {
    const raw = correctChurchSpeech(typeof entry === 'string' ? entry : entry?.texto || '');
    const hora = typeof entry === 'object' ? entry?.hora || '' : '';
    if (raw.length < 32) continue;

    // Separar por oraciones limpias
    const sentences = raw
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 28 && s.length <= 240);

    for (const s of (sentences.length ? sentences : [raw.slice(0, 220)])) {
      const norm = NORMALIZE(s);
      if (!norm || seenNorm.has(norm)) continue;
      if (detectPrayerSpeech(s)) continue;

      const words = norm.split(/\s+/).filter((w) => w.length >= 4);
      if (words.length < 5) continue;

      let kwHits = 0;
      for (const w of words) {
        if (kwSet.has(w)) kwHits += 1;
      }
      const hasBibleRef = detectBibleReferences(s).length > 0 ? 2 : 0;
      const hasDoctrinalCue = /\b(fe|gracia|espiritu|salvacion|promesa|palabra|revelacion|profeta|sello|trompeta|venida|rapto|novia|iglesia|cristo|senor)\b/i.test(norm) ? 1.5 : 0;
      const score = kwHits + hasBibleRef + hasDoctrinalCue + Math.min(2, words.length / 10);

      if (score >= 2.5) {
        seenNorm.add(norm);
        scored.push({ hora, texto: s, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxPoints).map(({ hora, texto }) => ({ hora, texto }));
}
