// Servicio IPC para búsqueda y descarga en streaming de fondos HD y videos en bucle.
// Incluye filtro espiritual/reverente, bloqueo SSRF de IPs privadas y límite real de bytes.

const fs = require('fs');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

function normalizeOnlineQuery(raw) {
  const dict = {
    cielo: 'sky clouds',
    cielos: 'sky clouds',
    atardecer: 'sunset sky',
    amanecer: 'sunrise mountain',
    nubes: 'clouds sunlight',
    nube: 'clouds',
    montana: 'mountain sunrise',
    montanas: 'mountains landscape',
    bosque: 'forest sunlight',
    luz: 'sunbeams light',
    rayos: 'sunbeams clouds',
    oceano: 'calm ocean horizon',
    mar: 'calm ocean horizon',
    agua: 'calm water lake',
    lago: 'calm lake reflection',
    rio: 'peaceful river nature',
    noche: 'starry night sky',
    estrellas: 'starry night sky',
    estrellada: 'milky way stars',
    galaxia: 'nebula stars space',
    universo: 'nebula stars',
    cruz: 'cross sunset sky',
    fe: 'cross sunrise sky',
    iglesia: 'church sunlight',
    biblia: 'open bible light',
    fuego: 'golden light warm',
    llama: 'candle light warm',
    paloma: 'white dove sky',
    pan: 'bread wheat',
    vino: 'grapevine wheat',
    trigo: 'golden wheat field',
    santa: 'bread wine wheat',
    cena: 'bread wine wheat',
    adoracion: 'golden sky sunbeams clouds',
    alabanza: 'sunrise sky light rays',
    uncion: 'golden light rays clouds',
    espiritu: 'white dove clouds light',
    paz: 'calm lake mountains sunrise',
    oracion: 'quiet sunrise mountain sky',
    avivamiento: 'golden sunbeams clouds sky',
    gracia: 'sunrise ocean calm light',
    altar: 'church light candle warm',
    pacto: 'rainbow sky landscape',
    gloria: 'sunbeams clouds heaven',
    santo: 'heavenly clouds sunbeams',
    esperanza: 'sunrise horizon landscape',
    creacion: 'nature mountains sky sunrise',
    abstracto: 'abstract light bokeh',
    oscuro: 'dark starry night',
    dorado: 'golden sunlight',
    naturaleza: 'nature landscape',
    paisaje: 'landscape sunrise',
    flores: 'meadow flowers sunlight',
    campo: 'wheat field sunrise',
    camino: 'peaceful path nature',
    desierto: 'desert sunrise sky',
    viajes: 'map',
    israel: 'israel map',
    jerusalen: 'jerusalem',
    tabernaculo: 'tabernacle',
    pablo: 'paul missionary map',
  };
  const clean = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!clean) return 'sunset sky clouds';
  const words = clean.split(/\s+/).filter(Boolean);
  const translated = words.map((w) => dict[w] || w).join(' ');
  return translated || clean;
}

const SECULAR_NOISE_RE =
  /\b(bikini|lingerie|sexy|nude|alcohol|beer|vodka|whiskey|cocktail|bar|nightclub|party|disco|casino|gambling|poker|cigarette|smoking|vape|weapon|gun|rifle|war|blood|gore|horror|zombie|skeleton|halloween|witch|magic|occult|tariff|politics|protest|riot|traffic|highway|car crash|meme|cartoon|selfie|fashion|makeup|advertisement|banner|sale|discount)\b/i;

function isSpiritualSafeItem(item) {
  if (!item) return false;
  const text = `${item.title || ''} ${item.creator || ''}`;
  return !SECULAR_NOISE_RE.test(text);
}

const CURATED_SPIRITUAL_VIDEOS = [
  {
    id: 'curated-clouds-1',
    title: 'Nubes de Gloria en Movimiento (Cielo Dorado)',
    url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/3/3e/Clouds_timelapse_at_sunset.webm/Clouds_timelapse_at_sunset.webm.480p.vp9.webm',
    thumbnail: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Clouds_timelapse_at_sunset.webm/640px--Clouds_timelapse_at_sunset.webm.jpg',
    width: 1280,
    height: 720,
    duration: 24,
    creator: 'Galería Espiritual Curada',
    source: 'curated-video',
    kind: 'video',
    tags: 'clouds sky sunset worship gloria nubes',
  },
  {
    id: 'curated-stars-nasa',
    title: 'Cielo Estrellado y Galaxia (Creación)',
    url: 'https://images-assets.nasa.gov/video/GSFC_20180906_TESS_m13022_Sky/GSFC_20180906_TESS_m13022_Sky~small.mp4',
    thumbnail: 'https://images-assets.nasa.gov/video/GSFC_20180906_TESS_m13022_Sky/GSFC_20180906_TESS_m13022_Sky~thumb.jpg',
    width: 1280,
    height: 720,
    duration: 30,
    creator: 'NASA · Creación',
    source: 'curated-video',
    kind: 'video',
    tags: 'stars night sky galaxy creation estrellas noche',
  },
  {
    id: 'curated-aurora-nasa',
    title: 'Aurora Celestial desde el Espacio (Adoración)',
    url: 'https://images-assets.nasa.gov/video/ISS042-E-267289_Aurora/ISS042-E-267289_Aurora~small.mp4',
    thumbnail: 'https://images-assets.nasa.gov/video/ISS042-E-267289_Aurora/ISS042-E-267289_Aurora~thumb.jpg',
    width: 1280,
    height: 720,
    duration: 25,
    creator: 'NASA · Creación',
    source: 'curated-video',
    kind: 'video',
    tags: 'aurora light worship adoration night gloria luz',
  },
  {
    id: 'curated-earth-sunrise',
    title: 'Amanecer sobre la Tierra (Luz y Esperanza)',
    url: 'https://images-assets.nasa.gov/video/ISS030-E-180000_Sunrise/ISS030-E-180000_Sunrise~small.mp4',
    thumbnail: 'https://images-assets.nasa.gov/video/ISS030-E-180000_Sunrise/ISS030-E-180000_Sunrise~thumb.jpg',
    width: 1280,
    height: 720,
    duration: 20,
    creator: 'NASA · Creación',
    source: 'curated-video',
    kind: 'video',
    tags: 'sunrise light hope earth amanecer esperanza luz',
  },
];

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 9500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function searchWikimediaCommons(query) {
  const wikiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&gsrlimit=24` +
    `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=720&format=json`;
  const data = await fetchJsonWithTimeout(
    wikiUrl,
    { 'User-Agent': 'Vision-ICLVD/1.7 (https://github.com/diazguifforfdy/vision-iclvd)' }
  );
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .map((p) => {
      const info = p?.imageinfo?.[0];
      if (!info || !info.url) return null;
      const isPhoto = /\.(jpe?g|png|webp)$/i.test(info.url) || /^image\/(jpeg|png|webp)/i.test(info.mime || '');
      if (!isPhoto) return null;
      const w = Number(info.width) || 0;
      const h = Number(info.height) || 0;
      if (w > 0 && w < 700) return null;
      if (w > 0 && h > 0 && w < h) return null;
      return {
        id: `wiki-${p.pageid}`,
        title: String(p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ').slice(0, 80),
        url: info.url,
        thumbnail: info.thumburl || info.url,
        width: w,
        height: h,
        creator: 'Wikimedia Commons',
        source: 'wikimedia',
      };
    })
    .filter((it) => it && isSpiritualSafeItem(it));
}

async function searchOpenverse(query, strictWide = false) {
  const wideParam = strictWide ? '&aspect_ratio=wide' : '';
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&source=stocksnap,rawpixel&page_size=28${wideParam}&mature=false`;
  const data = await fetchJsonWithTimeout(
    url,
    { 'User-Agent': 'Vision-ICLVD/1.8 (https://github.com/diazguifforfdy/vision-iclvd)' }
  );
  if (!data || !Array.isArray(data.results)) return [];
  return data.results
    .filter((r) => {
      if (!r || !r.url || !/^https?:\/\//i.test(r.url)) return false;
      const w = Number(r.width) || 0;
      const h = Number(r.height) || 0;
      if (w > 0 && w < 750) return false;
      if (w > 0 && h > 0 && w < h * 1.05) return false;
      return true;
    })
    .slice(0, 24)
    .map((r) => ({
      id: `ov-${String(r.id || r.url)}`,
      title: String(r.title || 'Fondo HD').slice(0, 80),
      url: r.url,
      thumbnail: r.thumbnail || r.url,
      width: Number(r.width) || 0,
      height: Number(r.height) || 0,
      creator: String(r.creator || ''),
      source: String(r.source || 'openverse'),
    }))
    .filter(isSpiritualSafeItem);
}

async function searchNasaImages(query) {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=18`;
  const data = await fetchJsonWithTimeout(url, { 'User-Agent': 'Vision-ICLVD/1.7' });
  const rawItems = data?.collection?.items || [];
  return rawItems
    .map((item) => {
      const link = (item.links || []).find((l) => l.render === 'image' && /^https?:\/\//i.test(l.href || ''));
      const meta = item.data?.[0];
      if (!link) return null;
      return {
        id: `nasa-${meta?.nasa_id || link.href}`,
        title: String(meta?.title || 'Fondo Cósmico HD').slice(0, 80),
        url: link.href.replace('~thumb.jpg', '~medium.jpg'),
        thumbnail: link.href,
        width: 1920,
        height: 1080,
        creator: 'NASA Public Domain',
        source: 'nasa',
      };
    })
    .filter((it) => it && isSpiritualSafeItem(it));
}

async function searchNasaVideos(query) {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=video&page_size=12`;
  const data = await fetchJsonWithTimeout(url, { 'User-Agent': 'Vision-ICLVD/1.7' });
  const rawItems = data?.collection?.items || [];
  const out = [];
  for (const item of rawItems.slice(0, 8)) {
    const meta = item.data?.[0];
    const thumb = (item.links || []).find((l) => l.render === 'image')?.href || '';
    const title = String(meta?.title || 'Video Creación HD').slice(0, 80);
    if (!meta?.nasa_id || !thumb) continue;
    if (!/\b(earth|sky|star|nebula|galaxy|aurora|sun|cloud|cosmos|moon|sunrise|sunset)\b/i.test(`${title} ${meta?.description || ''}`)) {
      continue;
    }
    const mp4Url = `https://images-assets.nasa.gov/video/${meta.nasa_id}/${meta.nasa_id}~small.mp4`;
    out.push({
      id: `nasav-${meta.nasa_id}`,
      title,
      url: mp4Url,
      thumbnail: thumb,
      width: 1280,
      height: 720,
      creator: 'NASA · Creación',
      source: 'nasa-video',
      kind: 'video',
    });
  }
  return out;
}

async function searchPexelsPhotos(query, apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=24`;
  const data = await fetchJsonWithTimeout(url, {
    Authorization: key,
    'User-Agent': 'Vision-ICLVD/1.8',
  });
  const photos = Array.isArray(data?.photos) ? data.photos : [];
  return photos
    .filter((p) => p && (p.src?.large2x || p.src?.large || p.src?.original))
    .map((p) => ({
      id: `pxl-${p.id}`,
      title: String(p.alt || 'Pexels HD').slice(0, 80),
      url: p.src.large2x || p.src.large || p.src.original,
      thumbnail: p.src.medium || p.src.small || p.src.large,
      width: Number(p.width) || 1920,
      height: Number(p.height) || 1080,
      creator: p.photographer ? `Pexels · ${p.photographer}` : 'Pexels',
      source: 'pexels',
      kind: 'image',
    }))
    .filter(isSpiritualSafeItem);
}

async function searchPexelsVideos(query, apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return [];
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=18`;
  const data = await fetchJsonWithTimeout(url, {
    Authorization: key,
    'User-Agent': 'Vision-ICLVD/1.8',
  });
  const videos = Array.isArray(data?.videos) ? data.videos : [];
  return videos
    .map((v) => {
      const files = Array.isArray(v?.video_files) ? v.video_files : [];
      const best =
        files.find((f) => f.quality === 'hd' && (f.width || 0) >= 1280) ||
        files.find((f) => f.quality === 'hd') ||
        files[0];
      if (!best || !best.link) return null;
      return {
        id: `pxlv-${v.id}`,
        title: String(v.url || 'Video Pexels').split('/').filter(Boolean).pop()?.replace(/[-0-9]+/g, ' ').trim() || 'Video HD Pexels',
        url: best.link,
        thumbnail: v.image || '',
        width: Number(best.width) || 1280,
        height: Number(best.height) || 720,
        duration: Number(v.duration) || 0,
        creator: v.user?.name ? `Pexels Video · ${v.user.name}` : 'Pexels Video',
        source: 'pexels-video',
        kind: 'video',
      };
    })
    .filter((it) => it && isSpiritualSafeItem(it));
}

async function searchUnsplashPhotos(query, apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return [];
  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&orientation=landscape&per_page=24&content_filter=high`;
  const data = await fetchJsonWithTimeout(url, {
    Authorization: `Client-ID ${key}`,
    'Accept-Version': 'v1',
    'User-Agent': 'Vision-ICLVD/1.8',
  });
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter((r) => r && (r.urls?.regular || r.urls?.full))
    .map((r) => ({
      id: `uns-${r.id}`,
      title: String(r.alt_description || r.description || 'Unsplash HD').slice(0, 80),
      url: r.urls.regular || r.urls.full,
      thumbnail: r.urls.small || r.urls.thumb || r.urls.regular,
      width: Number(r.width) || 1920,
      height: Number(r.height) || 1080,
      creator: r.user?.name ? `Unsplash · ${r.user.name}` : 'Unsplash',
      source: 'unsplash',
      kind: 'image',
    }))
    .filter(isSpiritualSafeItem);
}

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^10\./.test(host) ||
    /^127\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

function registerOnlineMediaHandlers({ ipcMain, getImagesDir, getMetadataFile, writeFileAtomic, normalizeMediaCategory }) {
  ipcMain.handle('images/search-online', async (_event, rawPayload) => {
    const isObj = rawPayload && typeof rawPayload === 'object';
    const original = String(isObj ? rawPayload.query : rawPayload || '').trim();
    const mediaType = isObj && rawPayload.type === 'video' ? 'video' : 'image';
    const provider = isObj ? String(rawPayload.provider || 'all') : 'all';
    const pexelsKey = isObj ? String(rawPayload.pexelsKey || process.env.PEXELS_API_KEY || '').trim() : String(process.env.PEXELS_API_KEY || '').trim();
    const unsplashKey = isObj ? String(rawPayload.unsplashKey || process.env.UNSPLASH_ACCESS_KEY || '').trim() : String(process.env.UNSPLASH_ACCESS_KEY || '').trim();

    if (!original) return { items: [] };

    const commaParts = original.split(',').map((s) => s.trim()).filter(Boolean);
    const normalized = normalizeOnlineQuery(commaParts.join(' '));
    const words = normalized.split(/\s+/).filter((w) => w.length > 2);
    const shortQuery = words.slice(0, 3).join(' ') || normalized;
    const primaryWord = words[0] || 'sky';

    const seen = new Set();
    const collected = [];
    const appendUnique = (list) => {
      for (const it of list || []) {
        if (!it || !it.url || seen.has(it.url) || !isSpiritualSafeItem(it)) continue;
        seen.add(it.url);
        collected.push(it);
        if (collected.length >= 24) break;
      }
    };

    try {
      if (mediaType === 'video') {
        const [pxlVids, nasaVids] = await Promise.all([
          pexelsKey ? searchPexelsVideos(shortQuery, pexelsKey) : Promise.resolve([]),
          searchNasaVideos(shortQuery),
        ]);
        appendUnique(pxlVids);
        appendUnique(nasaVids);
        if (collected.length < 4 && primaryWord !== shortQuery && pexelsKey) {
          appendUnique(await searchPexelsVideos(primaryWord, pexelsKey));
        }
        const qLower = `${original} ${normalized}`.toLowerCase();
        const matchingCurated = CURATED_SPIRITUAL_VIDEOS.filter((v) =>
          qLower.split(/[\s,]+/).some((tok) => tok.length >= 3 && v.tags.includes(tok))
        );
        appendUnique(matchingCurated.length ? matchingCurated : CURATED_SPIRITUAL_VIDEOS);
        return {
          items: collected.slice(0, 24),
          pexelsActive: Boolean(pexelsKey),
          unsplashActive: Boolean(unsplashKey),
        };
      }

      const isBiblicalMapQuery = /\b(map|israel|jerusalem|tabernacle|temple|exodus|paul|galilee|sinai|scroll)\b/i.test(normalized);
      const usePexels = Boolean(pexelsKey) && (provider === 'all' || provider === 'pexels');
      const useUnsplash = Boolean(unsplashKey) && (provider === 'all' || provider === 'unsplash');
      const useFreeStock = provider === 'all' || provider === 'free' || (!usePexels && !useUnsplash);

      const [pxl1, uns1, ov1, wiki1] = await Promise.all([
        usePexels ? searchPexelsPhotos(shortQuery, pexelsKey) : Promise.resolve([]),
        useUnsplash ? searchUnsplashPhotos(shortQuery, unsplashKey) : Promise.resolve([]),
        useFreeStock ? searchOpenverse(shortQuery, !isBiblicalMapQuery) : Promise.resolve([]),
        isBiblicalMapQuery ? searchWikimediaCommons(shortQuery) : Promise.resolve([]),
      ]);
      appendUnique(pxl1);
      appendUnique(uns1);
      appendUnique(ov1);
      appendUnique(wiki1);

      if (collected.length < 6 && primaryWord !== shortQuery) {
        const [pxl2, uns2, ov2, wiki2] = await Promise.all([
          usePexels ? searchPexelsPhotos(primaryWord, pexelsKey) : Promise.resolve([]),
          useUnsplash ? searchUnsplashPhotos(primaryWord, unsplashKey) : Promise.resolve([]),
          useFreeStock ? searchOpenverse(primaryWord, false) : Promise.resolve([]),
          isBiblicalMapQuery ? searchWikimediaCommons(primaryWord) : Promise.resolve([]),
        ]);
        appendUnique(pxl2);
        appendUnique(uns2);
        appendUnique(ov2);
        appendUnique(wiki2);
      }

      if (collected.length < 6) {
        appendUnique(await searchNasaImages(shortQuery));
      }

      if (collected.length === 0) {
        appendUnique(await searchOpenverse('sunset sky clouds landscape', true));
      }

      if (collected.length === 0) {
        return { items: [], error: 'No se pudo conectar al catálogo de imágenes. Verifica tu conexión a Internet.' };
      }
      return {
        items: collected.slice(0, 24),
        pexelsActive: Boolean(pexelsKey),
        unsplashActive: Boolean(unsplashKey),
      };
    } catch {
      return { items: [], error: 'Sin conexión a internet o servicio de imágenes no disponible.' };
    }
  });

  ipcMain.handle('images/download-online', async (_event, payload) => {
    try {
      const imgUrl = String(payload?.url || '');
      if (!/^https?:\/\//i.test(imgUrl)) return { error: 'URL de archivo inválida.' };
      const parsedUrl = new URL(imgUrl);
      if (isPrivateOrLocalHost(parsedUrl.hostname)) {
        return { error: 'No se permite descargar desde direcciones de red interna o local.' };
      }
      const isRequestedVideo = payload?.kind === 'video' || /\.(mp4|webm)(\?|$)/i.test(imgUrl);
      const category = normalizeMediaCategory(payload?.category || (isRequestedVideo ? 'Videos en Bucle' : 'General'), isRequestedVideo);
      const titleSlug = String(payload?.title || 'fondo')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 36) || 'fondo';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), isRequestedVideo ? 45000 : 22000);
      const resp = await fetch(imgUrl, {
        headers: { 'User-Agent': 'Vision-ICLVD/1.6' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return { error: `HTTP ${resp.status} al descargar el recurso.` };

      const maxBytes = isRequestedVideo ? 150 * 1024 * 1024 : 25 * 1024 * 1024;
      const contentLength = Number(resp.headers.get('content-length') || 0);
      if (contentLength > maxBytes) {
        return { error: 'El archivo excede el tamaño máximo permitido.' };
      }

      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      const isVideo = isRequestedVideo || ct.includes('video/');
      let ext = '.jpg';
      if (isVideo) {
        ext = ct.includes('webm') || /\.webm(\?|$)/i.test(imgUrl) ? '.webm' : '.mp4';
      } else if (ct.includes('png')) {
        ext = '.png';
      } else if (ct.includes('webp')) {
        ext = '.webp';
      }

      const imagesDir = getImagesDir();
      const metadataFile = getMetadataFile();
      const filename = `${Date.now()}-${titleSlug}${ext}`;
      const dest = path.join(imagesDir, filename);
      let downloadedBytes = 0;
      const sizeLimiter = new Transform({
        transform(chunk, _enc, cb) {
          downloadedBytes += chunk.length;
          if (downloadedBytes > maxBytes) {
            cb(new Error('El archivo excede el tamaño máximo permitido.'));
            return;
          }
          cb(null, chunk);
        },
      });
      try {
        await pipeline(Readable.fromWeb(resp.body), sizeLimiter, fs.createWriteStream(dest));
      } catch (dlErr) {
        await fs.promises.unlink(dest).catch(() => {});
        return { error: dlErr?.message || 'Error guardando el archivo descargado.' };
      }
      if (downloadedBytes < 2048) {
        await fs.promises.unlink(dest).catch(() => {});
        return { error: 'El archivo descargado parece estar vacío o dañado.' };
      }

      const metadata = await fs.promises
        .readFile(metadataFile, 'utf8')
        .then((raw) => JSON.parse(raw) || [])
        .catch(() => []);
      const entry = {
        filename,
        path: dest,
        category,
        kind: isVideo ? 'video' : 'image',
        trashed: false,
        width: Number(payload?.width) || 0,
        height: Number(payload?.height) || 0,
        tags: ['online', payload?.source || 'web'],
      };
      metadata.unshift(entry);
      await writeFileAtomic(metadataFile, JSON.stringify(metadata, null, 2));
      return { ok: true, entry, metadata };
    } catch (err) {
      return { error: err?.message || String(err) };
    }
  });
}

module.exports = {
  registerOnlineMediaHandlers,
  normalizeOnlineQuery,
  isSpiritualSafeItem,
  isPrivateOrLocalHost,
};
