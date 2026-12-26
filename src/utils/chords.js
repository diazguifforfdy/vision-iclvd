// Utilidades de Acordes (ChordPro) y Transposición en Vivo para Stage Display / Atril de Músicos.
// Ejemplo de sintaxis soportada:
//   "[G]Dejé atrás lo que [C]fui"
//   "[Am7]Tu gracia me encon[D/F#]tró"
// En el proyector principal los acordes se eliminan automáticamente con stripChords().

const SHARP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const LATIN_SHARP = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const LATIN_FLAT = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

const NOTE_TO_INDEX = {
  c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, fb: 4, 'e#': 5,
  f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11, cb: 11, 'b#': 0,
  do: 0, 'do#': 1, reb: 1, re: 2, 're#': 3, mib: 3, mi: 4,
  fa: 5, 'fa#': 6, solb: 6, sol: 7, 'sol#': 8, lab: 8, la: 9, 'la#': 10, sib: 10, si: 11,
};

// Reconoce etiquetas ChordPro válidas [G], [Am7], [C#m/E], [Do#m], [Fmaj7], etc.
const CHORD_TOKEN_RE = /\[([A-Ga-g]|Do|Re|Mi|Fa|Sol|La|Si)(#|b)?([^\]]*)\]/g;

export function hasChords(text) {
  if (!text) return false;
  CHORD_TOKEN_RE.lastIndex = 0;
  return CHORD_TOKEN_RE.test(String(text));
}

// Elimina etiquetas de acordes [G] para proyectar letra limpia a la congregación
export function stripChords(text) {
  if (!text) return '';
  return String(text)
    .replace(CHORD_TOKEN_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^ +/gm, (m) => (m.length > 1 ? '' : m));
}

function parseRootAndRest(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(Do|Re|Mi|Fa|Sol|La|Si|[A-G])(#|b)?(.*)$/i);
  if (!m) return null;
  const noteKey = (m[1] + (m[2] || '')).toLowerCase();
  const index = NOTE_TO_INDEX[noteKey];
  if (index === undefined) return null;
  const preferFlat = m[2] === 'b';
  return { index, rest: m[3] || '', preferFlat };
}

function indexToNote(idx, preferFlat, notation = 'en') {
  const safe = ((idx % 12) + 12) % 12;
  if (notation === 'es') {
    return preferFlat ? LATIN_FLAT[safe] : LATIN_SHARP[safe];
  }
  return preferFlat ? FLAT_NOTES[safe] : SHARP_NOTES[safe];
}

// Transpone un acorde individual (soporta acordes con bajo ej. D/F#, Gmaj7/B)
export function transposeChord(chord, semitones = 0, notation = 'en') {
  const raw = String(chord || '').trim();
  if (!raw) return raw;
  const parts = raw.split('/');
  const main = parseRootAndRest(parts[0]);
  if (!main) return raw;

  const newRoot = indexToNote(main.index + semitones, main.preferFlat, notation);
  let result = `${newRoot}${main.rest}`;

  if (parts[1]) {
    const bass = parseRootAndRest(parts[1]);
    if (bass) {
      result += `/${indexToNote(bass.index + semitones, bass.preferFlat, notation)}${bass.rest}`;
    } else {
      result += `/${parts[1]}`;
    }
  }
  return result;
}

// Transpone un tono de canción (ej. "G", "Am", "Sol Mayor")
export function transposeKey(key, semitones = 0, notation = 'en') {
  if (!key) return '';
  return transposeChord(String(key).trim(), semitones, notation);
}

// Transpone todas las anotaciones [Acorde] en un texto completo
export function transposeText(text, semitones = 0, notation = 'en') {
  if (!text) return '';
  return String(text).replace(CHORD_TOKEN_RE, (_full, root, accidental, suffix) => {
    const chord = `${root}${accidental || ''}${suffix || ''}`;
    return `[${transposeChord(chord, semitones, notation)}]`;
  });
}

// Parsea una línea con acordes en segmentos { chord, lyric } para renderizado profesional encima de la sílaba
export function parseChordLine(line, semitones = 0, notation = 'en') {
  const s = String(line || '');
  const segments = [];
  let lastIdx = 0;
  let pendingChord = '';
  let match;

  CHORD_TOKEN_RE.lastIndex = 0;
  while ((match = CHORD_TOKEN_RE.exec(s)) !== null) {
    const textBefore = s.slice(lastIdx, match.index);
    if (textBefore || pendingChord) {
      segments.push({ chord: pendingChord, lyric: textBefore });
    }
    const rawChord = `${match[1]}${match[2] || ''}${match[3] || ''}`;
    pendingChord = transposeChord(rawChord, semitones, notation);
    lastIdx = CHORD_TOKEN_RE.lastIndex;
  }

  const tail = s.slice(lastIdx);
  if (tail || pendingChord || segments.length === 0) {
    segments.push({ chord: pendingChord, lyric: tail });
  }
  return segments;
}

// Etiqueta corta para chips de navegación rápida (V1, C, V2, B, P...)
export function shortSectionCode(tipo = '', index = 0) {
  const t = String(tipo || '').toUpperCase();
  if (t.includes('PRE-CORO') || t.includes('PRECORO')) return 'PC';
  if (t.includes('CORO') || t.includes('CHORUS')) return 'C';
  if (t.includes('PUENTE') || t.includes('BRIDGE')) return 'B';
  if (t.includes('INTRO')) return 'I';
  if (t.includes('FINAL') || t.includes('OUTRO')) return 'F';
  const num = t.match(/(\d+)/);
  if (t.includes('ESTROFA') || t.includes('VERSO') || t.includes('VERSE')) {
    return `V${num ? num[1] : index + 1}`;
  }
  return `V${index + 1}`;
}

// Reconoce un acorde individual sin corchetes (para convertir canciones pegadas de 2 líneas)
const SINGLE_CHORD_RE = /^(Do|Re|Mi|Fa|Sol|La|Si|[A-G])(#|b)?(m|maj|min|dim|aug|sus|add)?[0-9]*(?:\/(Do|Re|Mi|Fa|Sol|La|Si|[A-G])(#|b)?)?$/;

/**
 * Determina si una línea contiene únicamente acordes separados por espacios
 * (formato clásico de LaCuerda / CifraClub: "G       D/F#     Em7   C").
 */
export function isChordOnlyLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return false;
  // Si ya usa corchetes ChordPro, no la tratamos como línea suelta
  if (trimmed.includes('[') && trimmed.includes(']')) return false;
  // Ignorar encabezados de sección (CORO:, ESTROFA 1:, etc.)
  if (/^(coro|estrofa|verso|puente|pre-?coro|intro|final|outro)\b/i.test(trimmed)) return false;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;

  let chordCount = 0;
  for (const tok of tokens) {
    // Limpiar paréntesis o barras decorativas ej. "(G)" o "|D|"
    const clean = tok.replace(/^[|(]+|[|),.:]+$/g, '');
    if (!clean) continue;
    if (SINGLE_CHORD_RE.test(clean)) {
      chordCount += 1;
    } else {
      return false;
    }
  }
  // Una sola letra "A" o "E" suelta puede ser preposición/conjunción si no tiene espacios antes;
  // si hay 1 token y es solo "A" o "E", solo lo aceptamos si hay espacios de alineación o es acorde compuesto.
  if (tokens.length === 1 && /^[AE]$/.test(tokens[0]) && !/^\s+/.test(String(line))) {
    return false;
  }
  return chordCount > 0;
}

/**
 * Convierte texto con acordes en la línea superior (formato 2 líneas)
 * a formato ChordPro preciso:
 *   "G          C        D"
 *   "Santo, Santo, Santo Señor"
 *   -> "[G]Santo, San[C]to, Santo [D]Señor"
 */
export function convertTwoLineChordsToChordPro(text) {
  if (!text) return '';
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const out = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const nextLine = i + 1 < lines.length ? lines[i + 1] : null;

    if (isChordOnlyLine(line)) {
      // Extrae cada acorde junto a su columna (índice de carácter)
      const chords = [];
      const tokenRe = /\S+/g;
      let m;
      while ((m = tokenRe.exec(line)) !== null) {
        const clean = m[0].replace(/^[|(]+|[|),.:]+$/g, '');
        if (clean && SINGLE_CHORD_RE.test(clean)) {
          chords.push({ chord: clean, col: m.index });
        }
      }

      if (nextLine !== null && nextLine.trim() !== '' && !isChordOnlyLine(nextLine)) {
        // Fusionar acordes sobre la línea de letra siguiente respetando la columna exacta
        let merged = nextLine;
        // Insertar de derecha a izquierda para no desplazar índices anteriores
        for (let c = chords.length - 1; c >= 0; c -= 1) {
          const { chord, col } = chords[c];
          if (col >= merged.length) {
            merged = `${merged}${merged.endsWith(' ') ? '' : ' '}[${chord}]`;
          } else {
            merged = `${merged.slice(0, col)}[${chord}]${merged.slice(col)}`;
          }
        }
        out.push(merged);
        i += 1; // saltamos la línea de letra ya fusionada
      } else {
        // Línea solo instrumental (intro/interludio): envolver en corchetes
        out.push(chords.map((c) => `[${c.chord}]`).join(' '));
      }
    } else {
      out.push(line);
    }
  }

  return out.join('\n');
}

/**
 * Devuelve la paleta de acordes diatónicos recomendados para una tonalidad dada
 * (ej. "G" -> ["G", "Am", "Bm", "C", "D", "Em", "D/F#", "G7", "Cmaj7"]).
 */
export function getDiatonicChordsForKey(key = 'C', notation = 'en') {
  const parsed = parseRootAndRest(String(key || 'C').trim());
  const rootIdx = parsed ? parsed.index : 0;
  const isMinor = parsed ? /^m(?!aj)/i.test(parsed.rest) : false;
  const preferFlat = parsed ? parsed.preferFlat || [5, 10, 3, 8, 1].includes(rootIdx) : false;

  // Grados mayores (I, ii, iii, IV, V, vi, V/7, IVmaj7) o menores (i, III, iv, v, VI, VII, V7)
  const intervals = isMinor
    ? [
        { deg: 0, suf: 'm' },
        { deg: 3, suf: '' },
        { deg: 5, suf: 'm' },
        { deg: 7, suf: 'm' },
        { deg: 7, suf: '7' },
        { deg: 8, suf: '' },
        { deg: 10, suf: '' },
        { deg: 2, suf: 'dim' },
      ]
    : [
        { deg: 0, suf: '' },
        { deg: 2, suf: 'm' },
        { deg: 4, suf: 'm' },
        { deg: 5, suf: '' },
        { deg: 7, suf: '' },
        { deg: 9, suf: 'm' },
        { deg: 7, suf: '7' },
        { deg: 5, suf: 'maj7' },
      ];

  const chords = intervals.map(({ deg, suf }) => `${indexToNote(rootIdx + deg, preferFlat, notation)}${suf}`);
  // Añade un acorde de paso con bajo (V/7 ej. D/F# en G)
  if (!isMinor) {
    const five = indexToNote(rootIdx + 7, preferFlat, notation);
    const seven = indexToNote(rootIdx + 11, preferFlat, notation);
    chords.push(`${five}/${seven}`);
  }
  return Array.from(new Set(chords));
}

/**
 * Devuelve la tabla completa de la escala diatónica (7 grados) para una tonalidad,
 * con número romano, cifrado americano, cifrado latino (solfeo) y función/tipo.
 * Inspirado en la vista de escalas y grados para comunicación rápida entre músicos.
 */
export function getDiatonicScaleTable(key = 'C') {
  const parsed = parseRootAndRest(String(key || 'C').trim());
  const rootIdx = parsed ? parsed.index : 0;
  const isMinor = parsed ? /^m(?!aj)/i.test(parsed.rest) : false;
  const preferFlat = parsed ? parsed.preferFlat || [5, 10, 3, 8, 1].includes(rootIdx) : false;

  const degrees = isMinor
    ? [
        { roman: 'i', deg: 0, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'ii°', deg: 2, suf: 'dim', latinSuf: ' dis', type: 'Dis' },
        { roman: 'III', deg: 3, suf: '', latinSuf: '', type: 'Mayor' },
        { roman: 'iv', deg: 5, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'v', deg: 7, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'VI', deg: 8, suf: '', latinSuf: '', type: 'Mayor' },
        { roman: 'VII', deg: 10, suf: '', latinSuf: '', type: 'Mayor' },
      ]
    : [
        { roman: 'I', deg: 0, suf: '', latinSuf: '', type: 'Mayor' },
        { roman: 'II', deg: 2, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'III', deg: 4, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'IV', deg: 5, suf: '', latinSuf: '', type: 'Mayor' },
        { roman: 'V', deg: 7, suf: '', latinSuf: '', type: 'Mayor' },
        { roman: 'VI', deg: 9, suf: 'm', latinSuf: 'm', type: 'Menor' },
        { roman: 'VII', deg: 11, suf: 'dim', latinSuf: ' dis', type: 'Dis' },
      ];

  const tonicEn = indexToNote(rootIdx, preferFlat, 'en');
  const tonicEs = indexToNote(rootIdx, preferFlat, 'es');

  return {
    keyLabel: `${tonicEn}${isMinor ? 'm' : ''}`,
    keyName: `${tonicEn} ${isMinor ? 'Menor' : 'Mayor'}`,
    keyNameEs: `${tonicEs} ${isMinor ? 'Menor' : 'Mayor'}`,
    isMinor,
    degrees: degrees.map((d) => ({
      roman: d.roman,
      en: `${indexToNote(rootIdx + d.deg, preferFlat, 'en')}${d.suf}`,
      es: `${indexToNote(rootIdx + d.deg, preferFlat, 'es')}${d.latinSuf}`,
      type: d.type,
    })),
  };
}

