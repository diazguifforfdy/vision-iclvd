// Formato portable offline para compartir alabanzas (con letra + acordes ChordPro)
// entre iglesias mediante WhatsApp, USB o futura biblioteca web /cancionero.

export const SONG_PACK_FORMAT = 'vision-iclvd-song-pack';
export const SONG_PACK_VERSION = 1;

export function slugifySongFilename(title = 'alabanza') {
  const clean = String(title || 'alabanza')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return clean || 'alabanza';
}

export function buildSongPack(songsInput, { source = 'Vision ICLVD' } = {}) {
  const list = Array.isArray(songsInput) ? songsInput : [songsInput];
  const songs = list
    .filter((s) => s && (String(s.titulo || s.title || '').trim() || String(s.letra || s.lyrics || '').trim()))
    .map((s) => ({
      titulo: String(s.titulo || s.title || 'Sin título').trim(),
      autor: String(s.autor || s.author || '').trim(),
      tono: String(s.tono || s.key || '').trim(),
      categoria: String(s.categoria || s.category || 'Adoración').trim(),
      letra: String(s.letra || s.lyrics || ''),
    }));

  return {
    format: SONG_PACK_FORMAT,
    version: SONG_PACK_VERSION,
    exportedAt: new Date().toISOString(),
    source,
    songs,
  };
}

export function parseSongPack(rawJsonOrObj) {
  let obj = rawJsonOrObj;
  if (typeof rawJsonOrObj === 'string') {
    try {
      obj = JSON.parse(rawJsonOrObj);
    } catch {
      return { ok: false, error: 'El archivo no tiene formato JSON válido.' };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ok: false, error: 'Contenido de paquete inválido.' };
  }

  // Soporta paquete Vision ({ format, songs: [...] }) o una canción directa ({ titulo, letra })
  const rawSongs = Array.isArray(obj.songs)
    ? obj.songs
    : obj.titulo || obj.title || obj.letra || obj.lyrics
    ? [obj]
    : null;

  if (!rawSongs || rawSongs.length === 0) {
    return { ok: false, error: 'El archivo no contiene alabanzas válidas.' };
  }

  const songs = rawSongs
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      titulo: String(s.titulo || s.title || '').trim(),
      autor: String(s.autor || s.author || '').trim(),
      tono: String(s.tono || s.key || '').trim(),
      categoria: String(s.categoria || s.category || 'Adoración').trim(),
      letra: String(s.letra || s.lyrics || ''),
    }))
    .filter((s) => s.titulo || s.letra.trim());

  if (songs.length === 0) {
    return { ok: false, error: 'No se encontraron letras o títulos válidos en el archivo.' };
  }

  return { ok: true, songs, format: obj.format || SONG_PACK_FORMAT, version: obj.version || 1 };
}

export function downloadSongPackJson(songOrSongs, filenameBase = null) {
  const pack = buildSongPack(songOrSongs);
  if (pack.songs.length === 0) return false;
  const base =
    filenameBase ||
    (pack.songs.length === 1 ? slugifySongFilename(pack.songs[0].titulo) : 'vision-cancionero');
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${base}.vision-song.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}
