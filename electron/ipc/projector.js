// Control de la ventana del Proyector (monitor externo HDMI / modo ventana PiP)
// y enumeración de pantallas disponibles.

const fs = require('fs');
const path = require('path');

function registerProjectorHandlers({
  app,
  BrowserWindow,
  screen,
  ipcMain,
  rootDir,
  hardenWindowNavigation,
  getProjectorWindow,
  setProjectorWindow,
  getLastProjectorState,
  sendProjectorState,
}) {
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

    let projectorWindow = getProjectorWindow();
    if (!projectorWindow || projectorWindow.isDestroyed()) {
      projectorWindow = new BrowserWindow({
        width: winW,
        height: winH,
        title: 'Vision ICLVD - Proyector',
        autoHideMenuBar: true,
        backgroundColor: '#000000',
        alwaysOnTop: usePip,
        icon: path.join(rootDir, 'build', 'icon.png'),
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          preload: path.join(rootDir, 'preload.js'),
        },
      });
      setProjectorWindow(projectorWindow);
      hardenWindowNavigation(projectorWindow);

      projectorWindow.on('closed', () => {
        setProjectorWindow(null);
        sendProjectorState();
      });

      projectorWindow.webContents?.on('before-input-event', (event, input) => {
        const win = getProjectorWindow();
        if (input.type === 'keyDown' && input.key === 'F11') {
          event.preventDefault();
          if (win && !win.isDestroyed()) {
            win.setFullScreen(!win.isFullScreen());
          }
        } else if (input.type === 'keyDown' && input.key === 'Escape') {
          if (win && !win.isDestroyed() && win.isFullScreen()) {
            win.setFullScreen(false);
          }
        }
      });

      projectorWindow.webContents?.on('did-finish-load', () => {
        const lastState = getLastProjectorState();
        if (lastState) {
          setTimeout(() => {
            const win = getProjectorWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('sync-projector', lastState);
            }
          }, 200);
        }
      });

      if (app.isPackaged) {
        const projDist = path.join(rootDir, 'dist', 'index.html');
        if (fs.existsSync(projDist)) projectorWindow.loadFile(projDist, { hash: '/projector' });
      } else {
        let ok = false;
        const devPortFile = path.join(rootDir, '.dev_port');
        if (fs.existsSync(devPortFile)) {
          try {
            const p = Number(fs.readFileSync(devPortFile, 'utf8').trim());
            if (!Number.isNaN(p)) {
              try { await projectorWindow.loadURL(`http://127.0.0.1:${p}/#/projector`); ok = true; } catch {}
            }
          } catch {}
        }
        for (let p = 5173; p <= 5199 && !ok; p++) {
          try { await projectorWindow.loadURL(`http://127.0.0.1:${p}/#/projector`); ok = true; } catch {}
        }
        if (!ok) {
          const projDist = path.join(rootDir, 'dist', 'index.html');
          if (fs.existsSync(projDist)) projectorWindow.loadFile(projDist, { hash: '/projector' });
        }
      }
    }

    if (windowedMode) {
      projectorWindow.setFullScreen(false);
      projectorWindow.setAlwaysOnTop(usePip);
      if (usePip) {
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
      const win = getProjectorWindow();
      if (win && !win.isDestroyed()) {
        win.close();
      } else {
        sendProjectorState();
      }
      return { ok: true };
    } catch (err) {
      return { error: err.message || String(err) };
    }
  });

  ipcMain.handle('projector:status', async () => {
    const win = getProjectorWindow();
    return { open: !!(win && !win.isDestroyed()) };
  });

  ipcMain.handle('projector:toggle-fullscreen', async () => {
    try {
      const win = getProjectorWindow();
      if (win && !win.isDestroyed()) {
        win.setFullScreen(!win.isFullScreen());
        return { fullscreen: win.isFullScreen() };
      }
      return { error: 'El proyector no está abierto.' };
    } catch (err) {
      return { error: err.message || String(err) };
    }
  });

  ipcMain.handle('projector:set-always-on-top', async (_event, flag) => {
    try {
      const win = getProjectorWindow();
      if (win && !win.isDestroyed()) {
        win.setAlwaysOnTop(Boolean(flag));
        return { ok: true, alwaysOnTop: win.isAlwaysOnTop() };
      }
      return { error: 'El proyector no está abierto.' };
    } catch (err) {
      return { error: err.message || String(err) };
    }
  });
}

module.exports = { registerProjectorHandlers };
