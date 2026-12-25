// Auto-updater (electron-updater + respaldo https://vision-iclvd.vercel.app/version.json).
// Descarga controlada por el operador (autoDownload=false) para no interrumpir el servicio en vivo.

const path = require('path');

const GITHUB_OWNER = 'diazguifforfdy';
const GITHUB_REPO = 'vision-iclvd';
const WEBSITE_BASE_URL = 'https://vision-iclvd.vercel.app';
const WEBSITE_VERSION_URL = `${WEBSITE_BASE_URL}/version.json`;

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

function createUpdaterController({ app, ipcMain, autoUpdater, shell, Notification, rootDir, getMainWindow }) {
  let updaterChecking = false;
  let lastAvailableUpdate = null;
  let lastDesktopNotifiedVersion = null;
  let updaterPollTimer = null;

  function sendUpdater(channel, payload) {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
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

    if (lastDesktopNotifiedVersion !== enriched.version && Notification.isSupported()) {
      lastDesktopNotifiedVersion = enriched.version;
      try {
        const notif = new Notification({
          title: `Vision ICLVD v${enriched.version} disponible`,
          body: 'Hay nuevas mejoras listas para instalar. Haz clic para ver qué hay de nuevo y descargar.',
          icon: path.join(rootDir, 'build', 'icon.png'),
        });
        notif.on('click', () => {
          const mainWindow = getMainWindow();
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

  function startPolling() {
    if (!app.isPackaged) return;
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

  function stopPolling() {
    if (updaterPollTimer) {
      clearInterval(updaterPollTimer);
      updaterPollTimer = null;
    }
  }

  return { startPolling, stopPolling, checkUpdatesSilently };
}

module.exports = { createUpdaterController, compareSemver };
