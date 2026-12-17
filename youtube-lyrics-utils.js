// Utilidades puras para normalizar enlaces de YouTube y limpiar letras desde subtítulos o descripción.

function extractYouTubeVideoId(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\.|^m\.|^music\./i, '').toLowerCase();
      if (host === 'youtu.be') {
        const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
        if (/^[A-Za-z0-9_-]{11}$/.test(seg)) return seg;
      }
      if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        const vParam = u.searchParams.get('v');
        if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
        const pathMatch = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/i);
        if (pathMatch) return pathMatch[1];
      }
    }
  } catch { /* fallback a regex */ }
  const m = s.match(
    /(?:(?:music\.|m\.|www\.)?youtube\.com\/(?:watch\?[^#\s]*v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/|youtube:\/\/)([A-Za-z0-9_-]{11})/i
  );
  return m ? m[1] : null;
}

const DESC_NOISE_LINE_RE =
  /^(?:https?:\/\/|www\.|#|@|suscr[ií]b|s[ií]guenos|sígueme|redes\s+sociales|facebook|instagram|tiktok|twitter|spotify|apple\s+music|deezer|whatsapp|contacto|booking|copyright|©|℗|todos\s+los\s+derechos|all\s+rights|producido\s+por|grabado\s+en|mezcla|masteriz|direcci[oó]n|c[aá]mara|edici[oó]n|cr[eé]ditos|escucha\s+en|descarga\s+en|donaciones|ofrendas|paypal|visita\s+nuestra|canal\s+oficial|video\s+oficial|audio\s+oficial|letra\s+oficial\s*[:\-]?$|\d{1,2}:\d{2}(?::\d{2})?\s*[-–]?)/i;

const DESC_SECTION_BREAK_RE =
  /^(?:redes\s+sociales|s[ií]guenos|cr[eé]ditos|contacto|links?|enlaces|plataformas|esc[uú]chanos|m[aá]s\s+videos|otros\s+videos)\s*:?\s*$/i;

const LYRICS_HEADER_RE = /^(?:letra|lyrics|canci[oó]n|alabanza)\s*:?\s*$/i;

/**
 * Extrae y limpia una letra potencial desde la descripción de YouTube:
 * quita enlaces, menciones, hashtags, bloques de redes/créditos y ruido externo.
 * Devuelve cadena vacía si la descripción no parece contener una letra real.
 */
function extractLyricsFromDescription(rawDescription) {
  const text = String(rawDescription || '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!text) return '';

  const rawLines = text.split('\n');
  let startIdx = 0;

  // Si la descripción tiene un marcador explícito "Letra:" / "Lyrics:", empieza ahí
  for (let i = 0; i < rawLines.length; i += 1) {
    if (LYRICS_HEADER_RE.test(rawLines[i].trim())) {
      startIdx = i + 1;
      break;
    }
  }

  const kept = [];
  let prevBlank = true;
  let meaningfulLines = 0;

  for (let i = startIdx; i < rawLines.length; i += 1) {
    let line = rawLines[i].trim();
    if (!line) {
      if (!prevBlank && kept.length > 0) kept.push('');
      prevBlank = true;
      continue;
    }

    // Si ya acumulamos letra y aparece un bloque de redes/créditos, detenemos ahí
    if (meaningfulLines >= 4 && DESC_SECTION_BREAK_RE.test(line)) {
      break;
    }

    // Descarta líneas puras de URLs, hashtags, timestamps o texto promocional
    if (DESC_NOISE_LINE_RE.test(line)) continue;
    if (/https?:\/\/\S+|www\.\S+/i.test(line)) {
      line = line.replace(/https?:\/\/\S+|www\.\S+/gi, '').trim();
    }
    if (/#[\p{L}\p{N}_]+/gu.test(line)) {
      line = line.replace(/#[\p{L}\p{N}_]+/gu, '').trim();
    }
    line = line
      .replace(/^[\u{1F300}-\u{1FAFF}\u2600-\u27BF•·►▸➤▶]+\s*/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!line || line.length < 3 || DESC_NOISE_LINE_RE.test(line)) continue;
    // Evita líneas de ficha técnica "Autor: ...", "Álbum: ...", "Año: ..."
    if (/^(?:autor|compositor|int[eé]rprete|artista|[aá]lbum|a[nñ]o|sello|discogr[aá]fica|bater[ií]a|guitarra|bajo|teclado|piano|voz)\s*:/i.test(line)) {
      continue;
    }
    // Evita líneas excesivamente largas típicas de biografías/reseñas
    if (line.length > 135) continue;

    kept.push(line);
    prevBlank = false;
    meaningfulLines += 1;
  }

  while (kept.length > 0 && !kept[kept.length - 1]) kept.pop();
  const result = kept.join('\n').trim();
  if (meaningfulLines < 4 || result.length < 60) {
    return '';
  }
  return result;
}

module.exports = {
  extractYouTubeVideoId,
  extractLyricsFromDescription,
};
