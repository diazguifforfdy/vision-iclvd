// Portabilidad: exportar/restaurar respaldo .zip de la biblioteca del usuario
// con protección estricta contra Zip Slip y validación de JSON antes de sobrescribir.

const fs = require('fs');
const path = require('path');

function registerBackupHandlers({
  ipcMain,
  dialog,
  AdmZip,
  getMainWindow,
  getUserDataRoot,
  getImagesDir,
  getSongsFile,
  getFoldersFile,
  writeFileAtomic,
  ALLOWED_IMAGE_EXTS,
}) {
  ipcMain.handle('backup/export', async () => {
    try {
      const mainWindow = getMainWindow();
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Exportar Respaldo',
        defaultPath: `vision-iclvd-respaldo-${new Date().toISOString().slice(0, 10)}.zip`,
        filters: [{ name: 'Respaldo Vision ICLVD (*.zip)', extensions: ['zip'] }],
      });
      if (res.canceled || !res.filePath) return { canceled: true };

      const songsFile = getSongsFile();
      const foldersFile = getFoldersFile();
      const imagesDir = getImagesDir();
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
      const mainWindow = getMainWindow();
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Restaurar Respaldo',
        properties: ['openFile'],
        filters: [{ name: 'Respaldo Vision ICLVD (*.zip)', extensions: ['zip'] }],
      });
      if (res.canceled || !res.filePaths.length) return { canceled: true };

      const userDataRoot = getUserDataRoot();
      const songsFile = getSongsFile();
      const foldersFile = getFoldersFile();
      const imagesDir = getImagesDir();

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
}

module.exports = { registerBackupHandlers };
