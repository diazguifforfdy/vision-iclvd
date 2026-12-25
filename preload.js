// Puente seguro entre el renderer (React) y el proceso principal (Node/Electron).
// Expone únicamente una API blanca y acotada a través de contextBridge,
// sin exponer Node.js ni ipcRenderer directamente al renderer.

const { contextBridge, ipcRenderer } = require('electron');

// Helper para suscribirse a un canal IPC con limpieza automática
function onChannel(channel, callback) {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
  // ---------- Proyector: sincronización en tiempo real ----------
  sendToProjector: (data) => ipcRenderer.send('update-projector', data),

  onProjectorUpdate: (callback) => {
    ipcRenderer.removeAllListeners('sync-projector');
    ipcRenderer.on('sync-projector', (_event, data) => callback(data));
    return () => ipcRenderer.removeAllListeners('sync-projector');
  },

  // ---------- Canciones (persistencia real en disco + extractor YouTube) ----------
  listSongs: () => ipcRenderer.invoke('songs/list'),
  saveSongs: (payload) => ipcRenderer.invoke('songs/save', payload),
  fetchYoutubeLyrics: (urlOrTitle) => ipcRenderer.invoke('songs/fetch-youtube-lyrics', urlOrTitle),

  // ---------- Imágenes y Videos (persistencia real en disco + buscador online + papelera) ----------
  openImageDialog: (opts) => ipcRenderer.invoke('images/open-dialog', opts),
  importMediaPaths: (payload) => ipcRenderer.invoke('images/import-paths', payload),
  listImages: () => ipcRenderer.invoke('images/list'),
  updateImageMetadata: (metadata) => ipcRenderer.invoke('images/update-metadata', metadata),
  trashImage: (filename) => ipcRenderer.invoke('images/trash', filename),
  restoreImage: (filename) => ipcRenderer.invoke('images/restore', filename),
  emptyImageTrash: () => ipcRenderer.invoke('images/empty-trash'),
  moveImageCategory: (payload) => ipcRenderer.invoke('images/move-category', payload),
  deleteImage: (filename) => ipcRenderer.invoke('images/delete', filename),
  generateImage: (payload) => ipcRenderer.invoke('images/generate', payload),
  searchOnlineMedia: (query) => ipcRenderer.invoke('images/search-online', query),
  downloadOnlineMedia: (payload) => ipcRenderer.invoke('images/download-online', payload),

  // ---------- Exportación de Resumen del Culto y Peticiones en PDF ----------
  exportServicePdf: (payload) => ipcRenderer.invoke('report/export-pdf', payload),

  // ---------- Abrir enlaces externos en el navegador ----------
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // ---------- Proyector multipantalla / PiP ----------
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  openProjector: (opts) => ipcRenderer.invoke('projector-open', opts),
  closeProjector: () => ipcRenderer.invoke('projector:close'),
  getProjectorStatus: () => ipcRenderer.invoke('projector:status'),
  toggleProjectorFullscreen: () => ipcRenderer.invoke('projector:toggle-fullscreen'),
  setProjectorAlwaysOnTop: (flag) => ipcRenderer.invoke('projector:set-always-on-top', flag),
  onProjectorState: (callback) => onChannel('projector:state', callback),

  // ---------- Control Remoto WiFi, Stage Display, Chat Interno & Peticiones ----------
  remote: {
    start: (opts) => ipcRenderer.invoke('remote:start', opts),
    stop: () => ipcRenderer.invoke('remote:stop'),
    status: () => ipcRenderer.invoke('remote:status'),
    setPin: (pin) => ipcRenderer.invoke('remote:set-pin', pin),
    syncState: (payload) => ipcRenderer.send('remote:sync-state', payload),
    syncSongs: (list) => ipcRenderer.send('remote:sync-songs', list),
    onCommand: (callback) => onChannel('remote:command', callback),
    onClientsChange: (callback) => onChannel('remote:clients', callback),
    sendChat: (payload) => ipcRenderer.invoke('remote:chat-send', payload),
    getChatHistory: () => ipcRenderer.invoke('remote:chat-history'),
    clearChat: () => ipcRenderer.invoke('remote:chat-clear'),
    onChatMessage: (callback) => onChannel('remote:chat-message', callback),
    getPrayers: () => ipcRenderer.invoke('remote:prayers-list'),
    addPrayer: (payload) => ipcRenderer.invoke('remote:prayer-add', payload),
    updatePrayer: (payload) => ipcRenderer.invoke('remote:prayer-update', payload),
    clearPrayers: () => ipcRenderer.invoke('remote:prayers-clear'),
    onPrayer: (callback) => onChannel('remote:prayer', callback),
  },

  // ---------- Biblia bilingüe (inglés offline) ----------
  loadEnglishBible: () => ipcRenderer.invoke('bible/load-english'),
  importEnglishBible: () => ipcRenderer.invoke('bible/import-english'),

  // ---------- Asistente de audio y Grabadora del Culto por Partes ----------
  transcribeAudio: (payload) => ipcRenderer.invoke('audio/transcribe', payload),
  summarizeSermon: (payload) => ipcRenderer.invoke('ai/summarize-sermon', payload),
  saveAudioRecording: (payload) => ipcRenderer.invoke('audio/save-recording', payload),

  // ---------- Portabilidad: exportar/importar Lista de Culto y respaldos ----------
  saveSetlist: (data) => ipcRenderer.invoke('setlist/save', data),
  loadSetlist: () => ipcRenderer.invoke('setlist/load'),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  exportBackup: () => ipcRenderer.invoke('backup/export'),
  importBackup: () => ipcRenderer.invoke('backup/import'),
  listFolders: () => ipcRenderer.invoke('folders/list'),
  saveFolders: (folders) => ipcRenderer.invoke('folders/save', folders),

  // ---------- Actualizaciones automáticas (electron-updater, 1 clic + aviso automático) ----------
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  checkForUpdatesSilent: () => ipcRenderer.invoke('updater:check-silent'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  getVersion: () => ipcRenderer.invoke('app:version'),
  onUpdaterAvailable: (callback) => onChannel('updater:available', callback),
  onUpdaterProgress: (callback) => onChannel('updater:progress', callback),
  onUpdaterDownloaded: (callback) => onChannel('updater:downloaded', callback),
  onUpdaterNotAvailable: (callback) => onChannel('updater:not-available', callback),
  onUpdaterError: (callback) => onChannel('updater:error', callback),

  // ---------- Mensajes (base de datos SQLite + FTS5) ----------
  mensajes: {
    buscar: (termino) => ipcRenderer.invoke('mensajes:buscar', termino),
    contenido: (mensajeId) => ipcRenderer.invoke('mensajes:contenido', mensajeId),
    lista: (anio) => ipcRenderer.invoke('mensajes:lista', anio),
    status: () => ipcRenderer.invoke('mensajes:status'),
    reload: () =>
      ipcRenderer.invoke('mensajes:reload').then((res) => {
        if (res?.ok && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('iclvd:mensajes-updated'));
        }
        return res;
      }),
    importDb: () =>
      ipcRenderer.invoke('mensajes:import-db').then((res) => {
        if (res?.ok && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('iclvd:mensajes-updated'));
        }
        return res;
      }),
    onUpdated: (callback) => onChannel('mensajes:updated', callback),
  },
});
