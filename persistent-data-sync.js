// Sincronización no destructiva de assets base hacia la ruta persistente externa (userData).
// Reglas:
// - Nunca sobrescribe imágenes, metadatos ni canciones locales del usuario.
// - Suma imágenes base nuevas que traiga una actualización sin re-agregar las que el usuario eliminó.
// - No genera carpetas ni archivos de respaldo acumulativos por versión.

const fs = require('fs');
const path = require('path');

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonDirect(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  let renamed = false;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, filePath);
      renamed = true;
    } catch {
      fs.copyFileSync(tmp, filePath);
    }
  } finally {
    if (!renamed && fs.existsSync(tmp)) {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
}

function resolveFirstExistingDir(candidates) {
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  return null;
}

/**
 * Fusiona imágenes base de la versión instalada en la carpeta persistente del usuario
 * sin sobrescribir archivos locales, categorías editadas ni re-agregar eliminadas.
 */
function syncBundledImagesNonDestructive({
  bundledImagesDirs = [],
  userImagesDir,
  userMetadataFile,
  syncStateFile,
  allowedExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.mp4', '.webm', '.mov', '.m4v']),
}) {
  fs.mkdirSync(userImagesDir, { recursive: true });

  const bundledDir = resolveFirstExistingDir(bundledImagesDirs);
  const bundledMetaFile = bundledDir ? path.join(bundledDir, 'images.json') : null;
  const bundledMeta = bundledMetaFile ? readJsonSafe(bundledMetaFile, []) : [];
  const bundledList = Array.isArray(bundledMeta) ? bundledMeta : [];

  const metaExisted = fs.existsSync(userMetadataFile);
  let userMeta = readJsonSafe(userMetadataFile, null);
  let metaDirty = false;

  // Si images.json no existe aún o estaba corrupto, reconstruir lista desde archivos locales reales en disco
  if (!Array.isArray(userMeta)) {
    userMeta = [];
    try {
      const diskFiles = fs.readdirSync(userImagesDir);
      for (const fname of diskFiles) {
        if (fname === 'images.json' || fname.endsWith('.tmp')) continue;
        const ext = path.extname(fname).toLowerCase();
        if (!allowedExts.has(ext)) continue;
        userMeta.push({
          filename: fname,
          path: path.join(userImagesDir, fname),
          category: 'General',
          tags: [],
        });
      }
    } catch { /* ignore */ }
    metaDirty = true;
  }

  const syncState = readJsonSafe(syncStateFile, {});
  const knownBundled = new Set(
    Array.isArray(syncState?.knownBundledImages) ? syncState.knownBundledImages : []
  );

  // Si el usuario ya tenía images.json de una versión anterior sin sync-state.json,
  // evita re-agregar archivos base que no estén en su metadata si ya tiene imágenes locales,
  // pero en una instalación nueva (metaExisted === false) siembra todo el paquete base.
  const existingNames = new Set(
    userMeta.map((m) => path.basename(String(m?.filename || ''))).filter(Boolean)
  );

  let addedCount = 0;
  let knownChanged = false;

  for (const entry of bundledList) {
    const safeName = path.basename(String(entry?.filename || ''));
    if (!safeName) continue;

    const alreadyInUser = existingNames.has(safeName);
    const wasKnownBefore = knownBundled.has(safeName);

    if (!wasKnownBefore) {
      knownBundled.add(safeName);
      knownChanged = true;
    }

    if (alreadyInUser) continue;
    // Si ya se había entregado en una versión anterior y ya no está en userMeta, el usuario la eliminó: respetar
    if (metaExisted && wasKnownBefore) continue;

    const src = path.join(bundledDir, safeName);
    const dst = path.join(userImagesDir, safeName);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try {
        fs.copyFileSync(src, dst);
      } catch {
        continue;
      }
    }

    if (fs.existsSync(dst)) {
      userMeta.push({
        ...entry,
        filename: safeName,
        path: dst,
      });
      existingNames.add(safeName);
      addedCount += 1;
      metaDirty = true;
    }
  }

  if (metaDirty || !metaExisted) {
    writeJsonDirect(userMetadataFile, userMeta);
  }
  if (knownChanged && syncStateFile) {
    writeJsonDirect(syncStateFile, {
      ...syncState,
      knownBundledImages: Array.from(knownBundled),
      updatedAt: Date.now(),
    });
  }

  return { addedCount, totalCount: userMeta.length };
}

/**
 * Inicializa songs.json solo si no existe (nunca sobrescribe canciones locales al actualizar).
 */
function ensureUserSongsFile({ bundledSongsFiles = [], userSongsFile }) {
  fs.mkdirSync(path.dirname(userSongsFile), { recursive: true });
  if (fs.existsSync(userSongsFile)) {
    return { seeded: false };
  }
  for (const src of bundledSongsFiles) {
    if (src && fs.existsSync(src)) {
      try {
        fs.copyFileSync(src, userSongsFile);
        return { seeded: true };
      } catch { /* probar siguiente */ }
    }
  }
  writeJsonDirect(userSongsFile, { songs: [], songbooks: [], deleted: [], hidden: [] });
  return { seeded: false };
}

module.exports = {
  syncBundledImagesNonDestructive,
  ensureUserSongsFile,
};
