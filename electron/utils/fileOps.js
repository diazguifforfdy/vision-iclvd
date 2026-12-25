// Utilidades comunes del proceso principal de Electron (escritura atómica,
// registro persistente de errores y endurecimiento de navegación en ventanas).

const fs = require('fs');
const path = require('path');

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
  } catch {
    // Fallback en Windows si el destino está momentáneamente bloqueado
    await fs.promises.copyFile(tmpPath, filePath);
    await fs.promises.unlink(tmpPath).catch(() => {});
  }
}

// Registro persistente mínimo de errores críticos en userData/logs/error.log (máx 512 KB)
function createErrorLogger(getUserDataPath) {
  return function appendErrorLog(tag, detail) {
    try {
      const logDir = path.join(getUserDataPath(), 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      const logFile = path.join(logDir, 'error.log');
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 512 * 1024) {
        fs.writeFileSync(logFile, '', 'utf8');
      }
      const line = `[${new Date().toISOString()}] [${tag}] ${String(detail)}\n`;
      fs.appendFile(logFile, line, () => {});
    } catch {}
  };
}

// Bloquea popups y navegaciones externas no autorizadas en BrowserWindow.
function hardenWindowNavigation(win, isPackaged) {
  if (!win || win.isDestroyed()) return;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      const isFile = parsed.protocol === 'file:';
      const isLocalDev = !isPackaged && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
      if (!isFile && !isLocalDev) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
}

module.exports = {
  ALLOWED_IMAGE_EXTS,
  writeFileAtomic,
  createErrorLogger,
  hardenWindowNavigation,
};
