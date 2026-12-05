// Motor local (100% offline y de baja latencia) para analizar la transcripción
// del sermón en vivo: detecta referencias bíblicas habladas y extrae el tema/palabras clave
// para sugerir versículos y citas de los mensajes de forma discreta.

const NORMALIZE = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s:.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Aliases hablados en español e inglés -> nombre exacto del libro en bibliaData (RVR1960)
const BOOK_PATTERNS = [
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

// Conversor ligero de números hablados en español (1..150) a dígitos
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

function replaceSpokenNumbers(text) {
  let out = text;
  for (const [word, digit] of SPANISH_NUMBERS) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  }
  return out;
}

// Detecta citas bíblicas explícitas en texto hablado/transcrito
// Ej: "San Juan capítulo tres versículo dieciséis", "Apocalipsis 10:7", "Efesios 4 5"
export function detectBibleReferences(transcript, bibliaData = []) {
  const norm = replaceSpokenNumbers(NORMALIZE(transcript));
  if (!norm) return [];

  const found = [];
  const seen = new Set();

  for (const [canonicalBook, aliases] of BOOK_PATTERNS) {
    for (const alias of aliases) {
      // Busca: <libro> [capitulo|cap]? <num> [versiculo|verso|versos|en su verso|v|:|y|al]? <num>?
      const re = new RegExp(
        `\\b${alias.replace(/\s+/g, '\\s+')}\\s+(?:capitulo\\s+|cap\\.?\\s+)?(\\d{1,3})(?:\\s*(?::|en\\s+su\\s+vers[io]culo\\s+|en\\s+su\\s+verso\\s+|versiculos?\\s+|versos?\\s+|v\\.?\\s+|\\s+)(\\d{1,3}))?`,
        'g'
      );
      let m;
      while ((m = re.exec(norm)) !== null) {
        const chapter = Number(m[1]);
        const verse = m[2] ? Number(m[2]) : 1;
        if (!chapter || chapter > 150) continue;

        const bookObj = bibliaData.find((b) => b.book === canonicalBook);
        const chapObj = bookObj?.chapters?.find((c) => c.chapter === chapter);
        if (!chapObj || !chapObj.verses || chapObj.verses.length === 0) continue;

        const safeVerse = Math.min(Math.max(1, verse), chapObj.verses.length);
        const key = `${canonicalBook}|${chapter}|${safeVerse}`;
        if (seen.has(key)) continue;
        seen.add(key);

        found.push({
          book: canonicalBook,
          chapter,
          verse: safeVerse,
          text: chapObj.verses[safeVerse - 1],
          ref: `${canonicalBook} ${chapter}:${safeVerse}`,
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

// Extrae temas y palabras clave relevantes del último segmento del sermón
export function extractSermonTopics(transcript, maxKeywords = 5) {
  const norm = NORMALIZE(transcript);
  if (!norm) return { keywords: [], query: '' };

  const freq = new Map();
  const words = norm.split(/\s+/);
  for (const w of words) {
    if (w.length < 4) continue;
    if (/^\d+$/.test(w)) continue;
    if (STOP_WORDS.has(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }

  // Ordena priorizando términos repetidos o más específicos (más largos)
  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, maxKeywords)
    .map(([word]) => word);

  return {
    keywords: ranked,
    query: ranked.slice(0, 3).join(' '),
  };
}
