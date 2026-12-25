// Importador Inteligente en Cascada desde YouTube:
// 1) Subtítulos CC -> 2) Descripción limpia -> 3) LRCLib por título -> 4) Aviso para transcripción/WhatsApp.

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function cleanYouTubeTitle(raw) {
  return decodeHtmlEntities(raw)
    .replace(/\s*-\s*YouTube\s*$/i, '')
    .replace(/\((?:official|video|lyric|lyrics|letra|audio|live|en vivo|hd|4k)[^)]*\)/gi, '')
    .replace(/\[(?:official|video|lyric|lyrics|letra|audio|live|en vivo|hd|4k)[^\]]*\]/gi, '')
    .replace(/\|.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatLinesIntoStanzas(lines) {
  const cleaned = lines
    .map((l) => String(l || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1 && !/^♪+$/.test(l));
  const out = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    out.push(cleaned.slice(i, i + 4).join('\n'));
  }
  return out.join('\n\n');
}

function parseJsonStringField(html, key) {
  const marker = `"${key}":"`;
  const start = html.indexOf(marker);
  if (start === -1) return '';
  let i = start + marker.length;
  let out = '';
  let escaped = false;
  while (i < html.length) {
    const ch = html[i];
    if (escaped) {
      out += '\\' + ch;
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      break;
    } else {
      out += ch;
    }
    i += 1;
  }
  try {
    return JSON.parse(`"${out}"`);
  } catch {
    return out.replace(/\\n/g, '\n');
  }
}

function registerYouTubeLyricsHandlers({ ipcMain, extractYouTubeVideoId, extractLyricsFromDescription }) {
  ipcMain.handle('songs/fetch-youtube-lyrics', async (_event, rawInput) => {
    const input = String(rawInput || '').trim();
    if (!input) return { ok: false, error: 'Pega un enlace de YouTube o escribe el nombre de la alabanza.' };

    const videoId = extractYouTubeVideoId(input);
    let detectedTitle = input;
    let detectedAuthor = '';

    try {
      if (videoId) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 9000);
        let html = '';
        try {
          const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=es`, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
              'Accept-Language': 'es-ES,es;q=0.9',
            },
          });
          if (watchRes.ok) html = await watchRes.text();
        } finally {
          clearTimeout(timeoutId);
        }

        if (html) {
          const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
          if (titleMatch) detectedTitle = cleanYouTubeTitle(titleMatch[1]);

          const authorMatch = html.match(/"ownerChannelName":"([^"]+)"/);
          if (authorMatch) detectedAuthor = decodeHtmlEntities(authorMatch[1]);

          // PASO 1: Subtítulos / transcripción pública (captionTracks)
          const tracksMatch = html.match(/"captionTracks":(\[[\s\S]*?\])/);
          if (tracksMatch) {
            try {
              const tracks = JSON.parse(tracksMatch[1]);
              const track =
                tracks.find((t) => /^es/i.test(t.languageCode || '') && t.kind !== 'asr') ||
                tracks.find((t) => /^es/i.test(t.languageCode || '')) ||
                tracks[0];
              if (track && track.baseUrl) {
                const capResp = await fetch(track.baseUrl);
                if (capResp.ok) {
                  const xml = await capResp.text();
                  const segments = [];
                  const re = /<text[^>]*>([\s\S]*?)<\/text>/g;
                  let m;
                  while ((m = re.exec(xml)) !== null) {
                    const seg = decodeHtmlEntities(m[1]).replace(/\n/g, ' ').trim();
                    if (seg) segments.push(seg);
                  }
                  const lyricsFromCaptions = formatLinesIntoStanzas(segments);
                  if (lyricsFromCaptions.length > 40) {
                    return {
                      ok: true,
                      source: 'youtube-cc',
                      videoId,
                      title: detectedTitle,
                      author: detectedAuthor,
                      lyrics: lyricsFromCaptions,
                    };
                  }
                }
              }
            } catch { /* continúa a Paso 2 */ }
          }

          // PASO 2: Letra desde la descripción del video limpiando enlaces y ruido externo
          const rawDesc = parseJsonStringField(html, 'shortDescription');
          const descLyrics = extractLyricsFromDescription(rawDesc);
          if (descLyrics) {
            return {
              ok: true,
              source: 'youtube-description',
              videoId,
              title: detectedTitle,
              author: detectedAuthor,
              lyrics: descLyrics,
            };
          }
        }
      }

      // Respaldo opcional ligero por título si el usuario escribió un título sin URL o el video no tenía texto
      const searchQuery = cleanYouTubeTitle(detectedTitle);
      if (searchQuery && searchQuery.length >= 3) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 5000);
          try {
            const lrcResp = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(searchQuery)}`, {
              signal: ctrl.signal,
              headers: { 'User-Agent': 'Vision-ICLVD/1.0 (https://github.com/diazguifforfdy/vision-iclvd)' },
            });
            if (lrcResp.ok) {
              const list = await lrcResp.json();
              const best = Array.isArray(list) ? list.find((item) => item && (item.plainLyrics || item.syncedLyrics)) : null;
              if (best) {
                const rawLyrics = best.plainLyrics || String(best.syncedLyrics || '').replace(/\[\d+:\d+(?:\.\d+)?\]\s*/g, '');
                return {
                  ok: true,
                  source: 'lrclib',
                  videoId: videoId || null,
                  title: best.trackName || searchQuery,
                  author: best.artistName || detectedAuthor,
                  lyrics: rawLyrics.trim(),
                };
              }
            }
          } finally {
            clearTimeout(tid);
          }
        } catch { /* continúa a Paso 3 */ }
      }

      // PASO 3: Sin letra disponible — devuelve aviso claro para transcribir audio o pegar/limpiar WhatsApp sin borrar nada
      return {
        ok: false,
        noLyricsFound: true,
        videoId: videoId || null,
        title: searchQuery,
        author: detectedAuthor,
        error: 'No hay subtítulos ni letra en la descripción de este video. Puedes transcribir el audio sin bloquear la pantalla o pegar/limpiar desde WhatsApp.',
      };
    } catch {
      return {
        ok: false,
        noLyricsFound: true,
        videoId: videoId || null,
        title: cleanYouTubeTitle(detectedTitle),
        author: detectedAuthor,
        error: 'Sin conexión o YouTube no respondió a tiempo. Puedes transcribir un audio local o pegar la letra desde WhatsApp.',
      };
    }
  });
}

module.exports = {
  registerYouTubeLyricsHandlers,
  decodeHtmlEntities,
  cleanYouTubeTitle,
  formatLinesIntoStanzas,
  parseJsonStringField,
};
