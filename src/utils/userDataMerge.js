// Fusión no destructiva de cancioneros base con creaciones y correcciones locales del usuario.
// Garantiza que actualizar a una nueva versión nunca borre ni sobrescriba cambios propios de cada PC,
// sumando a la vez las alabanzas nuevas que traiga la actualización.

import { normalizarNombreHimnario, songSignature } from './songUtils';

/**
 * Extrae únicamente los datos del usuario que deben persistirse en disco (songs.json):
 * - Himnarios creados por el usuario (incluso si están vacíos).
 * - Canciones creadas o corregidas por el usuario (source !== 'imported'), incluso dentro de himnarios nativos.
 * Nunca persiste canciones base sin modificar para no duplicar el catálogo integrado.
 */
export function extractPersistableUserSongbooks(songbooks = []) {
  return (songbooks || [])
    .map((book) => ({
      name: book.name,
      userCreated: Boolean(book.userCreated),
      songs: (book.songs || []).filter((s) => s && s.source !== 'imported'),
    }))
    .filter((book) => book.userCreated || book.songs.length > 0);
}

/**
 * Fusiona los himnarios base de la versión instalada con las creaciones, correcciones,
 * eliminaciones y ocultamientos guardados localmente en el equipo.
 * Prioridad estricta: los cambios locales siempre prevalecen sobre el catálogo base.
 */
export function mergeSongbooksWithUserChanges(importedSongbooks = [], persisted = {}) {
  const persistedSongs = Array.isArray(persisted?.songs) ? persisted.songs : [];
  const persistedSongbooks = Array.isArray(persisted?.songbooks) ? persisted.songbooks : [];
  const deletedSigs = new Set(Array.isArray(persisted?.deleted) ? persisted.deleted : []);
  const hiddenBooks = Array.isArray(persisted?.hidden) ? persisted.hidden : [];
  const hiddenKeys = new Set(hiddenBooks.map(normalizarNombreHimnario));

  const mergedSongbooksMap = new Map();

  // 1) Cargar himnarios base de la versión actual (respetando ocultamientos y eliminaciones locales)
  (importedSongbooks || []).forEach((book) => {
    const key = normalizarNombreHimnario(book.name);
    if (!key || hiddenKeys.has(key)) return;
    const baseSongs = (book.songs || []).filter((s) => !deletedSigs.has(songSignature(s)));
    mergedSongbooksMap.set(key, {
      ...book,
      name: book.name,
      esNativo: true,
      songs: baseSongs,
    });
  });

  // 2) Superponer creaciones y correcciones locales (prevalecen sobre el catálogo base)
  persistedSongbooks.forEach((book) => {
    const key = normalizarNombreHimnario(book.name);
    if (!key) return;
    const userSongs = (book.songs || []).filter((s) => s && !deletedSigs.has(songSignature(s)));

    if (mergedSongbooksMap.has(key)) {
      const existing = mergedSongbooksMap.get(key);
      existing.userCreated = Boolean(existing.userCreated || book.userCreated);

      const userById = new Map();
      const userBySig = new Map();
      const matchedUserSongs = new Set();

      userSongs.forEach((u) => {
        if (u.id) userById.set(String(u.id), u);
        if (u.originalSig) userBySig.set(u.originalSig, u);
        userBySig.set(songSignature(u), u);
      });

      // Reemplaza in-place cualquier canción base corregida por el usuario (evita duplicados)
      const mergedBase = (existing.songs || []).map((baseSong) => {
        const match =
          (baseSong.id && userById.get(String(baseSong.id))) ||
          userBySig.get(songSignature(baseSong)) ||
          null;
        if (match) {
          matchedUserSongs.add(match);
          return match;
        }
        return baseSong;
      });

      // Agrega al inicio las canciones nuevas creadas por el usuario en este himnario
      const addedUserSongs = userSongs.filter((u) => !matchedUserSongs.has(u));
      existing.songs = [...addedUserSongs, ...mergedBase];
    } else {
      mergedSongbooksMap.set(key, {
        name: book.name,
        songs: userSongs,
        userCreated: Boolean(book.userCreated),
      });
    }
  });

  const mergedSongbooks = Array.from(mergedSongbooksMap.values()).sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''))
  );
  const mergedLocalSongs = persistedSongs.filter((s) => s && !deletedSigs.has(songSignature(s)));

  return {
    songs: mergedLocalSongs,
    songbooks: mergedSongbooks,
    deleted: Array.from(deletedSigs),
    hidden: hiddenBooks,
  };
}
