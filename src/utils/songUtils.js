// Utilidades de canciones, himnarios, normalización, deduplicación y catálogos base.

export const normalizarNombreHimnario = (name) =>
  String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Paleta de fondos sólidos (agrupada en la carpeta fija del sistema «Fondos Sólidos»)
export const FONDOS_SOLIDOS = [
  { nombre: 'Negro', color: '#000000' },
  { nombre: 'Azul Noche', color: '#0f172a' },
  { nombre: 'Pizarra', color: '#1e293b' },
  { nombre: 'Gris Carbón', color: '#1f2937' },
  { nombre: 'Violeta Profundo', color: '#4c1d95' },
  { nombre: 'Índigo', color: '#312e81' },
  { nombre: 'Azul Eléctrico', color: '#1e3a8a' },
  { nombre: 'Azul Cielo', color: '#0c4a6e' },
  { nombre: 'Verde Bosque', color: '#14532d' },
  { nombre: 'Verde Olivo', color: '#3f6212' },
  { nombre: 'Vino', color: '#7f1d1d' },
  { nombre: 'Marrón', color: '#451a03' },
  { nombre: 'Carbón Claro', color: '#334155' },
  { nombre: 'Blanco', color: '#f8fafc' },
];

export const FUENTES = [
  'Montserrat, sans-serif',
  'Inter, system-ui, sans-serif',
  'Segoe UI, system-ui, sans-serif',
  'Trebuchet MS, sans-serif',
  'Verdana, sans-serif',
  'Arial, sans-serif',
  'Impact, Haettenschweiler, sans-serif',
  'Georgia, serif',
  'Palatino Linotype, Book Antiqua, serif',
  'Garamond, Georgia, serif',
  'Times New Roman, serif',
  'Cambria, Georgia, serif',
  'Courier New, monospace',
];

export const TRANSICIONES_PROYECTOR = [
  { id: 'fade', label: 'Fundido suave', desc: 'Aparición elegante y serena' },
  { id: 'rise', label: 'Elevación editorial', desc: 'Sube suavemente con desvanecimiento' },
  { id: 'blur-in', label: 'Enfoque cinematográfico', desc: 'Se enfoca con claridad desde desenfoque sutil' },
  { id: 'slide', label: 'Deslizar discreto', desc: 'Movimiento corto hacia arriba' },
  { id: 'zoom', label: 'Zoom sutil', desc: 'Acercamiento ligero al proyectar' },
  { id: 'none', label: 'Instantánea', desc: 'Cambio inmediato sin animación' },
];

// Extrae el número inicial de un título de himno ("150.- por fe" -> 150)
export function extraerNumeroCancion(titulo) {
  const m = String(titulo || '').trim().match(/^(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

// Ordena canciones: las numeradas de menor a mayor, luego las no numeradas alfabéticamente
export function ordenarCanciones(list) {
  return [...(list || [])].sort((a, b) => {
    const na = extraerNumeroCancion(a.titulo);
    const nb = extraerNumeroCancion(b.titulo);
    if (na != null && nb != null) return na - nb;
    if (na != null) return -1;
    if (nb != null) return 1;
    return String(a.titulo || '').localeCompare(String(b.titulo || ''));
  });
}

// Normaliza para búsqueda: minúsculas, sin acentos, maneja caracteres tipográficos
// (comillas inglesas/latinas, tildes invertidas), espacios no rompibles y saltos de línea.
export function normalizarBusqueda(t) {
  return String(t || '')
    .replace(/\r\n?/g, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d\u00ab\u00bb\u00bf\u00a1]/g, ' ')
    .replace(/[\u00a0\u1680\u180e\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Extrae la letra completa de una canción (estrofas unidas o letra/le/texto)
export function extraerLetraCancion(s) {
  if (Array.isArray(s.estrofas)) {
    return s.estrofas
      .map((e) => {
        if (e == null) return '';
        if (typeof e === 'string') return e;
        return String(e.texto || e.letra || e.titulo || '');
      })
      .join('\n');
  }
  return String(s.letra || s.le || s.texto || '');
}

const SECTION_HEADER_RE =
  /^\[?(INTRO(?:DUCCI[OÓ]N)?|VERSO(?:\s+\d+)?|ESTROFA(?:\s+\d+)?|V\d+|CORO(?:\s+\d+)?|PRE-?CORO|PUENTE(?:\s+\d+)?|BRIDGE|FINAL|OUTRO|SOLO|INSTRUMENTAL)\]?:?\s*$/i;

function formatSectionLabel(rawLabel, fallbackIndex) {
  const up = String(rawLabel || '').trim().toUpperCase();
  if (!up) return `Estrofa ${fallbackIndex}`;
  if (up === 'ESTROFA') return `Estrofa ${fallbackIndex}`;
  if (up === 'VERSO') return `Estrofa ${fallbackIndex}`;
  if (/^V(\d+)$/.test(up)) return `Estrofa ${up.slice(1)}`;
  if (/^ESTROFA\s+(\d+)$/.test(up)) return `Estrofa ${up.replace(/\D+/g, '')}`;
  if (/^VERSO\s+(\d+)$/.test(up)) return `Estrofa ${up.replace(/\D+/g, '')}`;
  if (up.startsWith('PRE-CORO') || up.startsWith('PRECORO')) return 'Pre-Coro';
  if (up.startsWith('CORO')) return up.replace(/^CORO/, 'Coro');
  if (up.startsWith('PUENTE') || up === 'BRIDGE') return 'Puente';
  if (up.startsWith('INTRO')) return 'Intro';
  if (up === 'FINAL' || up === 'OUTRO') return 'Final';
  return up.charAt(0) + up.slice(1).toLowerCase();
}

function splitSectionHeaderFromBlock(blockText, fallbackIndex) {
  const lines = String(blockText || '').trim().split('\n');
  if (lines.length === 0) return { tipo: `Estrofa ${fallbackIndex}`, texto: '' };
  const first = lines[0].trim();
  const match = first.match(SECTION_HEADER_RE);
  if (match && lines.length > 1) {
    return {
      tipo: formatSectionLabel(match[1], fallbackIndex),
      texto: lines.slice(1).join('\n').trim(),
    };
  }
  return {
    tipo: `Estrofa ${fallbackIndex}`,
    texto: lines.join('\n').trim(),
  };
}

/**
 * Divide estrofas largas (>2 versos) en bloques legibles de 2 versos respetando los saltos naturales.
 * No modifica el texto original almacenado; solo actúa en la capa de presentación/proyección.
 */
export function splitStanzasToTwoLines(stanzas = [], maxLines = 2) {
  if (!Array.isArray(stanzas) || stanzas.length === 0) return [];
  const out = [];
  for (const st of stanzas) {
    const baseTipo = String(st?.tipo || 'Estrofa').trim();
    const rawText = String(st?.texto || '').trim();
    if (!rawText) continue;
    const lines = rawText
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length <= maxLines) {
      out.push({ tipo: baseTipo, texto: lines.join('\n') });
      continue;
    }
    const totalParts = Math.ceil(lines.length / maxLines);
    for (let i = 0, part = 1; i < lines.length; i += maxLines, part += 1) {
      const chunk = lines.slice(i, i + maxLines).join('\n');
      out.push({
        tipo: totalParts > 1 ? `${baseTipo} (${part}/${totalParts})` : baseTipo,
        texto: chunk,
      });
    }
  }
  return out;
}

/**
 * Convierte texto de letra (con o sin encabezados ESTROFA:, CORO:, PUENTE:)
 * en un arreglo limpio de [{ tipo, texto }] donde el encabezado nunca queda mezclado en la letra.
 */
export function parseLyricsToStanzas(rawLyrics = '') {
  const blocks = String(rawLyrics || '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  let verseCounter = 0;
  const out = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const first = lines[0]?.trim() || '';
    const match = first.match(SECTION_HEADER_RE);
    if (match) {
      if (lines.length <= 1) continue; // Ignora encabezado huérfano sin texto
      const rawTag = match[1].toUpperCase();
      const isGenericVerse = rawTag === 'ESTROFA' || rawTag === 'VERSO';
      if (isGenericVerse) verseCounter += 1;
      const tipo = formatSectionLabel(rawTag, isGenericVerse ? verseCounter : out.length + 1);
      const texto = lines.slice(1).join('\n').trim();
      if (texto) out.push({ tipo, texto });
    } else {
      verseCounter += 1;
      out.push({ tipo: `Estrofa ${verseCounter}`, texto: block });
    }
  }
  return splitStanzasToTwoLines(out, 2);
}

// Extrae las estrofas de una canción (array de textos limpios, sin encabezados ESTROFA:/CORO:)
export function extraerEstrofasDeCancion(s) {
  return extraerEstrofasDetalladas(s).map((st) => st.texto);
}

// Extrae estrofas con su etiqueta de sección ({ tipo, texto }) para Cabina, Proyector y Atril
export function extraerEstrofasDetalladas(s) {
  if (!s || typeof s !== 'object') return [];
  if (Array.isArray(s.estrofas) && s.estrofas.length > 0) {
    const out = [];
    let verseCounter = 0;
    s.estrofas.forEach((e, idx) => {
      if (e == null) return;
      const rawText = typeof e === 'string' ? e.trim() : String(e.texto || e.letra || e.titulo || '').trim();
      if (!rawText) return;
      const explicitTipo = typeof e === 'object' ? String(e.tipo || '').trim() : '';
      const split = splitSectionHeaderFromBlock(rawText, idx + 1);
      if (!split.texto) return;

      // Si el texto traía un encabezado incrustado (ej. "CORO:\n..."), priorízalo y límpialo
      const hasEmbeddedHeader = split.texto !== rawText;
      let finalTipo = hasEmbeddedHeader
        ? split.tipo
        : explicitTipo
        ? formatSectionLabel(explicitTipo, idx + 1)
        : split.tipo;

      if (/^Estrofa\s+\d+$/i.test(finalTipo)) {
        verseCounter += 1;
        if (hasEmbeddedHeader && explicitTipo.toUpperCase() === 'ESTROFA') {
          finalTipo = `Estrofa ${verseCounter}`;
        }
      }
      out.push({ tipo: finalTipo, texto: split.texto });
    });
    if (out.length > 0) return splitStanzasToTwoLines(out, 2);
  }
  const directLyrics = s.letra ?? s.le ?? s.Letra ?? s.texto ?? s.lyrics ?? s.letraOriginal;
  const letra = typeof directLyrics === 'string' ? directLyrics.trim() : '';
  return parseLyricsToStanzas(letra);
}

// Etiqueta y color del badge de tipo en la Lista de Culto / Plan de Servicio
export function tipoLabelLista(tipo) {
  if (tipo === 'alabanza') return 'Alabanza';
  if (tipo === 'biblia') return 'Biblia';
  if (tipo === 'mensaje') return 'Mensaje';
  if (tipo === 'evento') return 'Segmento';
  return 'Ítem';
}

export function tipoBadgeClassLista(tipo) {
  if (tipo === 'alabanza') return 'bg-blue-500/20 text-blue-300';
  if (tipo === 'biblia') return 'bg-emerald-500/20 text-emerald-300';
  if (tipo === 'mensaje') return 'bg-violet-500/20 text-violet-300';
  if (tipo === 'evento') return 'bg-amber-500/20 text-amber-300';
  return 'bg-zinc-700/40 text-zinc-300';
}

// Normalización profunda de título: elimina prefijo numérico y puntuación
export function normalizarTituloProfundo(t) {
  return String(t || '')
    .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*#?\s*\d+\s*[.\-–—:)]*\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// Normalización profunda de letra
export function normalizarLetraProfundo(t) {
  return String(t || '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d\u00ab\u00bb\u00bf\u00a1]/g, ' ')
    .replace(/[\u00a0\u1680\u180e\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Firma estable y única de una canción (título normalizado + letra normalizada).
export function songSignature(s) {
  const titulo = normalizarTituloProfundo(s.titulo || s.ti || '');
  const letra = normalizarLetraProfundo(extraerLetraCancion(s));
  return `${titulo}::${letra}`;
}

export const ESTILO_A_GENERO = {
  '0': 'Himno',
  '1': 'Adoración',
  '2': 'Alabanza',
  '3': 'Jóvenes',
};

export function generoDeCancion(song) {
  if (!song) return '';
  const cat = song.categoria ?? song.genero ?? song.categoriaMusical ?? '';
  const texto = String(cat).trim();
  if (texto && !/^\d+$/.test(texto)) return texto;
  const e = song.estilo;
  if (e != null && e !== '') {
    return ESTILO_A_GENERO[String(e).trim()] || '';
  }
  return '';
}

export function similitudLetra(aNorm, bNorm) {
  const wa = new Set(String(aNorm || '').split(' ').filter(Boolean));
  const wb = new Set(String(bNorm || '').split(' ').filter(Boolean));
  if (wa.size === 0 || wb.size === 0) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter++;
  return inter / (wa.size + wb.size - inter);
}

export function deduplicarCanciones(list) {
  const items = (list || []).map((s) => ({
    ...s,
    _tituloProf: normalizarTituloProfundo(s.titulo || s.ti || ''),
    _letraProf: normalizarLetraProfundo(extraerLetraCancion(s)),
  }));

  const porTitulo = new Map();
  for (const s of items) {
    const t = s._tituloProf || '__sin_titulo__';
    if (!porTitulo.has(t)) porTitulo.set(t, []);
    porTitulo.get(t).push(s);
  }

  const maestros = [];
  for (const [, grupo] of porTitulo) {
    const unicos = [];
    for (const s of grupo) {
      if (!unicos.some((m) => similitudLetra(m._letraProf, s._letraProf) >= 0.85)) {
        unicos.push(s);
      }
    }
    maestros.push(...unicos);
  }

  const porFirma = new Map();
  for (const s of maestros) {
    const f = s._letraProf.slice(0, 60);
    if (!porFirma.has(f)) porFirma.set(f, []);
    porFirma.get(f).push(s);
  }

  const eliminados = new Set();
  for (const [, grupo] of porFirma) {
    for (let i = 0; i < grupo.length; i++) {
      const a = grupo[i];
      if (eliminados.has(a)) continue;
      for (let j = i + 1; j < grupo.length; j++) {
        const b = grupo[j];
        if (eliminados.has(b)) continue;
        if (similitudLetra(a._letraProf, b._letraProf) >= 0.85) eliminados.add(b);
      }
    }
  }

  return maestros
    .filter((s) => !eliminados.has(s))
    .map(({ _tituloProf, _letraProf, ...resto }) => resto);
}
