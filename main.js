const { app, BrowserWindow, screen, ipcMain, dialog, protocol, utilityProcess, shell, session, desktopCapturer, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');
const AdmZip = require('adm-zip');
const { RemoteServer } = require('./remote-server');
const { syncBundledImagesNonDestructive, ensureUserSongsFile } = require('./persistent-data-sync');
const { extractYouTubeVideoId, extractLyricsFromDescription } = require('./youtube-lyrics-utils');

// Extensiones multimedia permitidas (imágenes y videos en bucle para fondos de proyección)
const ALLOWED_IMAGE_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp',
  '.mp4', '.webm', '.mov', '.m4v',
]);

// Escritura atómica asíncrona: escribe en archivo temporal y renombra,
// evitando corrupción de JSON ante apagones y sin bloquear el event loop en vivo.
async function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${Date.now()}-${Math.random().toString(36).slice(2, 7)}.tmp`;
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  try {
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    // Fallback en Windows si el destino está momentáneamente bloqueado
    await fs.promises.copyFile(tmpPath, filePath);
    await fs.promises.unlink(tmpPath).catch(() => {});
  }
}

// Conserva la carpeta de datos del usuario (canciones, imágenes, configuración)
// aunque la app se renombró de "Proyektor ICLVD" a "Vision ICLVD".
// Se fuerza la ruta original para no perder los datos ya guardados.
app.setPath('userData', path.join(app.getPath('appData'), 'proyector-web-iclvd'));

// Modo pasivo/compartido de captura de audio: impide que Chromium/WebRTC modifique
// el volumen o la ganancia del micrófono en el SO mientras operan Zoom o ManyCam.
app.commandLine.appendSwitch('disable-features', 'WebRtcAllowInputVolumeAdjustment');

// Manejo global de errores no capturados en el proceso principal:
// se registran en consola para evitar cierres silenciosos.
process.on('uncaughtException', (err) => {
  console.error('[main] uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandledRejection:', reason);
});

let mainWindow;
let projectorWindow;
let lastProjectorState = null;

// Registra un esquema seguro para servir las imágenes y videos locales al renderer.
// Debe ejecutarse antes de app.whenReady().
protocol.registerSchemesAsPrivileged([
  { scheme: 'iclvd-img', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

// Sirve archivos de assets/images/ vía iclvd-img://local/<archivo> (incluye Range para videos)
function registerImageProtocol() {
  protocol.handle('iclvd-img', async (request) => {
    try {
      const url = new URL(request.url);
      const filename = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      // Evita path traversal (../)
      const safe = path.basename(filename);
      const full = path.join(imagesDir, safe);
      if (!full.startsWith(imagesDir)) {
        return new Response('Forbidden', { status: 403 });
      }
      const ext = path.extname(full).toLowerCase();
      const mime = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
        '.bmp': 'image/bmp',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.mov': 'video/quicktime',
        '.m4v': 'video/mp4',
      }[ext] || 'application/octet-stream';

      const stat = await fs.promises.stat(full);
      const rangeHeader = request.headers.get('range');
      if (rangeHeader && mime.startsWith('video/')) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        const rawStart = match && match[1] ? parseInt(match[1], 10) : 0;
        const start = Math.max(0, Math.min(rawStart, Math.max(0, stat.size - 1)));
        const rawEnd = match && match[2] ? parseInt(match[2], 10) : stat.size - 1;
        const end = Math.max(start, Math.min(rawEnd, Math.max(0, stat.size - 1)));
        const chunkSize = Math.max(0, end - start + 1);
        const fh = await fs.promises.open(full, 'r');
        try {
          const buf = Buffer.alloc(chunkSize);
          await fh.read(buf, 0, chunkSize, start);
          return new Response(buf, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Content-Range': `bytes ${start}-${end}/${stat.size}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunkSize),
              'Cache-Control': 'public, max-age=3600',
            },
          });
        } finally {
          await fh.close();
        }
      }

      const data = await fs.promises.readFile(full);
      return new Response(data, {
        headers: {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(data.length),
          'Cache-Control': 'public, max-age=3600',
        },
      });
    } catch (err) {
      return new Response('Not found', { status: 404 });
    }
  });
}

function createWindows() {
  // 1. VENTANA DEL OPERADOR (La que tú controlas)
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: "Vision ICLVD - Panel del Operador",
    show: false,
    backgroundColor: "#0f172a",
    autoHideMenuBar: true, // oculta la barra de menú nativa (File/Edit/View) en producción
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Carga del build empaquetado (dist/index.html)
  const distIndex = path.join(__dirname, 'dist', 'index.html');

  // Try to load dev server, retry a few times, then fallback to built dist
  async function tryLoadURL(win, url, attempts = 5, delayMs = 800) {
    for (let i = 0; i < attempts; i++) {
      try {
        await win.loadURL(url);
        return true;
      } catch (err) {
        console.warn(`Load attempt ${i + 1} failed:`, err?.message || err);
        // small delay before retry
        await new Promise(res => setTimeout(res, delayMs));
      }
    }
    return false;
  }

  // Try dev server across a range of ports (useful if dev script picks next free port)
  async function tryLoadDevRange(win, startPort = 5173, endPort = 5199, attemptsPerPort = 3, delayMs = 600) {
    for (let p = startPort; p <= endPort; p++) {
      const url = `http://127.0.0.1:${p}`;
      try {
        const ok = await tryLoadURL(win, url, attemptsPerPort, delayMs);
        if (ok) return true;
      } catch (e) {
        // continue to next port
      }
    }
    return false;
  }

  // En producción carga directamente dist/index.html: sin probar el dev server,
  // lo que evitaba arranques lentos y la ventana en about:blank (Quirks Mode).
  if (app.isPackaged) {
    if (fs.existsSync(distIndex)) {
      mainWindow.loadFile(distIndex);
    } else {
      mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<h2>No se encontró dist/index.html.</h2><p>Reinstala la aplicación.</p>'));
    }
  } else {
    (async () => {
      // Prefer explicit port written by start-dev.js (if present)
      const devPortFile = path.join(__dirname, '.dev_port');
      let ok = false;
      if (fs.existsSync(devPortFile)) {
        try {
          const content = fs.readFileSync(devPortFile, 'utf8').trim();
          const p = Number(content);
          if (!Number.isNaN(p)) {
            ok = await tryLoadURL(mainWindow, `http://127.0.0.1:${p}`, 5, 700);
          }
        } catch (e) {
          // ignore and fall back to range probe
        }
      }
      if (!ok) {
        ok = await tryLoadDevRange(mainWindow, 5173, 5199, 4, 700);
      }
      if (!ok) {
        if (fs.existsSync(distIndex)) {
          mainWindow.loadFile(distIndex);
        } else {
          // If no dist, show a friendly error page
          mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<h2>Dev server no disponible y no se encontró build.</h2><p>Ejecuta <code>npm run dev</code> o construye la app.</p>'));
        }
      }
    })();
  }
  mainWindow.webContents?.on('dom-ready', async () => {
    if (app.isPackaged) return;
    try {
      const bodyText = await mainWindow.webContents.executeJavaScript('document.body.innerText.slice(0,400)');
      const childCount = await mainWindow.webContents.executeJavaScript('document.body.children.length');
      console.log('[renderer dom-ready] body length', (bodyText || '').length, 'children', childCount);
      console.log('[renderer dom-ready] body preview:', bodyText);

      // Additional DOM layout check: compute bounding rects for left aside and middle section and detect overlap
      try {
        const layoutInfo = await mainWindow.webContents.executeJavaScript(`(() => {
          const left = document.querySelector('aside');
          const middle = document.querySelector('section');
          function rect(el){ if(!el) return null; const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,left:r.left,top:r.top,right:r.right,bottom:r.bottom}; }
          const lr = rect(left);
          const mr = rect(middle);
          const overlaps = lr && mr ? !(lr.right <= mr.left || lr.left >= mr.right || lr.bottom <= mr.top || lr.top >= mr.bottom) : false;
          return { left: lr, middle: mr, overlaps };
        })()`);
        console.log('[renderer layout] overlap check:', layoutInfo && layoutInfo.overlaps ? 'OVERLAP_DETECTED' : 'no-overlap', layoutInfo);
      } catch (e) {
        console.error('Error computing layout info:', e);
      }
    } catch (e) {
      console.error('Error reading renderer DOM:', e);
    }
  });
  // Forward renderer console logs to main process for easier debugging
  mainWindow.webContents?.on('console-message', (event, level, message, line, sourceId) => {
    if (app.isPackaged) return;
    console.log(`[renderer console] [level ${level}] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents?.on('did-fail-load', (e, errorCode, errorDescription, validatedURL) => {
    console.error('[renderer] did-fail-load', errorCode, errorDescription, validatedURL);
  });
  mainWindow.webContents?.on('crashed', () => {
    console.error('[renderer] crashed');
  });
  
  // La ventana del proyector ya NO se abre automáticamente al iniciar.
  // Se abre/cierra con el botón "Proyector" (projector-open / projector:close).

  // Si cierras la ventana del operador, se cierra toda la aplicación
  mainWindow.on('closed', () => {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.close();
    }
    app.quit();
  });

  // Muestra la ventana solo cuando el contenido está listo (evita about:blank / destello blanco)
  mainWindow.once('ready-to-show', () => {
    try { mainWindow.show(); mainWindow.focus(); } catch (e) {}
  });
}

// --- Imagenes: carpeta y handlers IPC ---
// En producción (app empaquetada) los datos modificables se guardan en userData;
// resources/app.asar es de solo lectura en Windows tras instalar.
const userDataRoot = app.getPath('userData');
const assetsRoot = app.isPackaged ? path.join(userDataRoot, 'assets') : path.join(__dirname, 'assets');
const imagesDir = path.join(assetsRoot, 'images');
const metadataFile = path.join(imagesDir, 'images.json');
const songsDir = path.join(assetsRoot, 'songs');
const songsFile = path.join(songsDir, 'songs.json');
const foldersFile = path.join(assetsRoot, 'folders.json');
const bibleDir = path.join(assetsRoot, 'bible');
const englishBibleFile = path.join(bibleDir, 'english-bible.json');
const userMensajesDbPath = path.join(userDataRoot, 'data', 'mensajes.db');
const syncStateFile = path.join(userDataRoot, 'sync-state.json');

// Resuelve la ubicación de mensajes.db en orden de prioridad:
//   1) Copia válida en userData/data/mensajes.db (importada por el usuario)
//   2) Copia empaquetada en resources/data/mensajes.db (instalador Windows)
//   3) Copia local de desarrollo ./data/mensajes.db
function resolveMensajesDbPath() {
  const candidates = app.isPackaged
    ? [
        userMensajesDbPath,
        path.join(process.resourcesPath, 'data', 'mensajes.db'),
        path.join(__dirname, 'data', 'mensajes.db'),
      ]
    : [
        path.join(__dirname, 'data', 'mensajes.db'),
        userMensajesDbPath,
      ];

  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 100 * 1024) {
        return p;
      }
    } catch { /* probar siguiente */ }
  }
  return candidates[app.isPackaged ? 1 : 0];
}

function ensureAppDirs() {
  try {
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(songsDir, { recursive: true });

    // En producción (app empaquetada), los datos del usuario viven fuera de la carpeta de instalación
    // (userDataRoot). Al actualizar, fusiona novedades base sin sobrescribir ni borrar cambios locales.
    if (app.isPackaged) {
      try {
        syncBundledImagesNonDestructive({
          bundledImagesDirs: [
            path.join(process.resourcesPath, 'assets', 'images'),
            path.join(__dirname, 'assets', 'images'),
          ],
          userImagesDir: imagesDir,
          userMetadataFile: metadataFile,
          syncStateFile,
          allowedExts: ALLOWED_IMAGE_EXTS,
        });
      } catch (e) {
        console.warn('No se pudo sincronizar imágenes base:', e);
      }

      try {
        ensureUserSongsFile({
          bundledSongsFiles: [
            path.join(process.resourcesPath, 'assets', 'songs', 'songs.json'),
            path.join(__dirname, 'assets', 'songs', 'songs.json'),
          ],
          userSongsFile: songsFile,
        });
      } catch (e) {
        console.warn('No se pudo inicializar canciones base:', e);
      }

      // Solo limpia copias corruptas/vacías (< 100 KB) en userData; conserva bases válidas importadas.
      if (fs.existsSync(userMensajesDbPath)) {
        try {
          const sz = fs.statSync(userMensajesDbPath).size;
          if (sz < 100 * 1024) {
            fs.rmSync(userMensajesDbPath, { force: true });
            console.log('[limpieza] copia parcial/corrupta de mensajes.db eliminada:', userMensajesDbPath);
          }
        } catch (e) {
          console.warn('No se pudo verificar mensajes.db en userData:', e);
        }
      }
    } else {
      if (!fs.existsSync(metadataFile)) {
        fs.writeFileSync(metadataFile, JSON.stringify([]));
      }
      if (!fs.existsSync(songsFile)) {
        fs.writeFileSync(songsFile, JSON.stringify({ songs: [], songbooks: [], deleted: [], hidden: [] }, null, 2));
      }
    }
  } catch (err) {
    console.error('Error creando carpeta de datos:', err);
  }
}

ensureAppDirs();

// --- Proyector: retransmite el estado del operador a la ventana del proyector ---
ipcMain.on('update-projector', (_event, data) => {
  lastProjectorState = data;
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('sync-projector', data);
  }
});

function normalizeMediaCategory(cat, isVideo = false) {
  const c = String(cat || '').trim();
  if (!c || c === 'Papelería' || c === 'Todas' || c === 'Todas las imágenes' || c === '🎨 Fondos Sólidos') {
    return isVideo ? 'Videos en Bucle' : 'General';
  }
  return c;
}

async function copyMediaPathsIntoLibrary(filePaths = [], category = 'General') {
  const metadata = (() => {
    try { return JSON.parse(fs.readFileSync(metadataFile, 'utf8')) || []; } catch { return []; }
  })();
  const added = [];

  for (const fp of filePaths) {
    try {
      const ext = path.extname(String(fp || '')).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
      const base = path.basename(fp).replace(/[^\w.\-áéíóúñÁÉÍÓÚÑ ]+/g, '_');
      const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 5)}-${base}`;
      const dest = path.join(imagesDir, unique);
      fs.copyFileSync(fp, dest);
      const isVideo = ['.mp4', '.webm', '.mov', '.m4v'].includes(ext);
      const entry = {
        filename: unique,
        path: dest,
        category: normalizeMediaCategory(category, isVideo),
        kind: isVideo ? 'video' : 'image',
        trashed: false,
        tags: [],
      };
      metadata.unshift(entry);
      added.push(entry);
    } catch (err) {
      console.error('Error copiando archivo', fp, err);
    }
  }

  await writeFileAtomic(metadataFile, JSON.stringify(metadata, null, 2));
  return { metadata, added };
}

ipcMain.handle('images/open-dialog', async (_event, opts) => {
  const category = (opts && typeof opts === 'object' && opts.category) || 'General';
  const res = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Imágenes y Videos', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'mp4', 'webm', 'mov', 'm4v'] },
      { name: 'Solo Imágenes', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] },
      { name: 'Videos en Bucle', extensions: ['mp4', 'webm', 'mov', 'm4v'] },
    ],
  });

  if (res.canceled || !res.filePaths.length) return [];
  const { metadata } = await copyMediaPathsIntoLibrary(res.filePaths, category);
  return metadata;
});

ipcMain.handle('images/import-paths', async (_event, payload) => {
  try {
    const filePaths = Array.isArray(payload?.paths) ? payload.paths : [];
    const category = payload?.category || 'General';
    if (!filePaths.length) return { ok: false, metadata: [], added: [] };
    const { metadata, added } = await copyMediaPathsIntoLibrary(filePaths, category);
    return { ok: true, metadata, added };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

// Traductor espiritual español → inglés para búsquedas de fondos panorámicos HD y videos reverentes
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

// Colección curada de videos reverentes en bucle (100% dominio público / NASA / paisajes puros)
// Garantiza resultados espirituales y limpios incluso sin configurar API Key de Pixabay.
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
    // Filtra videos de conferencias/personas y deja solo cielo, estrellas, tierra, sol, nubes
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

// Búsqueda resiliente de fondos panorámicos HD y videos en bucle (Pexels, Unsplash y catálogo limpio)
ipcMain.handle('images/search-online', async (_event, rawPayload) => {
  const isObj = rawPayload && typeof rawPayload === 'object';
  const original = String(isObj ? rawPayload.query : rawPayload || '').trim();
  const mediaType = isObj && rawPayload.type === 'video' ? 'video' : 'image';
  const provider = isObj ? String(rawPayload.provider || 'all') : 'all';
  const pexelsKey = isObj ? String(rawPayload.pexelsKey || process.env.PEXELS_API_KEY || '').trim() : String(process.env.PEXELS_API_KEY || '').trim();
  const unsplashKey = isObj ? String(rawPayload.unsplashKey || process.env.UNSPLASH_ACCESS_KEY || '').trim() : String(process.env.UNSPLASH_ACCESS_KEY || '').trim();

  if (!original) return { items: [] };

  // Soporta términos separados por coma como "biblia, luz"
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

    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 2048) return { error: 'El archivo descargado parece estar vacío o dañado.' };

    const filename = `${Date.now()}-${titleSlug}${ext}`;
    const dest = path.join(imagesDir, filename);
    await fs.promises.writeFile(dest, buf);

    const metadata = (() => {
      try { return JSON.parse(fs.readFileSync(metadataFile, 'utf8')) || []; } catch { return []; }
    })();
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

// Exportar Resumen del Culto / Peticiones de Oración a PDF nativo A4 (usando BrowserWindow oculta + printToPDF)
ipcMain.handle('report/export-pdf', async (_event, payload) => {
  let printWin = null;
  try {
    const html = String(payload?.html || '');
    const defaultFilename = String(payload?.defaultFilename || `Resumen-Culto-${new Date().toISOString().slice(0, 10)}.pdf`);
    if (!html) return { error: 'Contenido HTML vacío.' };

    const saveRes = await dialog.showSaveDialog(mainWindow, {
      title: payload?.dialogTitle || 'Guardar Documento (PDF)',
      defaultPath: defaultFilename,
      filters: [{ name: 'Documento PDF (*.pdf)', extensions: ['pdf'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { canceled: true };

    printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdfBuffer = await printWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: payload?.zeroMargins
        ? { top: 0.25, bottom: 0.25, left: 0.25, right: 0.25 }
        : { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    await fs.promises.writeFile(saveRes.filePath, pdfBuffer);
    shell.openPath(saveRes.filePath).catch(() => {});
    return { ok: true, filePath: saveRes.filePath };
  } catch (err) {
    return { error: err?.message || String(err) };
  } finally {
    if (printWin && !printWin.isDestroyed()) {
      try { printWin.close(); } catch {}
    }
  }
});

ipcMain.handle('images/list', async () => {
  try {
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    let migrated = false;
    const normalized = metadata.map((m) => {
      if (m && m.category === 'Papelería') {
        migrated = true;
        return { ...m, category: 'General' };
      }
      return m;
    });
    if (migrated) {
      await writeFileAtomic(metadataFile, JSON.stringify(normalized, null, 2));
    }
    return normalized;
  } catch (err) {
    return [];
  }
});

ipcMain.handle('images/update-metadata', async (event, metadata) => {
  try {
    await writeFileAtomic(metadataFile, JSON.stringify(metadata, null, 2));
    return { ok: true };
  } catch (err) {
    console.error('Error guardando metadata', err);
    return { ok: false, error: String(err) };
  }
});

// Mover un archivo a la Papelera (recuperable)
ipcMain.handle('images/trash', async (_event, filename) => {
  try {
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    const next = metadata.map((m) =>
      m.filename === filename ? { ...m, trashed: true, trashedAt: Date.now() } : m
    );
    await writeFileAtomic(metadataFile, JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    console.error('Error moviendo archivo a papelera', err);
    return null;
  }
});

// Restaurar un archivo desde la Papelera
ipcMain.handle('images/restore', async (_event, filename) => {
  try {
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    const next = metadata.map((m) => {
      if (m.filename !== filename) return m;
      const copy = { ...m, trashed: false };
      delete copy.trashedAt;
      return copy;
    });
    await writeFileAtomic(metadataFile, JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    console.error('Error restaurando archivo de papelera', err);
    return null;
  }
});

// Vaciar toda la Papelera (borra del disco solo los marcados como trashed)
ipcMain.handle('images/empty-trash', async () => {
  try {
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    const toDelete = metadata.filter((m) => m.trashed);
    for (const item of toDelete) {
      const safe = path.basename(String(item.filename || ''));
      if (!safe) continue;
      const full = path.join(imagesDir, safe);
      if (full.startsWith(imagesDir) && fs.existsSync(full)) {
        try { await fs.promises.unlink(full); } catch {}
      }
    }
    const next = metadata.filter((m) => !m.trashed);
    await writeFileAtomic(metadataFile, JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    console.error('Error vaciando papelera', err);
    return null;
  }
});

// Mover un archivo a otra carpeta
ipcMain.handle('images/move-category', async (_event, payload) => {
  try {
    const filename = String(payload?.filename || '');
    const category = normalizeMediaCategory(payload?.category || 'General');
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    const next = metadata.map((m) => (m.filename === filename ? { ...m, category } : m));
    await writeFileAtomic(metadataFile, JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    console.error('Error moviendo archivo de carpeta', err);
    return null;
  }
});

ipcMain.handle('images/delete', async (event, filename) => {
  try {
    // Sanitiza el nombre: solo el base (bloquea path traversal)
    const safe = path.basename(String(filename || ''));
    if (safe) {
      const full = path.join(imagesDir, safe);
      if (full.startsWith(imagesDir) && fs.existsSync(full)) {
        try { await fs.promises.unlink(full); } catch (err) {
          console.warn('No se pudo borrar el archivo del disco', full, err);
        }
      }
    }
    const raw = await fs.promises.readFile(metadataFile, 'utf8');
    const metadata = JSON.parse(raw) || [];
    const next = metadata.filter((m) => m.filename !== filename);
    await writeFileAtomic(metadataFile, JSON.stringify(next, null, 2));
    return next;
  } catch (err) {
    console.error('Error eliminando imagen', err);
    return null;
  }
});

// Simple stub to support external AI image generation endpoints.
// Configure IMAGE_API_URL and IMAGE_API_KEY in environment or modify to your provider.
ipcMain.handle('images/generate', async (event, { prompt, category }) => {
  const apiUrl = process.env.IMAGE_API_URL || null;
  const apiKey = process.env.IMAGE_API_KEY || null;
  if (!apiUrl) return { error: 'no_api_configured' };

  try {
    // Use global fetch (Node 18+) to call the endpoint
    const resp = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify({ prompt })
    });

    if (!resp.ok) {
      const text = await resp.text();
      return { error: 'api_error', detail: text };
    }

    const result = await resp.json();
    // Expect result.image as data URL or base64
    let imageData = result.image || result.data || null;
    if (!imageData) return { error: 'no_image_returned' };

    // If data URL, strip prefix
    let base64;
    if (imageData.startsWith('data:')) {
      base64 = imageData.split(',')[1];
    } else {
      base64 = imageData; // assume pure base64
    }

    const buffer = Buffer.from(base64, 'base64');
    const filename = `${Date.now()}-ai.png`;
    const dest = path.join(imagesDir, filename);
    fs.writeFileSync(dest, buffer);

    const metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8')) || [];
    const entry = { filename, path: dest, category: category || 'AI', tags: [prompt] };
    metadata.unshift(entry);
    fs.writeFileSync(metadataFile, JSON.stringify(metadata, null, 2));
    return { ok: true, entry };
  } catch (err) {
    console.error('Error generando imagen', err);
    return { error: String(err) };
  }
});

// --- Canciones: handlers IPC ---
ipcMain.handle('songs/list', async () => {
  try {
    const data = fs.readFileSync(songsFile, 'utf8');
    const parsed = JSON.parse(data);

    if (Array.isArray(parsed)) {
      return { songs: parsed, songbooks: [], deleted: [], hidden: [] };
    }

    if (parsed && typeof parsed === 'object') {
      return {
        songs: Array.isArray(parsed.songs) ? parsed.songs : [],
        songbooks: Array.isArray(parsed.songbooks) ? parsed.songbooks : [],
        deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
        hidden: Array.isArray(parsed.hidden) ? parsed.hidden : []
      };
    }

    return { songs: [], songbooks: [], deleted: [], hidden: [] };
  } catch (err) {
    return { songs: [], songbooks: [], deleted: [], hidden: [] };
  }
});

ipcMain.handle('songs/save', async (event, payload) => {
  try {
    const normalized = { songs: [], songbooks: [], deleted: [], hidden: [] };
    if (Array.isArray(payload)) {
      normalized.songs = payload;
    } else if (payload && typeof payload === 'object') {
      normalized.songs = Array.isArray(payload.songs) ? payload.songs : [];
      normalized.songbooks = Array.isArray(payload.songbooks) ? payload.songbooks : [];
      normalized.deleted = Array.isArray(payload.deleted) ? payload.deleted : [];
      normalized.hidden = Array.isArray(payload.hidden) ? payload.hidden : [];
    }

    await writeFileAtomic(songsFile, JSON.stringify(normalized, null, 2));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// --- Mensajes: consultas SQLite en un proceso worker aislado (utilityProcess) ---
// Si SQLite/WASM falla, el worker muere de forma aislada pero la ventana principal sigue viva.
let mensajesWorker = null;
let mensajesWorkerReady = false;
let mensajesWorkerStartPromise = null;
let mensajesRequestId = 0;
const mensajesPending = new Map();

function unwrapMessage(m) {
  if (m && typeof m === 'object' && 'data' in m && !('type' in m)) return m.data;
  return m;
}

function stopMensajesWorker() {
  mensajesWorkerReady = false;
  mensajesWorkerStartPromise = null;
  if (mensajesWorker) {
    try { mensajesWorker.kill(); } catch {}
    mensajesWorker = null;
  }
}

function startMensajesWorker() {
  if (mensajesWorker && mensajesWorkerReady) return Promise.resolve();
  if (mensajesWorkerStartPromise) return mensajesWorkerStartPromise;

  const activeDbPath = resolveMensajesDbPath();
  if (!fs.existsSync(activeDbPath)) {
    return Promise.reject(new Error('No se encontró la base de datos de mensajes (mensajes.db). Puedes importarla desde el botón en pantalla.'));
  }

  mensajesWorkerStartPromise = new Promise((resolve, reject) => {
    let settled = false;
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      mensajesWorkerReady = true;
      resolve();
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      mensajesWorkerReady = false;
      mensajesWorkerStartPromise = null;
      reject(err);
    };

    let worker;
    try {
      worker = utilityProcess.fork(path.join(__dirname, 'mensajes-worker.js'), [], {
        serviceName: 'mensajes-worker',
        stdio: 'inherit',
        env: { ...process.env, ICLVD_DB_PATH: activeDbPath }
      });
    } catch (err) {
      return finishReject(err);
    }
    mensajesWorker = worker;

    const rejectAll = (err) => {
      mensajesWorkerReady = false;
      mensajesWorkerStartPromise = null;
      mensajesPending.forEach((p) => p.reject(err));
      mensajesPending.clear();
    };

    worker.on('exit', (code) => {
      console.error('[mensajes-worker] terminó con código', code);
      if (mensajesWorker === worker) mensajesWorker = null;
      const err = new Error('El proceso de mensajes terminó inesperadamente (código ' + code + '). Reintenta.');
      rejectAll(err);
      finishReject(err);
    });

    worker.on('message', (raw) => {
      const msg = unwrapMessage(raw);
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ready') {
        if (msg.error) {
          finishReject(new Error(msg.error));
        } else {
          finishResolve();
        }
      } else if (msg.type === 'result') {
        const pending = mensajesPending.get(msg.id);
        if (pending) {
          mensajesPending.delete(msg.id);
          if (msg.ok) pending.resolve(msg.data);
          else pending.reject(new Error(msg.error || 'Error en la consulta de mensajes.'));
        }
      }
    });

    // Timeout amplio (25s) porque cargar ~216 MB en SQLite WASM puede tomar varios segundos en equipos de cabina
    setTimeout(() => {
      if (!mensajesWorkerReady && !settled) {
        if (mensajesWorker === worker) {
          try { worker.kill(); } catch {}
          mensajesWorker = null;
        }
        const err = new Error('El proceso de mensajes tardó demasiado en iniciar. Haz clic en Reintentar.');
        rejectAll(err);
        finishReject(err);
      }
    }, 25000);
  });

  return mensajesWorkerStartPromise;
}

async function consultarMensajes(op, payload) {
  await startMensajesWorker();
  if (!mensajesWorker || !mensajesWorkerReady) {
    throw new Error('El proceso de mensajes no está disponible.');
  }
  const id = ++mensajesRequestId;
  return new Promise((resolve, reject) => {
    mensajesPending.set(id, { resolve, reject });
    mensajesWorker.postMessage({ type: 'request', id, op, payload });
    setTimeout(() => {
      if (mensajesPending.has(id)) {
        mensajesPending.delete(id);
        reject(new Error('Tiempo de espera agotado en la consulta de mensajes.'));
      }
    }, 20000);
  });
}

ipcMain.handle('mensajes:status', async () => {
  const p = resolveMensajesDbPath();
  let exists = false;
  let sizeMB = 0;
  try {
    if (fs.existsSync(p)) {
      const sz = fs.statSync(p).size;
      exists = sz > 100 * 1024;
      sizeMB = Number((sz / (1024 * 1024)).toFixed(1));
    }
  } catch {}
  return { exists, ready: mensajesWorkerReady, path: p, sizeMB };
});

ipcMain.handle('mensajes:reload', async () => {
  try {
    stopMensajesWorker();
    await startMensajesWorker();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mensajes:updated', { ts: Date.now() });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('mensajes:import-db', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleccionar base de datos de mensajes (mensajes.db)',
      properties: ['openFile'],
      filters: [{ name: 'Base SQLite de Mensajes (*.db)', extensions: ['db', 'sqlite', 'sqlite3'] }],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };

    const src = res.filePaths[0];
    // Valida cabecera SQLite3 antes de copiar
    const fd = await fs.promises.open(src, 'r');
    const header = Buffer.alloc(16);
    try {
      await fd.read(header, 0, 16, 0);
    } finally {
      await fd.close();
    }
    if (!header.toString('utf8').startsWith('SQLite format 3')) {
      return { error: 'El archivo seleccionado no es una base de datos SQLite válida.' };
    }

    stopMensajesWorker();
    await fs.promises.mkdir(path.dirname(userMensajesDbPath), { recursive: true });
    await fs.promises.copyFile(src, userMensajesDbPath);
    await startMensajesWorker();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mensajes:updated', { ts: Date.now() });
    }
    return { ok: true, path: userMensajesDbPath };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('mensajes:buscar', async (event, termino) => {
  try {
    const t = String(termino || '').trim();
    if (!t) return [];
    return await consultarMensajes('buscar', t);
  } catch (err) {
    console.error('mensajes:buscar error:', err);
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('mensajes:contenido', async (event, mensajeId) => {
  try {
    return await consultarMensajes('contenido', mensajeId);
  } catch (err) {
    console.error('mensajes:contenido error:', err);
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('mensajes:lista', async (event, anio) => {
  try {
    return await consultarMensajes('lista', anio);
  } catch (err) {
    console.error('mensajes:lista error:', err);
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('open-external', async (event, url) => {
  try {
    const target = String(url || '');
    if (!/^https?:\/\//i.test(target)) return { error: 'URL no permitida' };
    await shell.openExternal(target);
    return { ok: true };
  } catch (err) {
    console.error('open-external error:', err);
    return { error: err.message || String(err) };
  }
});

// --- Biblia RVR1960 en caché para consultas rápidas desde el Portal del Pastor (/pastor) ---
let cachedSpanishBible = null;
const CANONICAL_BOOKS = [
  'Génesis','Éxodo','Levítico','Números','Deuteronomio','Josué','Jueces','Rut',
  '1 Samuel','2 Samuel','1 Reyes','2 Reyes','1 Crónicas','2 Crónicas','Esdras','Nehemías','Ester',
  'Job','Salmos','Proverbios','Eclesiastés','Cantares','Isaías','Jeremías','Lamentaciones',
  'Ezequiel','Daniel','Oseas','Joel','Amós','Abdías','Jonás','Miqueas','Nahúm','Habacuc',
  'Sofonías','Hageo','Zacarías','Malaquías','Mateo','Marcos','Lucas','Juan','Hechos','Romanos',
  '1 Corintios','2 Corintios','Gálatas','Efesios','Filipenses','Colosenses','1 Tesalonicenses',
  '2 Tesalonicenses','1 Timoteo','2 Timoteo','Tito','Filemón','Hebreos','Santiago','1 Pedro',
  '2 Pedro','1 Juan','2 Juan','3 Juan','Judas','Apocalipsis',
];

function getSpanishBibleMap() {
  if (cachedSpanishBible) return cachedSpanishBible;
  try {
    const biblePath = path.join(__dirname, 'src', 'data', 'biblia', 'RVR1960 - Spanish.json');
    cachedSpanishBible = JSON.parse(fs.readFileSync(biblePath, 'utf8'));
  } catch (err) {
    console.warn('[pastor-bible] No se pudo cargar RVR1960:', err?.message || err);
    cachedSpanishBible = {};
  }
  return cachedSpanishBible;
}

function normStr(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

async function querySpanishBible(op, params = {}) {
  const map = getSpanishBibleMap();
  const keys = Object.keys(map);
  const ordered = [
    ...CANONICAL_BOOKS.filter((b) => map[b]),
    ...keys.filter((k) => !CANONICAL_BOOKS.includes(k)),
  ];

  if (op === 'books') {
    return ordered.map((book) => ({
      book,
      chapters: Object.keys(map[book] || {}).length,
    }));
  }
  if (op === 'chapter') {
    const bookObj = map[params.book] || map[ordered.find((b) => normStr(b) === normStr(params.book))];
    if (!bookObj) return [];
    const chObj = bookObj[String(params.chapter || 1)] || {};
    return Object.keys(chObj)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => String(chObj[k] || '').trim());
  }
  if (op === 'search') {
    const q = normStr(params.q);
    if (!q) return [];
    // Referencia directa tipo "Juan 3:16" o "Salmos 23:1"
    const refMatch = q.match(/^([1-3]?\s*[a-zñ]+)\s+(\d+)(?:[:.,\s]+(\d+))?$/i);
    if (refMatch) {
      const bookQuery = normStr(refMatch[1]);
      const ch = Number(refMatch[2]);
      const vs = refMatch[3] ? Number(refMatch[3]) : null;
      const foundBook = ordered.find((b) => normStr(b) === bookQuery || normStr(b).startsWith(bookQuery));
      if (foundBook && map[foundBook]?.[String(ch)]) {
        const chObj = map[foundBook][String(ch)];
        if (vs && chObj[String(vs)]) {
          return [{ book: foundBook, chapter: ch, verse: vs, text: String(chObj[String(vs)]).trim() }];
        }
        return Object.keys(chObj)
          .sort((a, b) => Number(a) - Number(b))
          .slice(0, 25)
          .map((k) => ({ book: foundBook, chapter: ch, verse: Number(k), text: String(chObj[k]).trim() }));
      }
    }

    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const results = [];
    for (const book of ordered) {
      const chapters = map[book] || {};
      for (const chKey of Object.keys(chapters)) {
        const verses = chapters[chKey] || {};
        for (const vKey of Object.keys(verses)) {
          const text = String(verses[vKey] || '').trim();
          const nt = normStr(text);
          if (tokens.every((tok) => nt.includes(tok))) {
            results.push({ book, chapter: Number(chKey), verse: Number(vKey), text });
            if (results.length >= 30) return results;
          }
        }
      }
    }
    return results;
  }
  return [];
}

// --- Servidor WiFi Local (Control Remoto Móvil/Tablet + Stage Display + Portal del Pastor + Intercom Chat) ---
const remoteServer = new RemoteServer({
  onCommand: (cmd) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('remote:command', cmd);
    }
  },
  onClientsChange: (clients) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('remote:clients', clients);
    }
  },
  onChatMessage: (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('remote:chat-message', msg);
    }
  },
  onPrayer: (prayer) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('remote:prayer', prayer);
    }
  },
  queryMensajes: (op, payload) => consultarMensajes(op, payload),
  queryBible: (op, params) => querySpanishBible(op, params),
});

ipcMain.handle('remote:start', async (_event, opts) => {
  try {
    return await remoteServer.start(opts || {});
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('remote:stop', async () => {
  try {
    return await remoteServer.stop();
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('remote:status', async () => {
  try {
    return await remoteServer.getStatus();
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('remote:set-pin', async (_event, pin) => {
  try {
    remoteServer.setPin(pin);
    return await remoteServer.getStatus();
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.on('remote:sync-state', (_event, payload) => {
  if (remoteServer.running && payload && typeof payload === 'object') {
    remoteServer.updateState(payload);
  }
});

ipcMain.on('remote:sync-songs', (_event, list) => {
  if (Array.isArray(list)) {
    remoteServer.updateSongsCatalog(list);
  }
});

ipcMain.handle('remote:chat-send', (_event, payload) => {
  const msg = remoteServer.addChatMessage(payload || {});
  return msg ? { ok: true, message: msg } : { ok: false, error: 'Mensaje vacío.' };
});

ipcMain.handle('remote:chat-history', () => {
  return { messages: remoteServer.chatMessages || [] };
});

ipcMain.handle('remote:chat-clear', () => {
  remoteServer.clearChatMessages();
  return { ok: true };
});

ipcMain.handle('remote:prayers-list', () => {
  return { prayers: remoteServer.prayers || [] };
});

ipcMain.handle('remote:prayer-add', (_event, payload) => {
  const item = remoteServer.addPrayer(payload || {});
  return item ? { ok: true, prayer: item } : { ok: false, error: 'Petición vacía.' };
});

ipcMain.handle('remote:prayer-update', (_event, payload) => {
  const ok = remoteServer.updatePrayer(payload?.id, payload?.patch || {});
  return { ok, prayers: remoteServer.prayers || [] };
});

ipcMain.handle('remote:prayers-clear', () => {
  remoteServer.clearPrayers();
  return { ok: true };
});

// --- Importador Inteligente en Cascada desde YouTube (1: Subtítulos CC -> 2: Descripción limpia -> 3: Aviso para transcripción/WhatsApp) ---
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
  } catch (err) {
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

// Notifica al renderer el estado real (abierta/cerrada) de la ventana del proyector.
function sendProjectorState() {
  const open = !!(projectorWindow && !projectorWindow.isDestroyed());
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('projector:state', { open });
  }
}

// Lista los monitores conectados para selector multipantalla
ipcMain.handle('displays:list', async () => {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d, idx) => ({
    id: d.id,
    label: d.label || (d.id === primary.id ? 'Pantalla Principal' : `Monitor Externo ${idx}`),
    isPrimary: d.id === primary.id,
    width: d.bounds.width,
    height: d.bounds.height,
    x: d.bounds.x,
    y: d.bounds.y,
  }));
});

// Abre o reubica la ventana del proyector en el monitor elegido (o externo HDMI, con modo PiP compacto en 1 pantalla)
async function abrirProyector(displayId = null, allowWindowed = false, windowMode = 'pip') {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  let target = null;
  if (displayId != null) {
    target = displays.find((d) => String(d.id) === String(displayId)) || null;
  }
  if (!target) {
    target = displays.find((d) => d.id !== primary.id) || displays.find((d) => d.bounds.x !== 0 || d.bounds.y !== 0) || null;
  }

  let windowedMode = false;
  if (!target) {
    if (!allowWindowed) {
      return { error: 'No se detectó un monitor externo (HDMI). Conéctalo o activa la vista en ventana.', noExternal: true };
    }
    target = primary;
    windowedMode = true;
  }

  const isTargetPrimary = target.id === primary.id;
  if (isTargetPrimary && !windowedMode && displays.length === 1) {
    windowedMode = true;
  }

  const usePip = windowedMode && windowMode === 'pip';
  const work = target.workArea || target.bounds;
  const winW = usePip ? Math.min(560, Math.round(work.width * 0.36)) : (windowedMode ? Math.min(1120, Math.round(work.width * 0.68)) : target.bounds.width);
  const winH = usePip ? Math.round((winW * 9) / 16) : (windowedMode ? Math.round((winW * 9) / 16) : target.bounds.height);

  if (!projectorWindow || projectorWindow.isDestroyed()) {
    projectorWindow = new BrowserWindow({
      width: winW,
      height: winH,
      title: 'Vision ICLVD - Proyector',
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      alwaysOnTop: usePip,
      icon: path.join(__dirname, "build", "icon.png"),
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') },
    });

    // Sincroniza el estado cuando la ventana del proyector se cierre (por cualquier vía)
    projectorWindow.on('closed', () => {
      projectorWindow = null;
      sendProjectorState();
    });

    // Permite alternar pantalla completa con F11 o salir con Escape en modo ventana
    projectorWindow.webContents?.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F11') {
        event.preventDefault();
        if (projectorWindow && !projectorWindow.isDestroyed()) {
          projectorWindow.setFullScreen(!projectorWindow.isFullScreen());
        }
      } else if (input.type === 'keyDown' && input.key === 'Escape') {
        if (projectorWindow && !projectorWindow.isDestroyed() && projectorWindow.isFullScreen()) {
          projectorWindow.setFullScreen(false);
        }
      }
    });

    // Reenvía el estado actual (EN VIVO) cuando el proyector termine de cargar
    projectorWindow.webContents?.on('did-finish-load', () => {
      if (lastProjectorState) {
        setTimeout(() => {
          if (projectorWindow && !projectorWindow.isDestroyed()) {
            projectorWindow.webContents.send('sync-projector', lastProjectorState);
          }
        }, 200);
      }
    });

    if (app.isPackaged) {
      const projDist = path.join(__dirname, 'dist', 'index.html');
      if (fs.existsSync(projDist)) projectorWindow.loadFile(projDist, { hash: '/projector' });
    } else {
      let ok = false;
      const devPortFile = path.join(__dirname, '.dev_port');
      if (fs.existsSync(devPortFile)) {
        try {
          const p = Number(fs.readFileSync(devPortFile, 'utf8').trim());
          if (!Number.isNaN(p)) {
            try { await projectorWindow.loadURL(`http://127.0.0.1:${p}/#/projector`); ok = true; } catch (e) {}
          }
        } catch (e) {}
      }
      for (let p = 5173; p <= 5199 && !ok; p++) {
        try { await projectorWindow.loadURL(`http://127.0.0.1:${p}/#/projector`); ok = true; } catch (e) {}
      }
      if (!ok) {
        const projDist = path.join(__dirname, 'dist', 'index.html');
        if (fs.existsSync(projDist)) projectorWindow.loadFile(projDist, { hash: '/projector' });
      }
    }
  }

  if (windowedMode) {
    projectorWindow.setFullScreen(false);
    projectorWindow.setAlwaysOnTop(usePip);
    if (usePip) {
      // Esquina inferior derecha para no tapar la consola del operador
      const x = Math.max(work.x, work.x + work.width - winW - 20);
      const y = Math.max(work.y, work.y + work.height - winH - 20);
      projectorWindow.setBounds({ x, y, width: winW, height: winH });
    } else {
      projectorWindow.setSize(winW, winH);
      projectorWindow.center();
    }
  } else {
    projectorWindow.setAlwaysOnTop(false);
    projectorWindow.setBounds({ x: target.bounds.x, y: target.bounds.y, width: target.bounds.width, height: target.bounds.height });
    projectorWindow.setFullScreen(true);
  }
  projectorWindow.focus();
  sendProjectorState();
  return { ok: true, windowed: windowedMode, pip: usePip, displayId: target.id };
}

ipcMain.handle('projector-open', async (_event, opts) => {
  try {
    const displayId = opts && typeof opts === 'object' ? opts.displayId : null;
    const allowWindowed = Boolean(opts && typeof opts === 'object' && opts.allowWindowed);
    const windowMode = (opts && typeof opts === 'object' && opts.windowMode) || 'pip';
    return await abrirProyector(displayId, allowWindowed, windowMode);
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('projector:close', async () => {
  try {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.close(); // dispara 'closed' -> sendProjectorState()
    } else {
      sendProjectorState();
    }
    return { ok: true };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('projector:status', async () => {
  return { open: !!(projectorWindow && !projectorWindow.isDestroyed()) };
});

ipcMain.handle('projector:toggle-fullscreen', async () => {
  try {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.setFullScreen(!projectorWindow.isFullScreen());
      return { fullscreen: projectorWindow.isFullScreen() };
    }
    return { error: 'El proyector no está abierto.' };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('projector:set-always-on-top', async (_event, flag) => {
  try {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.setAlwaysOnTop(Boolean(flag));
      return { ok: true, alwaysOnTop: projectorWindow.isAlwaysOnTop() };
    }
    return { error: 'El proyector no está abierto.' };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

// --- Auto-updater (electron-updater + respaldo https://vision-iclvd.vercel.app/version.json) ---
// Verifica automáticamente al iniciar, periódicamente cada 15 min y al reconectar WiFi.
// Descarga controlada por el operador (autoDownload=false) para no interrumpir el servicio en vivo.
const GITHUB_OWNER = 'diazguifforfdy';
const GITHUB_REPO = 'vision-iclvd';
const WEBSITE_BASE_URL = 'https://vision-iclvd.vercel.app';
const WEBSITE_VERSION_URL = `${WEBSITE_BASE_URL}/version.json`;
let updaterChecking = false;
let lastAvailableUpdate = null;
let lastDesktopNotifiedVersion = null;
let updaterPollTimer = null;

function sendUpdater(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function pickPlatformDownloadUrl(downloads, fallbackUrl) {
  const map = downloads && typeof downloads === 'object' ? downloads : {};
  if (process.platform === 'win32' && map.win) return String(map.win);
  if (process.platform === 'darwin' && map.mac) return String(map.mac);
  if (process.platform === 'linux' && map.linux) return String(map.linux);
  return String(fallbackUrl || map.page || `${WEBSITE_BASE_URL}/`);
}

async function fetchWebsiteVersionManifest() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `${WEBSITE_VERSION_URL}?t=${Date.now()}`;
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
        'User-Agent': 'Vision-ICLVD-Updater',
      },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const version = String(data?.version || data?.tag || '').replace(/^v/i, '').trim();
    if (!version) return null;
    return {
      version,
      releaseName: String(data.releaseName || `Vision ICLVD v${version}`),
      releaseDate: data.releaseDate || null,
      releaseNotesText: String(data.releaseNotes || '').trim(),
      downloadUrl: pickPlatformDownloadUrl(data.downloads, data.downloadUrl),
      pageUrl: String(data.downloads?.page || data.downloadUrl || `${WEBSITE_BASE_URL}/`),
      source: 'vercel',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGitHubReleaseNotes(version) {
  const tag = String(version || '').startsWith('v') ? version : `v${version}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`,
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Vision-ICLVD-Updater' },
        signal: controller.signal,
      }
    );
    if (!resp.ok) return '';
    const json = await resp.json();
    return String(json.body || '').trim();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function notifyUpdateAvailable(enriched) {
  if (!enriched || !enriched.version) return;
  lastAvailableUpdate = enriched;
  sendUpdater('updater:available', enriched);

  // Notificación nativa del sistema operativo (una sola vez por versión nueva detectada)
  if (lastDesktopNotifiedVersion !== enriched.version && Notification.isSupported()) {
    lastDesktopNotifiedVersion = enriched.version;
    try {
      const notif = new Notification({
        title: `Vision ICLVD v${enriched.version} disponible`,
        body: 'Hay nuevas mejoras listas para instalar. Haz clic para ver qué hay de nuevo y descargar.',
        icon: path.join(__dirname, 'build', 'icon.png'),
      });
      notif.on('click', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          sendUpdater('updater:available', enriched);
        }
      });
      notif.show();
    } catch (err) {
      console.warn('[updater] no se pudo mostrar notificación nativa:', err?.message || err);
    }
  }
}

if (app.isPackaged) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
}

autoUpdater.on('update-available', async (info) => {
  const version = info?.version || '';
  let releaseNotesText = '';

  // Prioriza las notas en Markdown directo de GitHub para mostrarlas limpias y completas
  if (version) {
    releaseNotesText = await fetchGitHubReleaseNotes(version);
  }
  if (!releaseNotesText && info?.releaseNotes) {
    if (Array.isArray(info.releaseNotes)) {
      releaseNotesText = info.releaseNotes.map((r) => (typeof r === 'string' ? r : r?.note || '')).filter(Boolean).join('\n\n');
    } else {
      releaseNotesText = String(info.releaseNotes);
    }
  }

  notifyUpdateAvailable({
    version,
    currentVersion: app.getVersion(),
    releaseName: info?.releaseName || `Vision ICLVD v${version}`,
    releaseDate: info?.releaseDate || null,
    releaseNotes: info?.releaseNotes || '',
    releaseNotesText,
    downloadUrl: `${WEBSITE_BASE_URL}/`,
    source: 'github',
  });
});

autoUpdater.on('download-progress', (p) => sendUpdater('updater:progress', p));
autoUpdater.on('update-downloaded', (info) => {
  sendUpdater('updater:downloaded', {
    version: info?.version || lastAvailableUpdate?.version || '',
    releaseNotesText: lastAvailableUpdate?.releaseNotesText || '',
  });
});

// Los errores del updater (sin internet, 404 temporal) se registran en consola
// pero NUNCA interrumpen la cabina con banners de error crudo.
autoUpdater.on('error', (err) => {
  console.error('[updater]', err && err.message ? err.message : err);
});

async function checkWebsiteUpdateFallback() {
  const currentVer = app.getVersion();
  const manifest = await fetchWebsiteVersionManifest();
  if (!manifest || compareSemver(manifest.version, currentVer) <= 0) {
    return null;
  }
  const enriched = {
    version: manifest.version,
    currentVersion: currentVer,
    releaseName: manifest.releaseName,
    releaseDate: manifest.releaseDate,
    releaseNotes: manifest.releaseNotesText,
    releaseNotesText: manifest.releaseNotesText,
    downloadUrl: manifest.downloadUrl,
    pageUrl: manifest.pageUrl,
    source: 'vercel',
  };
  notifyUpdateAvailable(enriched);
  return enriched;
}

async function checkUpdatesSilently() {
  if (!app.isPackaged || updaterChecking) return false;
  updaterChecking = true;
  try {
    let foundViaUpdater = false;
    try {
      const result = await autoUpdater.checkForUpdates();
      const remoteVer = result?.updateInfo?.version || null;
      if (remoteVer && compareSemver(remoteVer, app.getVersion()) > 0) {
        foundViaUpdater = true;
      }
    } catch { /* fallback a manifest web */ }

    if (!foundViaUpdater) {
      await checkWebsiteUpdateFallback();
    }
    return true;
  } catch {
    return false;
  } finally {
    updaterChecking = false;
  }
}

ipcMain.handle('updater:check', async () => {
  const currentVer = app.getVersion();
  if (!app.isPackaged) {
    const manifest = await fetchWebsiteVersionManifest();
    const available = Boolean(manifest && compareSemver(manifest.version, currentVer) > 0);
    return {
      ok: true,
      available,
      upToDate: !available,
      version: manifest?.version || currentVer,
      currentVersion: currentVer,
      downloadUrl: manifest?.downloadUrl || `${WEBSITE_BASE_URL}/`,
      devMode: true,
    };
  }
  try {
    let remoteVer = null;
    let available = false;
    try {
      const result = await autoUpdater.checkForUpdates();
      remoteVer = result?.updateInfo?.version || null;
      available = Boolean(remoteVer && compareSemver(remoteVer, currentVer) > 0);
    } catch { /* fallback a Vercel */ }

    if (!available) {
      const webUpdate = await checkWebsiteUpdateFallback();
      if (webUpdate) {
        return {
          ok: true,
          available: true,
          upToDate: false,
          version: webUpdate.version,
          currentVersion: currentVer,
          downloadUrl: webUpdate.downloadUrl,
          source: 'vercel',
        };
      }
    }

    return {
      ok: true,
      available,
      upToDate: !available,
      version: remoteVer || currentVer,
      currentVersion: currentVer,
      downloadUrl: lastAvailableUpdate?.downloadUrl || `${WEBSITE_BASE_URL}/`,
    };
  } catch {
    return { error: 'No se pudo consultar actualizaciones (revisa tu conexión a Internet)' };
  }
});

ipcMain.handle('updater:check-silent', async () => {
  await checkUpdatesSilently();
  return { ok: true, update: lastAvailableUpdate };
});

ipcMain.handle('updater:download', async () => {
  if (lastAvailableUpdate?.source === 'vercel' && lastAvailableUpdate?.downloadUrl) {
    try {
      await shell.openExternal(lastAvailableUpdate.downloadUrl);
      return { ok: true, openedExternal: true, url: lastAvailableUpdate.downloadUrl };
    } catch (err) {
      return { error: err.message || String(err) };
    }
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    const fallbackUrl = lastAvailableUpdate?.downloadUrl || `${WEBSITE_BASE_URL}/`;
    try {
      await shell.openExternal(fallbackUrl);
      return { ok: true, openedExternal: true, url: fallbackUrl };
    } catch {
      return { error: err.message || String(err) };
    }
  }
});

ipcMain.handle('updater:install', () => {
  try {
    autoUpdater.quitAndInstall();
    return { ok: true };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('app:version', () => app.getVersion());

// --- Portabilidad: exportar/importar la Lista de Culto (setlist) y abrir carpeta de datos ---
ipcMain.handle('setlist/save', async (event, data) => {
  try {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar Lista de Culto',
      defaultPath: 'lista-de-culto.iclvd',
      filters: [{ name: 'Lista de Culto Vision ICLVD (*.iclvd)', extensions: ['iclvd'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    await writeFileAtomic(res.filePath, JSON.stringify(Array.isArray(data) ? data : [], null, 2));
    return { canceled: false, filePath: res.filePath };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('setlist/load', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Cargar Lista de Culto',
      properties: ['openFile'],
      filters: [{ name: 'Lista de Culto Vision ICLVD (*.iclvd, *.json)', extensions: ['iclvd', 'json'] }]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const parsed = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    const items = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.listaCulto) ? parsed.listaCulto : []);
    return { canceled: false, data: items };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('open-data-folder', async () => {
  try {
    const result = await shell.openPath(userDataRoot);
    return { ok: !result, error: result || '' };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

// --- Carpetas de imágenes: persistencia en disco (folders.json) ---
ipcMain.handle('folders/list', async () => {
  try {
    if (fs.existsSync(foldersFile)) {
      const parsed = JSON.parse(fs.readFileSync(foldersFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    }
    return [];
  } catch (err) {
    return [];
  }
});

ipcMain.handle('folders/save', async (event, folders) => {
  try {
    await writeFileAtomic(foldersFile, JSON.stringify(Array.isArray(folders) ? folders : [], null, 2));
    return { ok: true };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

// --- Biblia en Inglés (offline en disco) ---
ipcMain.handle('bible/load-english', async () => {
  try {
    if (fs.existsSync(englishBibleFile)) {
      const raw = await fs.promises.readFile(englishBibleFile, 'utf8');
      return { ok: true, data: JSON.parse(raw) };
    }
    return { ok: false, notFound: true };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('bible/import-english', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar Biblia en Inglés (JSON - KJV, NIV, ESV, etc.)',
      properties: ['openFile'],
      filters: [{ name: 'Archivo JSON de Biblia (*.json)', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const raw = await fs.promises.readFile(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(raw);
    await writeFileAtomic(englishBibleFile, JSON.stringify(parsed));
    return { canceled: false, ok: true, data: parsed };
  } catch (err) {
    return { error: 'Archivo JSON de Biblia inválido: ' + (err.message || String(err)) };
  }
});

// --- Transcripción de Audio del Sermón (Whisper Local Offline o API compatible OpenAI/Groq) ---
ipcMain.handle('audio/transcribe', async (_event, payload) => {
  try {
    const { audioBytes, mimeType, endpoint, apiKey, model, language } = payload || {};
    if (!endpoint || !/^https?:\/\//i.test(String(endpoint))) {
      return { error: 'URL de servidor Whisper no válida.' };
    }
    if (!audioBytes || !audioBytes.length) {
      return { text: '' };
    }

    const buffer = Buffer.from(audioBytes);
    const ext = String(mimeType || '').includes('wav') ? 'wav' : 'webm';
    const blob = new Blob([buffer], { type: mimeType || 'audio/webm' });

    const form = new FormData();
    form.append('file', blob, `chunk.${ext}`);
    if (model) form.append('model', String(model));
    if (language && language !== 'auto') form.append('language', String(language));
    form.append('response_format', 'json');

    const headers = {};
    if (apiKey && String(apiKey).trim()) {
      headers.Authorization = `Bearer ${String(apiKey).trim()}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let resp;
    try {
      resp = await fetch(String(endpoint), {
        method: 'POST',
        headers,
        body: form,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return { error: `Error STT (${resp.status}): ${detail.slice(0, 180)}` };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await resp.json();
      return { ok: true, text: String(json.text || json.transcript || '').trim() };
    }
    const text = await resp.text();
    return { ok: true, text: String(text || '').trim() };
  } catch (err) {
    return { error: err?.name === 'AbortError' ? 'Tiempo de espera agotado en transcripción.' : (err.message || String(err)) };
  }
});

// --- Grabadora de Audio del Culto por Partes (guardar archivo listo para WhatsApp) ---
ipcMain.handle('audio/save-recording', async (_event, payload) => {
  try {
    const bytes = payload?.audioBytes;
    const defaultFilename = String(payload?.defaultFilename || `Culto-${new Date().toISOString().slice(0, 10)}.webm`);
    if (!bytes || !bytes.length) return { error: 'La grabación está vacía.' };

    const ext = path.extname(defaultFilename).replace(/^\./, '') || 'webm';
    const saveRes = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar Grabación de Audio del Culto',
      defaultPath: defaultFilename,
      filters: [
        { name: `Audio (*.${ext})`, extensions: [ext] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });
    if (saveRes.canceled || !saveRes.filePath) return { canceled: true };

    const buf = Buffer.from(bytes);
    await fs.promises.writeFile(saveRes.filePath, buf);
    shell.showItemInFolder(saveRes.filePath);
    return { ok: true, filePath: saveRes.filePath, sizeBytes: buf.length };
  } catch (err) {
    return { error: err?.message || String(err) };
  }
});

// --- Portabilidad: exportar/restaurar respaldo .zip de la biblioteca del usuario ---
ipcMain.handle('backup/export', async () => {
  try {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar Respaldo',
      defaultPath: `vision-iclvd-respaldo-${new Date().toISOString().slice(0, 10)}.zip`,
      filters: [{ name: 'Respaldo Vision ICLVD (*.zip)', extensions: ['zip'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };

    const zip = new AdmZip();
    if (fs.existsSync(songsFile)) zip.addLocalFile(songsFile);
    if (fs.existsSync(foldersFile)) zip.addLocalFile(foldersFile);
    if (fs.existsSync(imagesDir)) zip.addLocalFolder(imagesDir, 'images');
    zip.writeZip(res.filePath);
    return { canceled: false, filePath: res.filePath };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('backup/import', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Restaurar Respaldo',
      properties: ['openFile'],
      filters: [{ name: 'Respaldo Vision ICLVD (*.zip)', extensions: ['zip'] }]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };

    const zip = new AdmZip(res.filePaths[0]);
    const tmp = path.resolve(userDataRoot, '_restore_tmp_' + Date.now());
    await fs.promises.mkdir(tmp, { recursive: true });
    try {
      // Extracción segura contra Zip Slip: valida cada entrada antes de escribirla
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory) continue;
        const normalizedName = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
        const resolvedDest = path.resolve(tmp, normalizedName);
        if (!resolvedDest.startsWith(tmp + path.sep)) {
          throw new Error(`Archivo sospechoso detectado en el respaldo: ${entry.entryName}`);
        }
        await fs.promises.mkdir(path.dirname(resolvedDest), { recursive: true });
        await fs.promises.writeFile(resolvedDest, entry.getData());
      }

      const tmpSongs = path.join(tmp, 'songs.json');
      if (fs.existsSync(tmpSongs)) {
        const rawSongs = await fs.promises.readFile(tmpSongs, 'utf8');
        JSON.parse(rawSongs); // valida JSON íntegro antes de sobreescribir
        await writeFileAtomic(songsFile, rawSongs);
      }

      const tmpFolders = path.join(tmp, 'folders.json');
      if (fs.existsSync(tmpFolders)) {
        const rawFolders = await fs.promises.readFile(tmpFolders, 'utf8');
        JSON.parse(rawFolders);
        await writeFileAtomic(foldersFile, rawFolders);
      }

      const tmpImages = path.join(tmp, 'images');
      if (fs.existsSync(tmpImages)) {
        await fs.promises.mkdir(imagesDir, { recursive: true });
        const entries = await fs.promises.readdir(tmpImages);
        for (const f of entries) {
          const safe = path.basename(f);
          const ext = path.extname(safe).toLowerCase();
          if (safe !== 'images.json' && !ALLOWED_IMAGE_EXTS.has(ext)) continue;
          const src = path.join(tmpImages, safe);
          const dst = path.join(imagesDir, safe);
          const stat = await fs.promises.stat(src);
          if (stat.isFile()) {
            await fs.promises.copyFile(src, dst);
          }
        }
      }
    } finally {
      await fs.promises.rm(tmp, { recursive: true, force: true });
    }
    return { canceled: false };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

app.whenReady().then(() => {
  // Permite captura de audio del sistema (Zoom / PC loopback en Windows WASAPI)
  // y acceso al micrófono/interfaz de audio para el Asistente de Sermón en Vivo.
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = permission === 'media' || permission === 'audioCapture' || permission === 'display-capture';
    callback(allowed);
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      if (sources && sources.length > 0) {
        callback({ video: sources[0], audio: 'loopback' });
      } else {
        callback({});
      }
    } catch (err) {
      console.error('[audio-loopback] error obteniendo fuente de pantalla/audio:', err);
      callback({});
    }
  });

  registerImageProtocol();
  createWindows();

  // Verifica actualizaciones automáticamente al iniciar (con reintento si el WiFi tarda en conectar)
  // y cada 15 minutos en segundo plano sin que el operador tenga que pulsar ningún botón.
  if (app.isPackaged) {
    setTimeout(async () => {
      const ok = await checkUpdatesSilently();
      if (!ok) {
        setTimeout(() => { checkUpdatesSilently().catch(() => {}); }, 25000);
      }
    }, 4000);

    updaterPollTimer = setInterval(() => {
      checkUpdatesSilently().catch(() => {});
    }, 15 * 60 * 1000);
  }
});

app.on('before-quit', () => {
  if (updaterPollTimer) {
    clearInterval(updaterPollTimer);
    updaterPollTimer = null;
  }
  stopMensajesWorker();
  remoteServer.stop().catch(() => {});
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});