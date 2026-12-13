import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  extractPersistableUserSongbooks,
  mergeSongbooksWithUserChanges,
} from '../src/utils/userDataMerge';
import { songSignature } from '../src/utils/songUtils';
import persistentSync from '../persistent-data-sync';

const { syncBundledImagesNonDestructive, ensureUserSongsFile } = persistentSync;

describe('Persistencia externa y fusión no destructiva al actualizar', () => {
  const tempDirs = [];

  const makeTempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iclvd-update-test-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  });

  it('persiste correcciones y altas dentro de himnarios nativos y las fusiona con novedades base sin perder cambios', () => {
    const baseSong1 = {
      id: 'fe-1',
      titulo: '1.- Por Fé',
      source: 'imported',
      songbook: 'Himnario Fe y Alabanza',
      estrofas: [{ tipo: 'Estrofa 1', texto: 'Letra original con error' }],
    };
    const baseSong2 = {
      id: 'fe-2',
      titulo: '2.- Sublime Gracia',
      source: 'imported',
      songbook: 'Himnario Fe y Alabanza',
      estrofas: [{ tipo: 'Estrofa 1', texto: 'Sublime gracia del Señor' }],
    };

    // Usuario corrige título/letra de baseSong1 y agrega una canción nueva dentro del himnario nativo
    const correctedSong1 = {
      ...baseSong1,
      titulo: '1.- Por Fe (Corregido)',
      source: 'local',
      originalSig: songSignature(baseSong1),
      estrofas: [{ tipo: 'Estrofa 1', texto: 'Letra corregida localmente por la iglesia' }],
    };
    const userAddedInNative = {
      id: 'fe-local-99',
      titulo: '99.- Coro Local',
      source: 'local',
      songbook: 'Himnario Fe y Alabanza',
      estrofas: [{ tipo: 'Coro', texto: 'Cantamos alegres en este lugar' }],
    };

    const currentStateSongbooks = [
      {
        name: 'Himnario Fe y Alabanza',
        esNativo: true,
        songs: [userAddedInNative, correctedSong1, baseSong2],
      },
      {
        name: 'Coros de la Iglesia',
        userCreated: true,
        songs: [],
      },
    ];

    // 1) Extraer lo persistible: guarda cambios locales en himnario nativo + himnario propio, sin duplicar baseSong2
    const persistedBooks = extractPersistableUserSongbooks(currentStateSongbooks);
    expect(persistedBooks).toHaveLength(2);
    const persistedNative = persistedBooks.find((b) => b.name === 'Himnario Fe y Alabanza');
    expect(persistedNative.songs.map((s) => s.id)).toEqual(['fe-local-99', 'fe-1']);

    // 2) Simular actualización a nueva versión que cambia el ID de baseSong1 y añade baseSong3
    const newVersionBaseSongbooks = [
      {
        name: 'Himnario Fe y Alabanza',
        songs: [
          { ...baseSong1, id: 'fe-shifted-1' },
          baseSong2,
          {
            id: 'fe-3',
            titulo: '3.- Nueva Alabanza Base',
            source: 'imported',
            songbook: 'Himnario Fe y Alabanza',
            estrofas: [{ tipo: 'Estrofa 1', texto: 'Incluida en la nueva versión' }],
          },
        ],
      },
    ];

    const merged = mergeSongbooksWithUserChanges(newVersionBaseSongbooks, {
      songs: [{ id: 'local-1', titulo: 'Mi Coro Propio', source: 'local', estrofas: [{ texto: 'Letra propia' }] }],
      songbooks: persistedBooks,
      deleted: [songSignature(baseSong2)],
      hidden: [],
    });

    expect(merged.songs).toHaveLength(1);
    expect(merged.songs[0].titulo).toBe('Mi Coro Propio');

    const mergedFe = merged.songbooks.find((b) => b.name === 'Himnario Fe y Alabanza');
    const titles = mergedFe.songs.map((s) => s.titulo);
    // Conserva alta local, reemplaza baseSong1 por versión corregida (sin duplicar), respeta borrado de baseSong2 y suma baseSong3
    expect(titles).toEqual([
      '99.- Coro Local',
      '1.- Por Fe (Corregido)',
      '3.- Nueva Alabanza Base',
    ]);
    expect(merged.songbooks.some((b) => b.name === 'Coros de la Iglesia' && b.userCreated)).toBe(true);
  });

  it('fusiona imágenes base nuevas al actualizar sin sobrescribir locales, sin re-agregar borradas y sin respaldos acumulativos', () => {
    const root = makeTempDir();
    const bundledV1 = path.join(root, 'bundled-v1');
    const bundledV2 = path.join(root, 'bundled-v2');
    const userData = path.join(root, 'userData');
    const userImages = path.join(userData, 'assets', 'images');
    const userMeta = path.join(userImages, 'images.json');
    const userSongs = path.join(userData, 'assets', 'songs', 'songs.json');
    const syncState = path.join(userData, 'sync-state.json');

    // Paquete base v1: base-a.jpg y base-b.jpg
    fs.mkdirSync(bundledV1, { recursive: true });
    fs.writeFileSync(path.join(bundledV1, 'base-a.jpg'), 'v1-a');
    fs.writeFileSync(path.join(bundledV1, 'base-b.jpg'), 'v1-b');
    fs.writeFileSync(
      path.join(bundledV1, 'images.json'),
      JSON.stringify([
        { filename: 'base-a.jpg', category: 'General', tags: [] },
        { filename: 'base-b.jpg', category: 'General', tags: [] },
      ])
    );

    // Primera instalación
    syncBundledImagesNonDestructive({
      bundledImagesDirs: [bundledV1],
      userImagesDir: userImages,
      userMetadataFile: userMeta,
      syncStateFile: syncState,
    });
    ensureUserSongsFile({ bundledSongsFiles: [], userSongsFile: userSongs });
    fs.writeFileSync(userSongs, JSON.stringify({ songs: [{ id: 'u1', titulo: 'Local' }], songbooks: [], deleted: [], hidden: [] }));

    // Usuario agrega imagen propia, cambia categoría de base-a.jpg y borra base-b.jpg
    fs.writeFileSync(path.join(userImages, 'iglesia-propia.jpg'), 'custom-bytes');
    fs.unlinkSync(path.join(userImages, 'base-b.jpg'));
    fs.writeFileSync(
      userMeta,
      JSON.stringify([
        { filename: 'base-a.jpg', path: path.join(userImages, 'base-a.jpg'), category: 'Adoración', tags: ['favorita'] },
        { filename: 'iglesia-propia.jpg', path: path.join(userImages, 'iglesia-propia.jpg'), category: 'Cultos', tags: [] },
      ])
    );

    // Actualización a v2: modifica base-a.jpg, mantiene base-b.jpg y añade base-c.jpg
    fs.mkdirSync(bundledV2, { recursive: true });
    fs.writeFileSync(path.join(bundledV2, 'base-a.jpg'), 'v2-overwrite-attempt');
    fs.writeFileSync(path.join(bundledV2, 'base-b.jpg'), 'v2-b');
    fs.writeFileSync(path.join(bundledV2, 'base-c.jpg'), 'v2-new-c');
    fs.writeFileSync(
      path.join(bundledV2, 'images.json'),
      JSON.stringify([
        { filename: 'base-a.jpg', category: 'General', tags: [] },
        { filename: 'base-b.jpg', category: 'General', tags: [] },
        { filename: 'base-c.jpg', category: 'Naturaleza', tags: [] },
      ])
    );

    const res = syncBundledImagesNonDestructive({
      bundledImagesDirs: [bundledV2],
      userImagesDir: userImages,
      userMetadataFile: userMeta,
      syncStateFile: syncState,
    });
    ensureUserSongsFile({ bundledSongsFiles: [], userSongsFile: userSongs });

    expect(res.addedCount).toBe(1);
    const finalMeta = JSON.parse(fs.readFileSync(userMeta, 'utf8'));
    const names = finalMeta.map((m) => m.filename);

    // Conserva local + categoría editada, no re-agrega borrada base-b.jpg y suma base-c.jpg
    expect(names).toContain('iglesia-propia.jpg');
    expect(names).toContain('base-a.jpg');
    expect(names).toContain('base-c.jpg');
    expect(names).not.toContain('base-b.jpg');
    expect(finalMeta.find((m) => m.filename === 'base-a.jpg').category).toBe('Adoración');
    expect(fs.readFileSync(path.join(userImages, 'base-a.jpg'), 'utf8')).toBe('v1-a');
    expect(JSON.parse(fs.readFileSync(userSongs, 'utf8')).songs[0].titulo).toBe('Local');

    // Verifica que NO se crearon carpetas ni archivos de respaldo acumulativos
    const rootEntries = fs.readdirSync(userData);
    expect(rootEntries.some((name) => /backup|respaldo/i.test(name))).toBe(false);
  });
});
