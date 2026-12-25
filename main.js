const { app, BrowserWindow, screen, ipcMain, dialog, protocol, utilityProcess, shell, session, desktopCapturer, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const { autoUpdater } = require('electron-updater');
const AdmZip = require('adm-zip');
const { RemoteServer } = require('./remote-server');
const { syncBundledImagesNonDestructive, ensureUserSongsFile } = require('./persistent-data-sync');
const { extractYouTubeVideoId, extractLyricsFromDescription } = require('./youtube-lyrics-utils');
const {
  ALLOWED_IMAGE_EXTS,
  writeFileAtomic,
  createErrorLogger,
  hardenWindowNavigation: _hardenWindowNavigation,
} = require('./electron/utils/fileOps');
const { registerOnlineMediaHandlers } = require('./electron/ipc/onlineMedia');
const { registerYouTubeLyricsHandlers } = require('./electron/ipc/youtubeLyrics');
const { registerProjectorHandlers } = require('./electron/ipc/projector');
const { createUpdaterController } = require('./electron/ipc/updater');
const { registerBackupHandlers } = require('./electron/ipc/backup');

// Conserva la carpeta de datos del usuario (canciones, imágenes, configuración)
// aunque la app se renombró de "Proyektor ICLVD" a "Vision ICLVD".
// Se fuerza la ruta original para no perder los datos ya guardados.
app.setPath('userData', path.join(app.getPath('appData'), 'proyector-web-iclvd'));

// Modo pasivo/compartido de captura de audio: impide que Chromium/WebRTC modifique
// el volumen o la ganancia del micrófono en el SO mientras operan Zoom o ManyCam.
app.commandLine.appendSwitch('disable-features', 'WebRtcAllowInputVolumeAdjustment');

const appendErrorLog = createErrorLogger(() => app.getPath('userData'));
const hardenWindowNavigation = (win) => _hardenWindowNavigation(win, app.isPackaged);

// Manejo global de errores no capturados en el proceso principal:
// se registran en consola y archivo para evitar cierres silenciosos.
process.on('uncaughtException', (err) => {
  const msg = err && err.stack ? err.stack : err;
  console.error('[main] uncaughtException:', msg);
  appendErrorLog('uncaughtException', msg);
});
process.on('unhandledRejection', (reason) => {
  const msg = reason && reason.stack ? reason.stack : reason;
  console.error('[main] unhandledRejection:', msg);
  appendErrorLog('unhandledRejection', msg);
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
      const full = path.resolve(imagesDir, safe);
      if (!full.startsWith(path.resolve(imagesDir) + path.sep)) {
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

      const webStream = Readable.toWeb(fs.createReadStream(full));
      return new Response(webStream, {
        headers: {
          'Content-Type': mime,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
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
  hardenWindowNavigation(mainWindow);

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
// Búsqueda y descarga online en streaming (módulo electron/ipc/onlineMedia.js)
registerOnlineMediaHandlers({
  ipcMain,
  getImagesDir: () => imagesDir,
  getMetadataFile: () => metadataFile,
  writeFileAtomic,
  normalizeMediaCategory,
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
    let startTimer = null;
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      if (startTimer) { clearTimeout(startTimer); startTimer = null; }
      mensajesWorkerReady = true;
      resolve();
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      if (startTimer) { clearTimeout(startTimer); startTimer = null; }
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
    startTimer = setTimeout(() => {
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
    const queryTimer = setTimeout(() => {
      if (mensajesPending.has(id)) {
        mensajesPending.delete(id);
        reject(new Error('Tiempo de espera agotado en la consulta de mensajes.'));
      }
    }, 20000);
    mensajesPending.set(id, {
      resolve: (val) => { clearTimeout(queryTimer); resolve(val); },
      reject: (err) => { clearTimeout(queryTimer); reject(err); },
    });
    mensajesWorker.postMessage({ type: 'request', id, op, payload });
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

// Importador Inteligente en Cascada desde YouTube (módulo electron/ipc/youtubeLyrics.js)
registerYouTubeLyricsHandlers({
  ipcMain,
  extractYouTubeVideoId,
  extractLyricsFromDescription,
});

// Notifica al renderer el estado real (abierta/cerrada) de la ventana del proyector.
function sendProjectorState() {
  const open = !!(projectorWindow && !projectorWindow.isDestroyed());
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('projector:state', { open });
  }
}

// Control del proyector y enumeración de pantallas (módulo electron/ipc/projector.js)
registerProjectorHandlers({
  app,
  BrowserWindow,
  screen,
  ipcMain,
  rootDir: __dirname,
  hardenWindowNavigation,
  getProjectorWindow: () => projectorWindow,
  setProjectorWindow: (win) => { projectorWindow = win; },
  getLastProjectorState: () => lastProjectorState,
  sendProjectorState,
});

// Auto-updater (módulo electron/ipc/updater.js)
const updaterController = createUpdaterController({
  app,
  ipcMain,
  autoUpdater,
  shell,
  Notification,
  rootDir: __dirname,
  getMainWindow: () => mainWindow,
});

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
// Portabilidad: exportar/restaurar respaldo .zip (módulo electron/ipc/backup.js)
registerBackupHandlers({
  ipcMain,
  dialog,
  AdmZip,
  getMainWindow: () => mainWindow,
  getUserDataRoot: () => userDataRoot,
  getImagesDir: () => imagesDir,
  getSongsFile: () => songsFile,
  getFoldersFile: () => foldersFile,
  writeFileAtomic,
  ALLOWED_IMAGE_EXTS,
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
  updaterController.startPolling();
});

app.on('before-quit', () => {
  updaterController.stopPolling();
  stopMensajesWorker();
  remoteServer.stop().catch(() => {});
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});