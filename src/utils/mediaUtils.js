// Utilidades compartidas para fondos multimedia (imágenes, videos en bucle, colores sólidos)
// y evaluación de calidad/resolución para proyección 16:9 sin vacíos negros.

const VIDEO_EXTS = ['.mp4', '.webm', '.mov', '.m4v', '.ogv'];

export function isVideoUrl(url = '') {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  return VIDEO_EXTS.some((ext) => clean.endsWith(ext));
}

export function isVideoFilename(filename = '') {
  return isVideoUrl(filename);
}

/**
 * Codifica de forma segura un nombre de archivo para usarlo dentro de CSS url('...'),
 * escapando paréntesis y comillas que encodeURIComponent deja sin escapar (ej. "foto (2).jpg").
 */
export function encodeMediaFilename(filename = '') {
  return encodeURIComponent(String(filename || '')).replace(
    /[!'()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

export function extractYouTubeId(input = '') {
  const s = String(input || '').trim();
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

export function buildYouTubeWatchUrl(videoIdOrUrl) {
  const id = extractYouTubeId(videoIdOrUrl);
  return id ? `https://www.youtube.com/watch?v=${id}` : '';
}

export function buildYouTubeEmbedUrl(videoIdOrUrl, { muted = true, preview = false } = {}) {
  const id = extractYouTubeId(videoIdOrUrl);
  if (!id) return '';
  const muteFlag = preview || muted ? 1 : 0;
  const params = new URLSearchParams({
    autoplay: '1',
    mute: String(muteFlag),
    controls: '0',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    loop: '1',
    playlist: id,
    enablejsapi: '1',
  });
  return `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
}

export function isYouTubeEmbedErrorPayload(rawData) {
  try {
    const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    if (!parsed || typeof parsed !== 'object') return false;
    if (parsed.event === 'onError') {
      const code = Number(parsed.info);
      return [2, 5, 100, 101, 150, 153].includes(code);
    }
    if (parsed.event === 'infoDelivery' && parsed.info && typeof parsed.info === 'object') {
      const code = Number(parsed.info.errorCode ?? parsed.info.playerError);
      if ([2, 5, 100, 101, 150, 153].includes(code)) return true;
    }
  } catch { /* ignore */ }
  return false;
}

export function buildYouTubeFondo(videoIdOrUrl, { muted = true, darkVeil = false } = {}) {
  const id = extractYouTubeId(videoIdOrUrl);
  if (!id) return '';
  const url = `youtube://${id}?mute=${muted ? 1 : 0}`;
  return darkVeil
    ? `linear-gradient(rgba(0,0,0,0.48), rgba(0,0,0,0.58)), url('${url}')`
    : `url('${url}')`;
}

/**
 * Extrae información estructurada del campo `fondo` del store.
 * Soporta:
 *   - Color sólido o gradiente CSS: "#05090b", "linear-gradient(...)"
 *   - Imagen/video como fondo de letra: "linear-gradient(rgba(0,0,0,0.55), ...), url('iclvd-img://local/foto%20(2).jpg')"
 *   - Imagen/video proyectado solo: "url('iclvd-img://local/foto.jpg')"
 *   - Video de YouTube: "url('youtube://VIDEO_ID?mute=0')" o con velo oscuro
 */
export function parseFondo(fondo) {
  const raw = String(fondo || '').trim();
  const urlMatch =
    raw.match(/url\(\s*'([^']+)'\s*\)/i) ||
    raw.match(/url\(\s*"([^"]+)"\s*\)/i) ||
    raw.match(/url\(\s*([^)\s]+)\s*\)/i);

  if (!urlMatch || !urlMatch[1]) {
    // También permitir youtube:// directo sin url(...)
    if (/^youtube:\/\//i.test(raw)) {
      const ytId = extractYouTubeId(raw);
      if (ytId) {
        const muted = !/[?&]mute=0\b/i.test(raw);
        return {
          kind: 'youtube',
          youtubeId: ytId,
          muted,
          cssBackground: '#000000',
          mediaUrl: raw,
          hasDarkVeil: false,
        };
      }
    }
    return {
      kind: 'solid',
      cssBackground: raw || '#05090b',
      mediaUrl: null,
      hasDarkVeil: false,
    };
  }

  const mediaUrl = urlMatch[1].trim();
  const hasDarkVeil = /linear-gradient\s*\(\s*rgba\(\s*0\s*,\s*0\s*,\s*0/i.test(raw);

  if (/^youtube:\/\//i.test(mediaUrl) || /(?:youtube\.com|youtu\.be)/i.test(mediaUrl)) {
    const ytId = extractYouTubeId(mediaUrl);
    if (ytId) {
      const muted = !/[?&]mute=0\b/i.test(mediaUrl);
      return {
        kind: 'youtube',
        youtubeId: ytId,
        muted,
        cssBackground: '#000000',
        mediaUrl,
        hasDarkVeil,
      };
    }
  }

  const kind = isVideoUrl(mediaUrl) ? 'video' : 'image';

  return {
    kind,
    cssBackground: '#000000',
    mediaUrl,
    hasDarkVeil,
  };
}

/**
 * Evalúa la resolución y proporción de una imagen para avisar al operador
 * y recomendar el modo de ajuste óptimo (Cubrir 16:9 vs Smart Blur Fill).
 */
export function evaluateImageQuality(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) {
    return {
      tier: 'unknown',
      aspectLabel: '',
      warning: '',
      recommendedMode: 'cover',
      needsSmartBlur: false,
    };
  }

  const ratio = w / h;
  const isVertical = ratio < 0.95;
  const isSquare = ratio >= 0.95 && ratio <= 1.25;
  const isWide = ratio >= 1.5;

  let aspectLabel = '4:3';
  if (isVertical) aspectLabel = 'Vertical';
  else if (isSquare) aspectLabel = 'Cuadrada';
  else if (isWide) aspectLabel = '16:9';

  const isLowRes = w < 1000 || h < 560;
  const isHd = w >= 1280 && h >= 720;

  const needsSmartBlur = isVertical || isSquare || isLowRes;
  let warning = '';
  if (isVertical) {
    warning = `Imagen vertical (${w}×${h}) — Smart Blur rellena los laterales automáticamente.`;
  } else if (isLowRes) {
    warning = `Resolución baja (${w}×${h}) — Se recomienda Smart Blur o Cubrir.`;
  } else if (isSquare) {
    warning = `Formato cuadrado (${w}×${h}) — Smart Blur evita bordes negros.`;
  }

  return {
    tier: isHd && !isVertical ? 'hd' : isLowRes ? 'low' : 'medium',
    aspectLabel,
    warning,
    recommendedMode: needsSmartBlur ? 'smart-blur' : 'cover',
    needsSmartBlur,
  };
}
