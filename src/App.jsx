import { Routes, Route } from 'react-router-dom';
import { useStore, extractProjectorPayload } from './store';
import React, { useState, useEffect, useMemo, useRef } from 'react';
// Biblia (RVR1960) en src/data/biblia/
import bibliaDataRaw from './data/biblia/RVR1960 - Spanish.json';

const bibleBookOrder = [
  'Génesis','Éxodo','Levítico','Números','Deuteronomio',
  'Josué','Jueces','Rut','1 Samuel','2 Samuel','1 Reyes','2 Reyes','1 Crónicas','2 Crónicas',
  'Esdras','Nehemías','Ester','Job','Salmos','Proverbios','Eclesiastés','Cantares','Isaías','Jeremías','Lamentaciones',
  'Ezequiel','Daniel','Oseas','Joel','Amós','Abdías','Jonás','Miqueas','Nahúm','Habacuc','Sofonías','Hageo','Zacarías','Malaquías',
  'Mateo','Marcos','Lucas','Juan','Hechos','Romanos','1 Corintios','2 Corintios','Gálatas','Efesios','Filipenses','Colosenses',
  '1 Tesalonicenses','2 Tesalonicenses','1 Timoteo','2 Timoteo','Tito','Filemón','Hebreos','Santiago','1 Pedro','2 Pedro','1 Juan','2 Juan','3 Juan','Judas','Apocalipsis'
];
const ntBooks = new Set([
  'Mateo','Marcos','Lucas','Juan','Hechos','Romanos','1 Corintios','2 Corintios','Gálatas','Efesios','Filipenses','Colosenses',
  '1 Tesalonicenses','2 Tesalonicenses','1 Timoteo','2 Timoteo','Tito','Filemón','Hebreos','Santiago','1 Pedro','2 Pedro','1 Juan','2 Juan','3 Juan','Judas','Apocalipsis'
]);

// Normalización para asegurar que bibliaData sea un array con la forma esperada
const bibliaData = (() => {
  const raw = Array.isArray(bibliaDataRaw) ? bibliaDataRaw : (bibliaDataRaw?.default || bibliaDataRaw || {});
  // Si ya viene como arreglo con {book, chapters}, úsalo
  if (Array.isArray(raw) && raw.length > 0 && raw[0].book) {
    return [...raw].sort((a, b) => {
      const indexA = bibleBookOrder.indexOf(a.book);
      const indexB = bibleBookOrder.indexOf(b.book);
      if (indexA === -1 || indexB === -1) return a.book.localeCompare(b.book);
      return indexA - indexB;
    });
  }

  // Si es un objeto con libros como claves, convertir a array estructurado.
  // Normaliza nombres ("S. Mateo" -> "Mateo") y descarta claves que no sean libros
  // canónicos (ej. "lang", "version", "info"), garantizando exactamente 66 libros.
  if (raw && typeof raw === 'object') {
    const normalizarLibro = (name) => String(name || '').replace(/^S\.\s*/i, '').trim();
    return Object.keys(raw)
      .map((bookName) => ({ original: bookName, nombre: normalizarLibro(bookName) }))
      .filter((b) => bibleBookOrder.includes(b.nombre))
      .map((b) => {
        const chaptersObj = raw[b.original] || {};
        const chapters = Object.keys(chaptersObj)
          .map((chNum) => {
            const versesObj = chaptersObj[chNum] || {};
            const verseKeys = Object.keys(versesObj).sort((a, b) => Number(a) - Number(b));
            const verses = verseKeys.map((k) => versesObj[k]);
            return { chapter: Number(chNum), verses };
          })
          .sort((a, b) => a.chapter - b.chapter);
        return { book: b.nombre, chapters };
      })
      .sort((a, b) => {
        const indexA = bibleBookOrder.indexOf(a.book);
        const indexB = bibleBookOrder.indexOf(b.book);
        return indexA - indexB;
      });
  }

  return [];
})();

import { 
  Search, Music, Image, MonitorOff, Type, Settings, Play, 
  Layers, Eye, EyeOff, Moon, Zap, Volume2, Palette, BookOpen, Heart, 
  RotateCcw, Pencil, Trash2, Plus, X, ChevronRight, List, ListMusic, FileText, Sliders,
  ListPlus, ChevronUp, ChevronDown, Megaphone, ExternalLink, QrCode, Monitor, FolderOpen,
  Languages, Upload, Sparkles, Calendar, Wifi, Star, Film, Globe, Pin, HelpCircle, Ban, Youtube, Scissors, Square, Mic, Radio, MessageSquare
} from 'lucide-react';
import { buildSongsIndex } from './search';
import { buildBibleIndex, suggestBible, parseBibleCitation } from './searchBible';
import { loadSongbooks } from './songbooks';
import imagesMetadata from '../assets/images/images.json';
import MensajesView from './modules/mensajes/MensajesView';
import ProyectorView, { PROJECTOR_BROADCAST_CHANNEL } from './components/ProyectorView';
import AmbientBackground, { AMBIENT_PRESETS } from './components/AmbientBackground';
import LiveAudioAssistant from './modules/asistente/LiveAudioAssistant';
import {
  ServiceRecorderProvider,
  useServiceRecorder,
  formatRecDuration,
} from './modules/asistente/ServiceRecorderContext';
import ConsolaAlertas from './components/operator/ConsolaAlertas';
import AtrilView from './components/operator/AtrilView';
import SermonThemeModal from './components/operator/SermonThemeModal';
import ChatIntercomView, { CHAT_CHANNEL_LABELS } from './components/operator/ChatIntercomView';
import { APP_MODES, getAppMode, setAppMode } from './utils/appMode';
import PanelServicio from './components/operator/PanelServicio';
import SettingsDrawer from './components/operator/SettingsDrawer';
import PlanServicioView from './components/operator/PlanServicioView';
import UpdateModal from './components/operator/UpdateModal';
import SongEditorModal from './components/operator/SongEditorModal';
import OnlineMediaModal from './components/operator/OnlineMediaModal';
import ResumenCultoModal from './components/operator/ResumenCultoModal';
import OnboardingModal, { ONBOARDING_STORAGE_KEY } from './components/operator/OnboardingModal';
import EstudioBiblicoModal from './components/operator/EstudioBiblicoModal';
import {
  isVideoFilename,
  evaluateImageQuality,
  encodeMediaFilename,
  extractYouTubeId,
  buildYouTubeFondo,
  buildYouTubeWatchUrl,
} from './utils/mediaUtils';
import {
  normalizarNombreHimnario,
  FONDOS_SOLIDOS,
  FUENTES,
  ordenarCanciones,
  normalizarBusqueda,
  extraerLetraCancion,
  extraerEstrofasDeCancion,
  extraerEstrofasDetalladas,
  parseLyricsToStanzas,
  songSignature,
  generoDeCancion,
  deduplicarCanciones,
} from './utils/songUtils';
import { stripChords, hasChords } from './utils/chords';
import {
  initOfflineEnglishBible,
  fetchEnglishChapter,
  getEnglishBookName,
  getEnglishVerseSync,
  getEnglishVerseAsync,
  hasFullOfflineEnglishBible,
  setOfflineEnglishBible,
  segmentLongVerse,
  splitTextIntoNParts,
  buildWordByWordPairs,
} from './modules/biblia/bilingualBible';

import {
  extractPersistableUserSongbooks,
  mergeSongbooksWithUserChanges,
} from './utils/userDataMerge';

const isBrowser = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

// Fuente de verdad de persistencia:
//  - Electron: archivos en disco (userData/assets/songs/songs.json) vía IPC.
//  - Navegador (sin Electron): localStorage como fallback.
const loadPersistedSongs = async () => {
  if (typeof window !== 'undefined' && window.electronAPI?.listSongs) {
    try {
      const data = await window.electronAPI.listSongs();
      return {
        songs: Array.isArray(data?.songs) ? data.songs : [],
        songbooks: Array.isArray(data?.songbooks) ? data.songbooks : [],
        deleted: Array.isArray(data?.deleted) ? data.deleted : [],
        hidden: Array.isArray(data?.hidden) ? data.hidden : [],
      };
    } catch (err) {
      console.warn('Error leyendo canciones desde disco:', err);
    }
  }
  if (!isBrowser) return { songs: [], songbooks: [], deleted: [], hidden: [] };
  try {
    const saved = window.localStorage.getItem('iclvd_saved_songs');
    if (!saved) return { songs: [], songbooks: [], deleted: [], hidden: [] };
    const parsed = JSON.parse(saved);
    return {
      songs: Array.isArray(parsed?.songs) ? parsed.songs : [],
      songbooks: Array.isArray(parsed?.songbooks) ? parsed.songbooks : [],
      deleted: Array.isArray(parsed?.deleted) ? parsed.deleted : [],
      hidden: Array.isArray(parsed?.hidden) ? parsed.hidden : [],
    };
  } catch (err) {
    console.warn('Error leyendo datos locales:', err);
    return { songs: [], songbooks: [], deleted: [], hidden: [] };
  }
};

const persistSongs = (songs, songbooks, deleted = [], hidden = []) => {
  // Persiste únicamente contenido propio del usuario (incluyendo correcciones y altas en himnarios nativos):
  const userSongbooks = extractPersistableUserSongbooks(songbooks);

  const payload = {
    songs: songs || [],
    songbooks: userSongbooks,
    deleted: Array.isArray(deleted) ? deleted : [],
    hidden: Array.isArray(hidden) ? hidden : [],
  };

  // Electron: persistir en disco vía IPC (fire-and-forget)
  if (typeof window !== 'undefined' && window.electronAPI?.saveSongs) {
    window.electronAPI.saveSongs(payload).catch((err) =>
      console.warn('Error guardando canciones en disco:', err)
    );
    return;
  }
  if (!isBrowser) return;
  try {
    window.localStorage.setItem('iclvd_saved_songs', JSON.stringify(payload));
  } catch (err) {
    console.warn('Error guardando datos locales:', err);
  }
};

const loadImagesAsync = async () => {
  // Electron: leer imágenes desde disco vía IPC
  if (typeof window !== 'undefined' && window.electronAPI?.listImages) {
    try {
      const fromDisk = await window.electronAPI.listImages();
      if (Array.isArray(fromDisk) && fromDisk.length > 0) return fromDisk;
    } catch (err) {
      console.warn('Error leyendo imágenes desde disco:', err);
    }
  }
  // Fallback navegador: imágenes estáticas + localStorage
  const base = Array.isArray(imagesMetadata) ? imagesMetadata : [];
  if (isBrowser) {
    try {
      const saved = window.localStorage.getItem('iclvd_images_list');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return [...base, ...parsed];
      }
    } catch (err) {
      console.warn('Error leyendo imágenes locales:', err);
    }
  }
  return base;
};

const normalizeText = (text) => 
  text ? text.toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";

// Utilidades de canciones y catálogos importadas desde ./utils/songUtils.js


// Hook para redimensionar paneles arrastrando un divisor (splitter)
function useDragResize(initialWidth, minWidth) {
  const [width, setWidth] = useState(initialWidth);
  const startXRef = useRef(0);
  const startWidthRef = useRef(initialWidth);

  const onMouseDown = (e) => {
    e.preventDefault();
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    const onMove = (ev) => {
      const delta = ev.clientX - startXRef.current;
      setWidth(Math.max(minWidth, Math.round(startWidthRef.current + delta)));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  return [width, onMouseDown];
}

// Reloj de cabina aislado (memoizado): evita re-renderizar toda la vista cada segundo.
const Reloj = React.memo(function Reloj() {
  const formatear = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const [reloj, setReloj] = useState(formatear);
  useEffect(() => {
    const id = setInterval(() => setReloj(formatear()), 1000);
    return () => clearInterval(id);
  }, []);
  return <div className="font-mono text-xs text-zinc-400 tabular-nums select-none">{reloj}</div>;
});

function Operador() {
  const {
    texto, titulo, textoSecundario, textoConAcordes, tonoActual, etiquetaSeccion,
    siguienteTexto, siguienteEtiqueta, fondo, fondoPredeterminado, fijarFondoPredeterminado,
    enviarTexto, setFondo, toggleBlackout, toggleText,
    isBlackout, showText, setEstado, fuente, negrita, autoSize, tamanoLetra, mayusculas,
    colorTexto, colorSombra, paddingSuperior, paddingLateral, strokeWidth, strokeColor,
    alineacionVertical, listaCulto, planServicio, stageTimer, setStageTimer,
    agregarAListaCulto, quitarDeListaCulto,
    moverItemListaCulto, vaciarListaCulto, alertaEmergencia, setAlertaEmergencia,
    iluminacion, modoImagen, mostrarPieFoto, pieFoto,
    modoBilingue, bilingualModeType, ambientePreset, transicion, mostrarBarraInferior, modoVentanaProyector,
    favoritosMedia, toggleFavoritoMedia, agregarTranscripcionBitacora,
    aplicarAmbiente, quitarFondo,
  } = useStore();

  const [showOnlineMediaModal, setShowOnlineMediaModal] = useState(false);
  const [showResumenModal, setShowResumenModal] = useState(false);
  const [showEstudioModal, setShowEstudioModal] = useState(false);
  const [showSermonThemeModal, setShowSermonThemeModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== 'done';
    } catch {
      return false;
    }
  });
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [mediaDims, setMediaDims] = useState({});
  const [showYoutubePanel, setShowYoutubePanel] = useState(false);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const foldersLoadedRef = useRef(false);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: SINCRONIZAR ESTADO DEL PROYECTOR (Electron IPC + BroadcastChannel Web)
  // Funciona tanto en escritorio offline (Electron) como en navegador online.
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const api = window.electronAPI;
    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(PROJECTOR_BROADCAST_CHANNEL);
      } catch { /* ignore */ }
    }

    const sync = (state) => {
      const payload = extractProjectorPayload(state);
      if (api && typeof api.sendToProjector === 'function') {
        api.sendToProjector(payload);
      }
      if (bc) {
        try {
          bc.postMessage({ type: 'SYNC_STATE', payload });
        } catch { /* ignore */ }
      }
    };

    if (bc) {
      bc.onmessage = (ev) => {
        if (ev.data && ev.data.type === 'REQUEST_STATE') {
          sync(useStore.getState());
        }
      };
    }

    // Envía el estado inicial por si el proyector se monta después
    sync(useStore.getState());

    const unsubscribe = useStore.subscribe(sync);
    return () => {
      unsubscribe();
      if (bc) {
        try { bc.close(); } catch { /* ignore */ }
      }
    };
  }, []);

  // Multi-monitor y Biblia en inglés (offline/online)
  const [displays, setDisplays] = useState([]);
  const [selectedDisplayId, setSelectedDisplayId] = useState('');
  const [englishBibleReady, setEnglishBibleReady] = useState(false);
  const [englishChapterVerses, setEnglishChapterVerses] = useState([]);
  const [loadingEnglishChapter, setLoadingEnglishChapter] = useState(false);

  const cargarMonitores = async () => {
    try {
      if (window.electronAPI?.listDisplays) {
        const list = await window.electronAPI.listDisplays();
        if (Array.isArray(list)) {
          setDisplays(list);
          if (!selectedDisplayId) {
            const ext = list.find((d) => !d.isPrimary);
            if (ext) setSelectedDisplayId(String(ext.id));
          }
        }
      }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    cargarMonitores();
    initOfflineEnglishBible().then((count) => {
      if (count >= 60 || hasFullOfflineEnglishBible()) setEnglishBibleReady(true);
    });
  }, []);
  
  // ═══════════════════════════════════════════════════════════════════════
  // SECCIÓN 1: ESTADOS DE INTERFAZ (UI)
  // ═══════════════════════════════════════════════════════════════════════
  const [activeTab, setActiveTab] = useState(() => (getAppMode() === APP_MODES.GREY ? 'biblias' : 'canciones'));
  const [appMode, setAppModeState] = useState(() => getAppMode());
  const isGreyMode = appMode === APP_MODES.GREY;
  const toggleAppMode = () => {
    const next = setAppMode(isGreyMode ? APP_MODES.CABINA : APP_MODES.GREY);
    setAppModeState(next);
    if (next === APP_MODES.GREY && !['biblias', 'mensajes', 'chat'].includes(activeTab)) {
      setActiveTab('biblias');
    }
    mostrarAviso(
      next === APP_MODES.GREY
        ? 'Visión Grey activado — modo estudio dedicado al Pastor.'
        : 'Modo Cabina activado — herramientas completas de proyección.'
    );
  };
  const [searchCanciones, setSearchCanciones] = useState('');
  const [searchBiblia, setSearchBiblia] = useState('');
  const [segmentLongVerses, setSegmentLongVerses] = useState(true);
  const [lastManualActionAt, setLastManualActionAt] = useState(0);
  const markManualAction = () => setLastManualActionAt(Date.now());
  const [uiScale, setUiScale] = useState(() => {
    try { return window.localStorage.getItem('vision_ui_scale') || 'auto'; } catch { return 'auto'; }
  });
  const [effectiveUiScale, setEffectiveUiScale] = useState(1);
  useEffect(() => {
    try { window.localStorage.setItem('vision_ui_scale', uiScale); } catch { /* ignore */ }
    const updateScale = () => {
      if (uiScale !== 'auto') {
        const parsed = Number(uiScale);
        setEffectiveUiScale(Number.isFinite(parsed) && parsed >= 0.75 && parsed <= 1.15 ? parsed : 1);
        return;
      }
      const w = window.innerWidth || 1366;
      const h = window.innerHeight || 768;
      if (w < 1180 || h < 680) setEffectiveUiScale(0.85);
      else if (w < 1360 || h < 760) setEffectiveUiScale(0.9);
      else if (w < 1500 || h < 840) setEffectiveUiScale(0.95);
      else setEffectiveUiScale(1);
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [uiScale]);
  const [assistantStatus, setAssistantStatus] = useState({ listening: false, audioLevel: 0, totalSuggestions: 0 });
  const assistantControlRef = useRef(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [chatMessages, setChatMessages] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatToast, setChatToast] = useState(null);
  const chatToastTimerRef = useRef(null);

  useEffect(() => {
    if (activeTab === 'chat') {
      setUnreadChatCount(0);
      setChatToast(null);
    }
  }, [activeTab]);

  useEffect(() => {
    const api = window.electronAPI?.remote;
    if (!api) return undefined;
    api.getChatHistory?.().then((res) => {
      if (Array.isArray(res?.messages)) setChatMessages(res.messages);
    }).catch(() => {});

    const unsub = api.onChatMessage?.((msg) => {
      if (!msg) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg].slice(-120);
      });
      if (msg.fromRole !== 'cabina' && activeTabRef.current !== 'chat') {
        setUnreadChatCount((c) => c + 1);
        setChatToast(msg);
        if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
        chatToastTimerRef.current = window.setTimeout(() => {
          setChatToast((cur) => (cur && cur.id === msg.id ? null : cur));
        }, 6500);
      }
    });

    return () => {
      if (typeof unsub === 'function') unsub();
      if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
    };
  }, []);

  const enviarMensajeChat = async ({ channel = 'todos', text = '' } = {}) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const api = window.electronAPI?.remote;
    if (api?.sendChat) {
      await api.sendChat({
        from: 'Cabina',
        fromRole: 'cabina',
        channel,
        text: clean,
      });
    } else {
      const now = Date.now();
      setChatMessages((prev) => [
        ...prev,
        {
          id: String(now),
          ts: now,
          hora: new Date(now).toTimeString().slice(0, 5),
          from: 'Cabina',
          fromRole: 'cabina',
          channel,
          text: clean,
        },
      ]);
    }
  };

  const limpiarChat = async () => {
    await window.electronAPI?.remote?.clearChat?.();
    setChatMessages([]);
    setUnreadChatCount(0);
    setChatToast(null);
  };
  const [externalMensajeTarget, setExternalMensajeTarget] = useState(null);
  const [imageSearchTerm, setImageSearchTerm] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('estilos');
  const [mostrarDatosBancarios, setMostrarDatosBancarios] = useState(false);
  const [showHimnarioModal, setShowHimnarioModal] = useState(false);
  const [nuevoHimnarioNombre, setNuevoHimnarioNombre] = useState('');
  const [updateListo, setUpdateListo] = useState(false);
  const [updateDisponible, setUpdateDisponible] = useState(null);
  const [updateProgreso, setUpdateProgreso] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);
  const [versionApp, setVersionApp] = useState('');
  const [proyectorAbierto, setProyectorAbierto] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState({ running: false, port: 3550, pin: '', clients: [] });
  const [showAlertaPopover, setShowAlertaPopover] = useState(false);
  const [alertaTextoInput, setAlertaTextoInput] = useState('');
  const alertaPopoverRef = useRef(null);

  // Aviso visual no bloqueante (toast) en cabina
  const [aviso, setAviso] = useState(null);
  const avisoTimer = useRef(null);
  const mostrarAviso = (msg) => {
    setAviso(msg);
    if (avisoTimer.current) clearTimeout(avisoTimer.current);
    avisoTimer.current = setTimeout(() => setAviso(null), 4500);
  };

  const abrirAjustesRemoto = () => {
    setSettingsTab('remoto');
    setShowSettings(true);
  };

  const toggleRemoteServer = async ({ port = 3550, pin = '' } = {}) => {
    const api = window.electronAPI?.remote;
    if (!api) return;
    if (remoteStatus.running) {
      const st = await api.stop();
      if (st && !st.error) {
        setRemoteStatus(st);
        mostrarAviso('Servidor WiFi de Control Remoto detenido.');
      }
    } else {
      const st = await api.start({ port, pin });
      if (st && st.error) {
        mostrarAviso('Error iniciando Control Remoto: ' + st.error);
      } else if (st) {
        setRemoteStatus(st);
        mostrarAviso(`Control Remoto WiFi activo en ${st.remoteUrl}`);
      }
    }
  };

  const updateRemotePin = async (pin) => {
    const api = window.electronAPI?.remote;
    if (!api) return;
    const st = await api.setPin(pin);
    if (st && !st.error) {
      setRemoteStatus(st);
      mostrarAviso(st.pin ? `PIN actualizado (${st.pin})` : 'PIN de seguridad desactivado.');
    }
  };

  // Cierra el popover de alerta al hacer clic fuera o presionar Escape
  useEffect(() => {
    if (!showAlertaPopover) return;
    const cerrar = (e) => {
      if (alertaPopoverRef.current && !alertaPopoverRef.current.contains(e.target)) {
        setShowAlertaPopover(false);
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') setShowAlertaPopover(false); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', cerrar);
      document.removeEventListener('keydown', onKey);
    };
  }, [showAlertaPopover]);

  // Escucha los eventos del auto-updater (abre aviso informativo automático con los nuevos cambios)
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    const offs = [];
    if (typeof api.onUpdaterAvailable === 'function') {
      offs.push(api.onUpdaterAvailable((info) => {
        setUpdateDisponible(info);
        setShowUpdateModal(true);
      }));
    }
    if (typeof api.onUpdaterProgress === 'function') {
      offs.push(api.onUpdaterProgress((p) => setUpdateProgreso(p)));
    }
    if (typeof api.onUpdaterDownloaded === 'function') {
      offs.push(api.onUpdaterDownloaded((info) => {
        setUpdateListo(true);
        setUpdateProgreso(null);
        if (info?.version) {
          setUpdateDisponible((prev) => ({ ...(prev || {}), ...info }));
        }
        setShowUpdateModal(true);
      }));
    }
    if (typeof api.getVersion === 'function') {
      api.getVersion().then((v) => {
        const ver = v || '';
        setVersionApp(ver);
        // Muestra automáticamente el resumen "Qué hay de nuevo" la primera vez tras actualizar
        if (ver && typeof window !== 'undefined' && window.localStorage) {
          try {
            const seen = window.localStorage.getItem('iclvd_seen_version');
            if (seen !== ver) {
              window.localStorage.setItem('iclvd_seen_version', ver);
              setShowWhatsNewModal(true);
            }
          } catch {}
        }
      }).catch(() => {});
    }

    // Revisa actualizaciones automáticamente si la PC recupera conexión WiFi/Internet
    const onOnline = () => {
      api.checkForUpdatesSilent?.().catch(() => {});
    };
    window.addEventListener('online', onOnline);

    return () => {
      offs.forEach((off) => { if (off) off(); });
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Sincroniza estado inicial y clientes conectados del servidor WiFi remoto
  useEffect(() => {
    const api = window.electronAPI?.remote;
    if (!api) return;
    api.status?.().then((st) => { if (st && !st.error) setRemoteStatus(st); }).catch(() => {});
    const offClients = api.onClientsChange?.((clients) => {
      setRemoteStatus((prev) => ({ ...prev, clients: Array.isArray(clients) ? clients : [] }));
    });
    return () => { if (offClients) offClients(); };
  }, []);

  // Sincroniza el estado del botón "Proyector" con la ventana secundaria
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    if (typeof api.getProjectorStatus === 'function') {
      api.getProjectorStatus().then((s) => setProyectorAbierto(!!(s && s.open))).catch(() => {});
    }
    let off = null;
    if (typeof api.onProjectorState === 'function') {
      off = api.onProjectorState((s) => setProyectorAbierto(!!(s && s.open)));
    }
    return () => { if (off) off(); };
  }, []);
  const [mensajesListWidth, onMensajesListResize] = useDragResize(400, 320);
  const [mensajesPanelWidth, onMensajesPanelResize] = useDragResize(380, 300);
  const [selectedTone, setSelectedTone] = useState('');
  const [selectedStyle, setSelectedStyle] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [debouncedSearchCanciones, setDebouncedSearchCanciones] = useState('');
  const [debouncedSearchBiblia, setDebouncedSearchBiblia] = useState('');
  const [imageCategoryFilter, setImageCategoryFilter] = useState('Todas');
  const [selectedImage, setSelectedImage] = useState(imagesMetadata?.[0] || null);
  const [imagesList, setImagesList] = useState([]);
  // Gestor de carpetas de multimedia (persistidas en localStorage)
  const [folders, setFolders] = useState(() => {
    if (isBrowser) {
      try {
        const saved = window.localStorage.getItem('iclvd_folders');
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) return parsed;
      } catch (err) {}
    }
    return [];
  });
  const [nuevaCarpeta, setNuevaCarpeta] = useState('');
  const [editandoCarpeta, setEditandoCarpeta] = useState(null);
  const [renombreCarpeta, setRenombreCarpeta] = useState('');

  // ═══════════════════════════════════════════════════════════════════════
  // SECCIÓN 2: ESTADOS DE CONTENIDO - CANCIONES (SIN MOCK DATA)
  // ═══════════════════════════════════════════════════════════════════════
  const [songs, setSongs] = useState([]);                        // Canciones locales
  const [songbooks, setSongbooks] = useState([]);                // Himnarios cargados
  const [deletedSongs, setDeletedSongs] = useState([]);          // Firmas de canciones importadas eliminadas
  const [hiddenSongbooks, setHiddenSongbooks] = useState([]);    // Himnarios ocultos (eliminados)
  const [selectedSongbook, setSelectedSongbook] = useState('Todas');
  const [cancionSeleccionada, setCancionSeleccionada] = useState(null);
  const [visibleCount, setVisibleCount] = useState(80);
  const songsScrollRef = useRef(null);
  
  // Edición de canciones
  const [editingSongIndex, setEditingSongIndex] = useState(null);
  const [editingSongId, setEditingSongId] = useState(null);
  const [editingSongBook, setEditingSongBook] = useState('Local');

  // Cierra el modal de canción (crear/editar) con Escape
  useEffect(() => {
    if (!showForm && editingSongIndex === null) return;
    const onKey = (e) => { if (e.key === 'Escape') { setShowForm(false); setEditingSongIndex(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showForm, editingSongIndex]);
  const [formDestination, setFormDestination] = useState('Local');
  const [categories, setCategories] = useState(['Adoración', 'Avivamiento', 'Congregacional', 'Infantil', 'Otros']);
  const [selectedCategory, setSelectedCategory] = useState('Adoración');
  const [songTitle, setSongTitle] = useState('');
  const [songAuthor, setSongAuthor] = useState('');
  const [songLyrics, setSongLyrics] = useState('');
  const [songNote, setSongNote] = useState('');

  // ═══════════════════════════════════════════════════════════════════════
  // SECCIÓN 3: ESTADOS - BIBLIA
  // ═══════════════════════════════════════════════════════════════════════
  const [selectedBook, setSelectedBook] = useState((bibliaData.length > 0 ? bibliaData[0].book : ""));
  const [selectedChapter, setSelectedChapter] = useState(1);
  const [selectedVerse, setSelectedVerse] = useState(1);
  const [pendingVerse, setPendingVerse] = useState(null);

  // ═══════════════════════════════════════════════════════════════════════
  // HELPERS Y UTILIDADES
  // ═══════════════════════════════════════════════════════════════════════
  
  const highlightMatch = (text, query) => {
    if (!query) return text;
    try {
      const esc = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(esc, 'ig');
      return text.replace(re, match => `<mark class="bg-yellow-300 text-black rounded px-0.5">${match}</mark>`);
    } catch (e) {
      return text;
    }
  };

  // Importa imágenes desde el disco vía Electron IPC y las asigna a la carpeta activa
  const getTargetMediaFolder = () => {
    if (
      imageCategoryFilter &&
      imageCategoryFilter !== 'Todas' &&
      imageCategoryFilter !== '🎨 Fondos Sólidos' &&
      imageCategoryFilter !== '✨ Ambientes' &&
      imageCategoryFilter !== '⭐ Favoritos' &&
      imageCategoryFilter !== '🎬 Videos' &&
      imageCategoryFilter !== '🗑️ Papelera'
    ) {
      return imageCategoryFilter;
    }
    return 'General';
  };

  const importImages = async () => {
    if (!window.electronAPI?.openImageDialog) return;
    try {
      const carpeta = getTargetMediaFolder();
      const result = await window.electronAPI.openImageDialog({ category: carpeta });
      if (!Array.isArray(result) || result.length === 0) return;
      const prevFilenames = new Set((imagesList || []).map((p) => p.filename));
      const updated = result.map((img) =>
        prevFilenames.has(img.filename) ? img : { ...img, category: carpeta, trashed: false }
      );
      await window.electronAPI.updateImageMetadata?.(updated);
      setImagesList(updated);
      const nuevos = updated.filter((img) => !prevFilenames.has(img.filename));
      if (nuevos.length > 0) {
        setSelectedImage(nuevos[0]);
        mostrarAviso(`${nuevos.length} archivo(s) multimedia importado(s) en «${carpeta}».`);
      }
    } catch (err) {
      console.error('Error importando medios:', err);
    }
  };

  const handleDropMedia = async (e) => {
    e.preventDefault();
    setIsDraggingMedia(false);
    if (!window.electronAPI?.importMediaPaths) return;
    const files = Array.from(e.dataTransfer?.files || []);
    const paths = files.map((f) => f.path).filter(Boolean);
    if (!paths.length) return;
    try {
      const carpeta = getTargetMediaFolder();
      const res = await window.electronAPI.importMediaPaths({ paths, category: carpeta });
      if (res?.ok && Array.isArray(res.metadata)) {
        setImagesList(res.metadata);
        if (res.added?.length) {
          setSelectedImage(res.added[0]);
          mostrarAviso(`${res.added.length} archivo(s) importado(s) al soltar en «${carpeta}».`);
        }
      }
    } catch (err) {
      console.error('Error en Drag & Drop:', err);
    }
  };

  // Construye la URL del protocolo seguro para una imagen o video (escapando paréntesis para CSS url)
  const imageUrl = (img) => (img ? `iclvd-img://local/${encodeMediaFilename(img.filename)}` : '');

  // Nombre limpio del archivo (sin el prefijo numérico de timestamp)
  const cleanImageName = (filename) => {
    const name = String(filename || '');
    return name.replace(/^\d+-[a-z0-9]{3}-/i, '').replace(/^\d+[-_]\s*/, '') || name;
  };

  // Registra dimensiones reales al cargar la miniatura para el filtro/detector de calidad
  const recordMediaDim = (filename, w, h) => {
    if (!filename || !w || !h) return;
    setMediaDims((prev) => {
      const cur = prev[filename];
      if (cur && cur.w === w && cur.h === h) return prev;
      return { ...prev, [filename]: { w, h } };
    });
  };

  // Usa la imagen/video como fondo de la letra (optimiza automáticamente imágenes pequeñas/verticales con Smart Blur)
  const useImageAsBackground = (img) => {
    const url = imageUrl(img);
    if (!url) return;
    const dims = mediaDims[img.filename] || { w: img.width || 0, h: img.height || 0 };
    const qual = evaluateImageQuality(dims.w, dims.h);
    const cssBg = `linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), url('${url}')`;
    setFondo(cssBg);
    const patch = { pieFoto: img.filename || '' };
    if (qual.needsSmartBlur && modoImagen === 'contain') {
      patch.modoImagen = 'smart-blur';
    }
    setEstado(patch);
    if (qual.needsSmartBlur) {
      mostrarAviso(`${qual.warning} Ajuste optimizado automáticamente.`);
    }
  };

  // Proyecta solo la imagen/video: limpia el texto activo y restaura brillo al 100%
  const projectImageOnly = (img) => {
    const url = imageUrl(img);
    if (!url) return;
    const dims = mediaDims[img.filename] || { w: img.width || 0, h: img.height || 0 };
    const qual = evaluateImageQuality(dims.w, dims.h);
    useStore.setState({
      fondo: `url('${url}')`,
      ambientePreset: 'ninguno',
      texto: '',
      titulo: '',
      showText: false,
      isBlackout: false,
      iluminacion: 100,
      pieFoto: img.filename || '',
      ...(qual.needsSmartBlur ? { modoImagen: 'smart-blur' } : {}),
    });
  };

  // Proyectar un video de YouTube como Presentación (con audio, sin texto) o Fondo en Bucle (silenciado)
  const proyectarYoutube = (modo = 'presentacion') => {
    const id = extractYouTubeId(youtubeUrlInput);
    if (!id) {
      mostrarAviso('Enlace de YouTube no válido. Pega una URL como https://youtu.be/... o youtube.com/watch?v=...');
      return;
    }
    setYoutubeUrlInput(buildYouTubeWatchUrl(id));
    if (modo === 'fondo') {
      const bg = buildYouTubeFondo(id, { muted: true, darkVeil: true });
      setFondo(bg);
      setEstado({ pieFoto: `YouTube: ${id}` });
      mostrarAviso('Video de YouTube aplicado como fondo en bucle silenciado.');
    } else {
      const bg = buildYouTubeFondo(id, { muted: false, darkVeil: false });
      useStore.setState({
        fondo: bg,
        ambientePreset: 'ninguno',
        texto: '',
        titulo: '',
        showText: false,
        isBlackout: false,
        iluminacion: 100,
        pieFoto: `YouTube: ${id}`,
      });
      mostrarAviso('Video de YouTube proyectado en modo Presentación (con audio en el proyector).');
    }
    setShowYoutubePanel(false);
  };

  const abrirYoutubeExterno = (rawOrId) => {
    const url = buildYouTubeWatchUrl(rawOrId || youtubeUrlInput);
    if (!url) {
      mostrarAviso('Pega primero un enlace o ID de YouTube válido.');
      return;
    }
    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const usarAmbienteLocalDesdeYoutube = () => {
    setFondo('');
    setAmbientePreset('aurora-nocturna');
    setEstado({ pieFoto: '' });
    setShowYoutubePanel(false);
    mostrarAviso('Cambiado a Ambiente Dinámico local (100% offline).');
  };

  // Fija un fondo como predeterminado para todo el culto
  const pinImageAsDefaultBackground = (img) => {
    const url = imageUrl(img);
    if (!url) return;
    const cssBg = `linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), url('${url}')`;
    fijarFondoPredeterminado(cssBg);
    mostrarAviso(`Fondo fijo del culto actualizado: ${cleanImageName(img.filename)}`);
  };

  // ═══════════════════════════════════════════════════════════════════════
  // GESTOR DE CARPETAS, PAPELERA Y MULTIMEDIA
  // ═══════════════════════════════════════════════════════════════════════
  const crearCarpeta = () => {
    const nombre = nuevaCarpeta.trim();
    if (!nombre) return;
    const reservados = new Set(['Todas', 'General', '🎨 Fondos Sólidos', '✨ Ambientes', '⭐ Favoritos', '🎬 Videos', '🗑️ Papelera', 'Papelería']);
    if (reservados.has(nombre)) {
      mostrarAviso(`«${nombre}» es una sección del sistema. Elige otro nombre.`);
      return;
    }
    if ((folders || []).some((f) => f.toLowerCase() === nombre.toLowerCase())) {
      setImageCategoryFilter(nombre);
      setNuevaCarpeta('');
      return;
    }
    foldersLoadedRef.current = true;
    setFolders(prev => [...(prev || []), nombre]);
    setNuevaCarpeta('');
    setImageCategoryFilter(nombre);
    mostrarAviso(`Carpeta «${nombre}» creada.`);
  };

  const eliminarCarpeta = async (nombre) => {
    if (!window.confirm(`¿Eliminar la carpeta «${nombre}»? Los archivos se moverán a «General».`)) return;
    foldersLoadedRef.current = true;
    setFolders(prev => prev.filter(f => f !== nombre));
    const nextImages = (imagesList || []).map(img => img.category === nombre ? { ...img, category: 'General' } : img);
    setImagesList(nextImages);
    await window.electronAPI?.updateImageMetadata?.(nextImages);
    if (imageCategoryFilter === nombre) setImageCategoryFilter('Todas');
    mostrarAviso(`Carpeta «${nombre}» eliminada. Sus archivos pasaron a «General».`);
  };

  const confirmarRenombrarCarpeta = async () => {
    const nuevo = renombreCarpeta.trim();
    if (editandoCarpeta && nuevo && nuevo !== editandoCarpeta) {
      foldersLoadedRef.current = true;
      setFolders(prev => prev.map(f => f === editandoCarpeta ? nuevo : f));
      const nextImages = (imagesList || []).map(img => img.category === editandoCarpeta ? { ...img, category: nuevo } : img);
      setImagesList(nextImages);
      await window.electronAPI?.updateImageMetadata?.(nextImages);
      if (imageCategoryFilter === editandoCarpeta) setImageCategoryFilter(nuevo);
      mostrarAviso(`Carpeta renombrada a «${nuevo}».`);
    }
    setEditandoCarpeta(null);
    setRenombreCarpeta('');
  };

  const moverImagenACarpeta = async (img, nuevaCategoria) => {
    const cat = String(nuevaCategoria || 'General').trim() || 'General';
    if (window.electronAPI?.moveImageCategory) {
      const next = await window.electronAPI.moveImageCategory({ filename: img.filename, category: cat });
      if (Array.isArray(next)) {
        setImagesList(next);
        mostrarAviso(`Movido a carpeta «${cat}».`);
        return;
      }
    }
    const next = (imagesList || []).map((p) => (p.filename === img.filename ? { ...p, category: cat } : p));
    setImagesList(next);
    await window.electronAPI?.updateImageMetadata?.(next);
    mostrarAviso(`Movido a carpeta «${cat}».`);
  };

  const enviarAPapelera = async (img) => {
    if (window.electronAPI?.trashImage) {
      const next = await window.electronAPI.trashImage(img.filename);
      if (Array.isArray(next)) {
        setImagesList(next);
        if (selectedImage?.filename === img.filename) setSelectedImage(null);
        mostrarAviso(`«${cleanImageName(img.filename)}» movido a la Papelera (puedes restaurarlo).`);
        return;
      }
    }
    setImagesList(prev => prev.map(p => p.filename === img.filename ? { ...p, trashed: true } : p));
    if (selectedImage?.filename === img.filename) setSelectedImage(null);
    mostrarAviso(`«${cleanImageName(img.filename)}» movido a la Papelera.`);
  };

  const restaurarImagen = async (img) => {
    if (window.electronAPI?.restoreImage) {
      const next = await window.electronAPI.restoreImage(img.filename);
      if (Array.isArray(next)) {
        setImagesList(next);
        mostrarAviso(`«${cleanImageName(img.filename)}» restaurado a «${img.category || 'General'}».`);
        return;
      }
    }
    setImagesList(prev => prev.map(p => p.filename === img.filename ? { ...p, trashed: false } : p));
  };

  const eliminarImagenDefinitivo = async (img) => {
    if (!window.confirm(`¿Eliminar definitivamente «${cleanImageName(img.filename)}» del disco? Esta acción no se puede deshacer.`)) return;
    if (window.electronAPI?.deleteImage) {
      try {
        const next = await window.electronAPI.deleteImage(img.filename);
        if (Array.isArray(next)) {
          setImagesList(next);
        } else {
          setImagesList(prev => prev.filter(p => p.filename !== img.filename));
        }
      } catch (err) {
        console.error('Error eliminando imagen:', err);
        setImagesList(prev => prev.filter(p => p.filename !== img.filename));
      }
    } else {
      setImagesList(prev => prev.filter(p => p.filename !== img.filename));
    }
    if (selectedImage?.filename === img.filename) setSelectedImage(null);
    mostrarAviso('Archivo eliminado definitivamente.');
  };

  const vaciarPapelera = async () => {
    const count = (imagesList || []).filter((i) => i.trashed).length;
    if (!count) return;
    if (!window.confirm(`¿Vaciar la Papelera y eliminar definitivamente ${count} archivo(s) del disco?`)) return;
    if (window.electronAPI?.emptyImageTrash) {
      const next = await window.electronAPI.emptyImageTrash();
      if (Array.isArray(next)) {
        setImagesList(next);
        mostrarAviso(`Papelera vaciada (${count} archivo(s) liberados).`);
        return;
      }
    }
    setImagesList(prev => prev.filter(p => !p.trashed));
    mostrarAviso('Papelera vaciada.');
  };

  // Fondos sólidos: aplicar como fondo de letra o proyectar a pantalla completa
  const usarColorFondo = (c) => { setFondo(c.color); useStore.setState({ pieFoto: '' }); };
  const proyectarColor = (c) => useStore.setState({ fondo: c.color, showText: false, isBlackout: false, pieFoto: '' });

  // Persistencia de carpetas del usuario (localStorage + disco vía IPC)
  // Espera a que termine la carga inicial desde disco para nunca sobreescribir folders.json con []
  useEffect(() => {
    if (isBrowser) {
      try { window.localStorage.setItem('iclvd_folders', JSON.stringify(folders)); } catch (err) {}
    }
    if (foldersLoadedRef.current && window.electronAPI?.saveFolders) {
      window.electronAPI.saveFolders(folders).catch(() => {});
    }
  }, [folders]);

  // Carga las carpetas persistidas en disco (Electron) y las combina con las locales
  useEffect(() => {
    const api = window.electronAPI;
    if (!api || typeof api.listFolders !== 'function') {
      foldersLoadedRef.current = true;
      return;
    }
    api.listFolders().then((list) => {
      if (Array.isArray(list) && list.length) {
        const cleaned = list.filter((f) => f && f !== 'Papelería');
        setFolders(prev => Array.from(new Set([...(prev || []).filter((f) => f && f !== 'Papelería'), ...cleaned])));
      }
    }).catch(() => {}).finally(() => {
      foldersLoadedRef.current = true;
    });
  }, []);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: CARGA INICIAL (Ejecuta una sola vez)
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    async function initData() {
      try {
        // 1. Cargar datos persistidos del usuario
        const saved = await loadPersistedSongs();
        const persistedSongs = Array.isArray(saved?.songs) ? saved.songs : [];
        const persistedSongbooks = Array.isArray(saved?.songbooks) ? saved.songbooks : [];
        const deletedSigs = new Set(Array.isArray(saved?.deleted) ? saved.deleted : []);
        const hiddenBooks = new Set(Array.isArray(saved?.hidden) ? saved.hidden : []);
        setDeletedSongs(Array.from(deletedSigs));
        setHiddenSongbooks(Array.from(hiddenBooks));

        // 2. Cargar cancioneros desde archivos .js en src/
        let importedSongbooks = [];
        try { 
          importedSongbooks = await loadSongbooks() || []; 
          console.log('✓ Cancioneros cargados:', importedSongbooks.map(b => `${b.name} (${(b.songs||[]).length} canciones)`));
        } catch (e) { 
          console.warn('⚠️ Error cargando cancioneros:', e); 
        }

        // 3. Combinar himnarios base de la versión instalada con creaciones y correcciones locales del usuario
        const merged = mergeSongbooksWithUserChanges(importedSongbooks, saved);
        const filteredPersistedSongs = merged.songs;
        const mergedSongbooks = merged.songbooks;
        setDeletedSongs(merged.deleted);
        setHiddenSongbooks(merged.hidden);

        // 4. Actualizar estado conservando prioridad a los cambios locales de este equipo
        setSongs(filteredPersistedSongs);
        setSongbooks(mergedSongbooks);

        console.log('✓ Estado de canciones:');
        console.log('  Locales:', filteredPersistedSongs.length);
        console.log('  Himnarios:', mergedSongbooks.length);
        console.log('  Total canciones:', mergedSongbooks.reduce((sum, b) => sum + (b.songs||[]).length, 0));

        // 5. Seleccionar primera canción
        if (filteredPersistedSongs.length > 0) {
          setCancionSeleccionada(filteredPersistedSongs[0]);
        } else if (mergedSongbooks[0]?.songs?.length > 0) {
          setCancionSeleccionada(mergedSongbooks[0].songs[0]);
        }

        // 6. Cargar imágenes (disco en Electron, localStorage en navegador)
        const loadedImages = await loadImagesAsync();
        setImagesList(loadedImages);
        if (loadedImages.length > 0) {
          setSelectedImage(prev => prev ?? loadedImages[0]);
        }
      } catch (err) {
        console.error('❌ Error al inicializar:', err);
      }
    }
    initData();
  }, []);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: Debounce de búsqueda
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearchCanciones(searchCanciones), 180);
    return () => clearTimeout(handler);
  }, [searchCanciones]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearchBiblia(searchBiblia), 180);
    return () => clearTimeout(handler);
  }, [searchBiblia]);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: Reset versículos
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (pendingVerse != null) {
      setSelectedVerse(pendingVerse);
      setPendingVerse(null);
    } else {
      setSelectedVerse(1);
    }
  }, [selectedBook, selectedChapter]);

  useEffect(() => {
    if (activeTab !== 'biblias' || !selectedVerse) return;
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-verse-num="${selectedVerse}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => clearTimeout(t);
  }, [activeTab, selectedBook, selectedChapter, selectedVerse]);


  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: allSongs (TODAS las canciones disponibles)
  // ═══════════════════════════════════════════════════════════════════════
  // Catálogo completo de alabanzas (locales + himnarios) para mantener sincronizado el índice del Copiloto IA
  const fullSongsCatalog = useMemo(() => (
    deduplicarCanciones([
      ...(songs || []),
      ...((songbooks || []).flatMap(book => book.songs || []))
    ])
  ), [songs, songbooks]);

  const allSongs = useMemo(() => {
    if (selectedSongbook === 'Todas') {
      return fullSongsCatalog;
    }
    if (selectedSongbook === 'Local') {
      return songs || [];
    }
    const selected = (songbooks || []).find(book => book.name === selectedSongbook);
    return selected ? deduplicarCanciones(selected.songs || []) : [];
  }, [songs, songbooks, selectedSongbook, fullSongsCatalog]);

  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: Opciones de filtros (dinámicas)
  // ═══════════════════════════════════════════════════════════════════════
  const toneOptions = useMemo(() => {
    const setT = new Set();
    (allSongs || []).forEach(s => { if (s.tono) setT.add(s.tono); });
    return Array.from(setT).sort();
  }, [allSongs]);

  const styleOptions = useMemo(() => {
    const setS = new Set();
    (allSongs || []).forEach(s => {
      const g = generoDeCancion(s);
      if (g) setS.add(g);
    });
    return Array.from(setS).sort();
  }, [allSongs]);

  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: Letra de la canción seleccionada
  // ═══════════════════════════════════════════════════════════════════════
  const selectedSongLyrics = useMemo(() => {
    const active = cancionSeleccionada;
    if (!active) return '';

    // Intenta múltiples aliases de campos de letra
    const directLyrics = active.letra ?? active.le ?? active.Letra ?? active.texto ?? active.lyrics ?? active.letraOriginal;
    if (typeof directLyrics === 'string' && directLyrics.trim()) {
      return directLyrics.trim();
    }

    // Si hay estrofas parseadas, úsalas
    if (Array.isArray(active.estrofas) && active.estrofas.length > 0) {
      const stanzas = active.estrofas
        .map(item => typeof item === 'string' ? item.trim() : (typeof item.texto === 'string' ? item.texto.trim() : ''))
        .filter(Boolean);
      if (stanzas.length > 0) return stanzas.join('\n\n');
    }

    return '';
  }, [cancionSeleccionada]);

  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: Estrofas divididas (para mostrar tarjetas)
  // ═══════════════════════════════════════════════════════════════════════
  const selectedSongStanzas = useMemo(() => {
    const active = cancionSeleccionada;
    if (active) {
      const cleaned = extraerEstrofasDeCancion(active);
      if (cleaned.length > 0) return cleaned;
    }
    return parseLyricsToStanzas(selectedSongLyrics || '').map((s) => s.texto);
  }, [selectedSongLyrics, cancionSeleccionada]);

  const currentChapterVerses = useMemo(() => {
    const book = bibliaData.find(b => b.book === selectedBook);
    const chapter = book?.chapters?.find(c => c.chapter === selectedChapter);
    return chapter?.verses || [];
  }, [selectedBook, selectedChapter]);

  // Carga automática del capítulo en inglés cuando el modo bilingüe está activo
  useEffect(() => {
    let cancelled = false;
    if (!modoBilingue || !selectedBook || !selectedChapter) {
      setEnglishChapterVerses([]);
      return;
    }
    setLoadingEnglishChapter(true);
    fetchEnglishChapter(selectedBook, selectedChapter)
      .then((verses) => {
        if (!cancelled) setEnglishChapterVerses(Array.isArray(verses) ? verses : []);
      })
      .finally(() => {
        if (!cancelled) setLoadingEnglishChapter(false);
      });
    return () => { cancelled = true; };
  }, [modoBilingue, selectedBook, selectedChapter, englishBibleReady]);

  // Contexto independiente del Control Remoto para operar en segundo plano sin cambiar activeTab en la PC
  const [remoteMediaContext, setRemoteMediaContext] = useState(null);

  const selectedSongDetailedStanzas = useMemo(
    () => (cancionSeleccionada ? extraerEstrofasDetalladas(cancionSeleccionada) : []),
    [cancionSeleccionada]
  );

  // Proyecta una estrofa por índice: limpia acordes en proyector, conserva acordes y siguiente diapositiva en Stage/Atril
  const proyectarEstrofa = (song, index, { manual = true, fromRemote = false } = {}) => {
    const detailed = extraerEstrofasDetalladas(song);
    if (!detailed.length || index < 0 || index >= detailed.length) return;
    if (manual) markManualAction();
    if (manual && !fromRemote) setRemoteMediaContext(null);
    const current = detailed[index];
    const next = index + 1 < detailed.length ? detailed[index + 1] : null;
    enviarTexto(current.texto, song?.titulo || song?.ti || '', {
      etiquetaSeccion: current.tipo || `Estrofa ${index + 1}`,
      textoConAcordes: current.texto,
      tonoActual: song?.tono || '',
      siguienteTexto: next ? next.texto : '',
      siguienteEtiqueta: next ? next.tipo : '',
    });
  };

  // Proyecta un versículo (completo o por segmento ordenado) e informa el siguiente al Stage Display
  const proyectarVersiculo = async (book, chapter, verseNum, spanishText, partInfo = null, { fromRemote = false } = {}) => {
    markManualAction();
    if (!fromRemote) setRemoteMediaContext(null);
    const partSuffix = partInfo && partInfo.totalParts > 1 ? ` (${partInfo.partIdx + 1}/${partInfo.totalParts})` : '';
    const refEs = `${book} ${chapter}:${verseNum}${partSuffix}`;
    const nextVerseText =
      partInfo?.nextText ||
      (book === selectedBook && chapter === selectedChapter && currentChapterVerses[verseNum]
        ? currentChapterVerses[verseNum]
        : '');
    const nextVerseLabel = partInfo?.nextLabel || (nextVerseText ? `${book} ${chapter}:${verseNum + 1}` : '');

    if (!modoBilingue) {
      enviarTexto(spanishText, refEs, {
        etiquetaSeccion: 'BIBLIA',
        siguienteTexto: nextVerseText,
        siguienteEtiqueta: nextVerseLabel,
      });
      return;
    }
    const enBook = getEnglishBookName(book);
    const refEn = `${enBook} ${chapter}:${verseNum}${partSuffix}`;
    const alignEnglishPart = (fullEn) => {
      if (!fullEn || !partInfo || partInfo.totalParts <= 1) return fullEn;
      const parts = splitTextIntoNParts(fullEn, partInfo.totalParts);
      return parts[partInfo.partIdx] || fullEn;
    };

    const enSyncRaw =
      (book === selectedBook && chapter === selectedChapter && englishChapterVerses[verseNum - 1]) ||
      getEnglishVerseSync(book, chapter, verseNum);

    if (enSyncRaw) {
      enviarTexto(spanishText, refEs, {
        textoSecundario: alignEnglishPart(enSyncRaw),
        tituloSecundario: refEn,
        etiquetaSeccion: 'ES · EN',
        siguienteTexto: nextVerseText,
        siguienteEtiqueta: nextVerseLabel,
      });
      return;
    }

    // Proyecta de inmediato en español y actualiza con la traducción en inglés apenas llegue
    enviarTexto(spanishText, refEs, {
      etiquetaSeccion: 'ES · EN',
      siguienteTexto: nextVerseText,
      siguienteEtiqueta: nextVerseLabel,
    });
    const enAsyncRaw = await getEnglishVerseAsync(book, chapter, verseNum);
    if (enAsyncRaw) {
      enviarTexto(spanishText, refEs, {
        textoSecundario: alignEnglishPart(enAsyncRaw),
        tituloSecundario: refEn,
        etiquetaSeccion: 'ES · EN',
        siguienteTexto: nextVerseText,
        siguienteEtiqueta: nextVerseLabel,
      });
    }
  };

  const importarBibliaIngles = async () => {
    if (!window.electronAPI?.importEnglishBible) {
      mostrarAviso('La importación de Biblia offline requiere la app de escritorio.');
      return;
    }
    const res = await window.electronAPI.importEnglishBible();
    if (!res || res.canceled) return;
    if (res.error) {
      mostrarAviso(res.error);
      return;
    }
    const count = setOfflineEnglishBible(res.data);
    setEnglishBibleReady(count > 0);
    mostrarAviso(`Biblia en inglés cargada offline (${count} libros).`);
  };

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: SINCRONIZAR ESTADO HACIA CONTROL REMOTO WIFI Y ATRIL DE MÚSICOS
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (!remoteStatus.running || !window.electronAPI?.remote?.syncSongs) return;
    const compact = (fullSongsCatalog || []).map((s) => ({
      id: s.id,
      titulo: s.titulo || s.ti || '',
      autor: s.autor || '',
      tono: s.tono || '',
      himnario: s.himnario || s.source || '',
      preview: stripChords(extraerLetraCancion(s)).replace(/\s+/g, ' ').slice(0, 120),
    }));
    window.electronAPI.remote.syncSongs(compact);
  }, [remoteStatus.running, fullSongsCatalog]);

  useEffect(() => {
    if (!remoteStatus.running || !window.electronAPI?.remote?.syncState) return;
    let slides;
    let activeSlideIndex;

    if (remoteMediaContext?.mode === 'bible' && Array.isArray(remoteMediaContext.verses)) {
      slides = remoteMediaContext.verses.map((v, i) => ({
        tipo: `${remoteMediaContext.book} ${remoteMediaContext.chapter}:${i + 1}`,
        texto: v,
      }));
      activeSlideIndex = Math.max(-1, (Number(remoteMediaContext.verse) || 1) - 1);
    } else if (remoteMediaContext?.mode === 'song' && remoteMediaContext.song) {
      slides = extraerEstrofasDetalladas(remoteMediaContext.song);
      activeSlideIndex =
        typeof remoteMediaContext.slideIndex === 'number'
          ? remoteMediaContext.slideIndex
          : slides.findIndex((s) => s.texto === textoConAcordes || s.texto === texto);
    } else if (remoteMediaContext?.mode === 'custom' && Array.isArray(remoteMediaContext.slides)) {
      slides = remoteMediaContext.slides;
      activeSlideIndex = remoteMediaContext.slideIndex ?? 0;
    } else {
      slides =
        activeTab === 'biblias'
          ? currentChapterVerses.map((v, i) => ({
              tipo: `${selectedBook} ${selectedChapter}:${i + 1}`,
              texto: v,
            }))
          : selectedSongDetailedStanzas;

      activeSlideIndex =
        activeTab === 'biblias'
          ? Math.max(-1, selectedVerse - 1)
          : slides.findIndex((s) => s.texto === textoConAcordes || s.texto === texto);
    }

    const activeSongKey =
      remoteMediaContext?.mode === 'song'
        ? remoteMediaContext.song?.tono || ''
        : cancionSeleccionada?.tono || '';

    window.electronAPI.remote.syncState({
      texto,
      textoConAcordes,
      titulo,
      textoSecundario,
      tonoActual: tonoActual || activeSongKey,
      etiquetaSeccion,
      siguienteTexto,
      siguienteEtiqueta,
      isBlackout,
      showText,
      alertaEmergencia,
      slides,
      activeSlideIndex,
      setlist: (listaCulto || []).map(({ id, tipo, titulo: t, subtitulo, duracionMin, responsable, notas }) => ({
        id, tipo, titulo: t, subtitulo, duracionMin, responsable, notas,
      })),
      planServicio,
      stageTimer,
    });
  }, [
    remoteStatus.running, activeTab, texto, textoConAcordes, titulo, textoSecundario,
    tonoActual, etiquetaSeccion, siguienteTexto, siguienteEtiqueta, isBlackout, showText,
    alertaEmergencia, selectedSongDetailedStanzas, currentChapterVerses, selectedBook,
    selectedChapter, selectedVerse, cancionSeleccionada, listaCulto, planServicio, stageTimer,
    remoteMediaContext,
  ]);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: ATAJOS DE TECLADO GLOBALES EN VIVO (cabina)
  // No se activan mientras se escribe en inputs, textareas o selects.
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const handler = (e) => {
      const el = e.target;
      const tag = (el && el.tagName) || '';
      const esEditable =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
        (el && el.isContentEditable === true);
      if (esEditable) return; // no interferir al escribir
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const estrofas = activeTab === 'canciones' ? selectedSongStanzas : [];
      const indiceActivo = estrofas.indexOf(texto);

      switch (e.key) {
        case ' ':
        case 'ArrowDown': {
          if (activeTab === 'canciones' && estrofas.length > 0) {
            e.preventDefault();
            const siguiente = indiceActivo === -1 ? 0 : Math.min(indiceActivo + 1, estrofas.length - 1);
            if (siguiente !== indiceActivo) {
              proyectarEstrofa(cancionSeleccionada, siguiente);
            }
          } else if (activeTab === 'biblias' && currentChapterVerses.length > 0) {
            e.preventDefault();
            const nextV = Math.min(selectedVerse + 1, currentChapterVerses.length);
            setSelectedVerse(nextV);
            proyectarVersiculo(selectedBook, selectedChapter, nextV, currentChapterVerses[nextV - 1]);
          }
          break;
        }
        case 'ArrowUp': {
          if (activeTab === 'canciones' && estrofas.length > 0 && indiceActivo !== -1) {
            e.preventDefault();
            const anterior = Math.max(indiceActivo - 1, 0);
            if (anterior !== indiceActivo) {
              proyectarEstrofa(cancionSeleccionada, anterior);
            }
          } else if (activeTab === 'biblias' && currentChapterVerses.length > 0) {
            e.preventDefault();
            const prevV = Math.max(selectedVerse - 1, 1);
            setSelectedVerse(prevV);
            proyectarVersiculo(selectedBook, selectedChapter, prevV, currentChapterVerses[prevV - 1]);
          }
          break;
        }
        case 'b':
        case 'B':
          markManualAction();
          toggleBlackout();
          break;
        case 'c':
        case 'C':
          markManualAction();
          toggleText();
          break;
        case 'Escape':
          if (texto || textoSecundario) {
            markManualAction();
            setEstado({ texto: '', titulo: '', textoSecundario: '', tituloSecundario: '', textoConAcordes: '' });
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeTab, selectedSongStanzas, texto, textoSecundario, cancionSeleccionada, enviarTexto, toggleBlackout, toggleText, setEstado, selectedBook, selectedChapter, selectedVerse, currentChapterVerses, modoBilingue, englishChapterVerses]);

  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: Biblia
  // ═══════════════════════════════════════════════════════════════════════
  const activeImages = useMemo(
    () => (imagesList || []).filter((img) => !img.trashed),
    [imagesList]
  );

  const trashedImages = useMemo(
    () => (imagesList || []).filter((img) => img.trashed),
    [imagesList]
  );

  const carpetas = useMemo(() => {
    const cats = new Set(['General']);
    for (const f of (folders || [])) {
      if (f && f !== 'Papelería' && f !== 'Todas' && f !== '🎨 Fondos Sólidos' && f !== '🗑️ Papelera') {
        cats.add(f);
      }
    }
    for (const img of activeImages) {
      const c = img.category && img.category !== 'Papelería' ? img.category : 'General';
      cats.add(c);
    }
    const sorted = Array.from(cats).sort((a, b) => {
      if (a === 'General') return -1;
      if (b === 'General') return 1;
      return a.localeCompare(b, 'es');
    });
    return ['Todas', ...sorted];
  }, [folders, activeImages]);

  const userFolderNames = useMemo(
    () => carpetas.filter((c) => c !== 'Todas' && c !== '🎨 Fondos Sólidos' && c !== '⭐ Favoritos' && c !== '🎬 Videos'),
    [carpetas]
  );

  const conteoPorCarpeta = useMemo(() => {
    const map = {};
    for (const img of activeImages) {
      const c = img.category && img.category !== 'Papelería' ? img.category : 'General';
      map[c] = (map[c] || 0) + 1;
    }
    return map;
  }, [activeImages]);

  const filteredImages = useMemo(() => {
    if (imageCategoryFilter === '🗑️ Papelera') {
      let trashItems = trashedImages;
      if (imageSearchTerm.trim()) {
        const term = normalizeText(imageSearchTerm);
        trashItems = trashItems.filter((img) => normalizeText(img.filename).includes(term));
      }
      return trashItems;
    }
    let items = activeImages;
    if (imageCategoryFilter === '⭐ Favoritos') {
      const favSet = new Set(favoritosMedia || []);
      items = items.filter((img) => favSet.has(img.filename));
    } else if (imageCategoryFilter === '🎬 Videos') {
      items = items.filter((img) => img.kind === 'video' || isVideoFilename(img.filename));
    } else if (imageCategoryFilter && imageCategoryFilter !== 'Todas') {
      items = items.filter((img) => (img.category && img.category !== 'Papelería' ? img.category : 'General') === imageCategoryFilter);
    }
    if (imageSearchTerm.trim()) {
      const term = normalizeText(imageSearchTerm);
      items = items.filter(
        (img) =>
          normalizeText(img.filename).includes(term) ||
          normalizeText(img.category).includes(term)
      );
    }
    return items;
  }, [activeImages, trashedImages, imageCategoryFilter, imageSearchTerm, favoritosMedia]);

  const oldTestamentBooks = useMemo(() => bibliaData.filter(b => !ntBooks.has(b.book)), []);
  const newTestamentBooks = useMemo(() => bibliaData.filter(b => ntBooks.has(b.book)), []);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: Build search index cuando allSongs cambia
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    try {
      buildSongsIndex(allSongs || []);
    } catch (err) {
      console.error('Error building search index:', err);
    }
  }, [allSongs]);

  useEffect(() => {
    try {
      buildBibleIndex(bibliaData || []);
    } catch (err) {
      console.error('Error building bible index:', err);
    }
  }, []);

  // ═══════════════════════════════════════════════════════════════════════
  // EFECTO: Debug - log cuando songbooks cambia
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    try {
      console.log('🎵 Songbooks:', JSON.stringify((songbooks || []).map(b => ({ name: b.name, count: (b.songs||[]).length })), null, 2));
    } catch (e) {}
  }, [songbooks]);

  // ═══════════════════════════════════════════════════════════════════════
  // LÓGICA DERIVADA: Filtrado de canciones (tabla izquierda)
  // ═══════════════════════════════════════════════════════════════════════
  const filteredList = useMemo(() => {
    const term = normalizeText(activeTab === 'canciones' ? debouncedSearchCanciones : debouncedSearchBiblia);
    
    if (!term || term.length < 2) {
      let baseItems = activeTab === 'canciones' ? allSongs : bibliaData;
      
      if (activeTab === 'canciones' && baseItems.length > 0) {
        let filtered = baseItems;
        if (selectedTone) {
          filtered = filtered.filter(s => (s.tono || '').toLowerCase() === selectedTone.toLowerCase());
        }
        if (selectedStyle) {
          filtered = filtered.filter(s => generoDeCancion(s).toLowerCase() === selectedStyle.toLowerCase());
        }
        return { items: ordenarCanciones(filtered), isSearch: false };
      }
      
      return { items: baseItems, isSearch: false };
    }

    if (activeTab === 'canciones') {
      const termBusqueda = normalizarBusqueda(term);

      // Relevancia por capas: GRUPO 1 = título, GRUPO 2 = autor/contenido de estrofas
      const coincidenciasTitulo = [];
      const coincidenciasEstrofas = [];

      for (const s of allSongs || []) {
        const titulo = normalizarBusqueda(s.titulo || s.ti || '');
        const autor = normalizarBusqueda(s.autor || '');
        const letra = normalizarBusqueda(
          Array.isArray(s.estrofas) ? s.estrofas.map(e => (e?.texto || e || '')).join(' ') : (s.letra || s.le || '')
        );

        if (titulo.includes(termBusqueda)) {
          coincidenciasTitulo.push(s);
        } else if (autor.includes(termBusqueda) || letra.includes(termBusqueda)) {
          coincidenciasEstrofas.push(s);
        }
      }

      let filtered = [...coincidenciasTitulo, ...coincidenciasEstrofas];
      
      if (selectedTone) {
        filtered = filtered.filter(s => (s.tono || '').toLowerCase() === selectedTone.toLowerCase());
      }
      if (selectedStyle) {
        filtered = filtered.filter(s => generoDeCancion(s).toLowerCase() === selectedStyle.toLowerCase());
      }
      
      return { items: ordenarCanciones(filtered), isSearch: true };
    }

    if (activeTab === 'biblias') {
      try {
        const palabras = term.split(/\s+/).filter(Boolean);

        // 1) Coincidencia EXACTA de la frase (prioridad), en orden canónico AT→NT
        const exactos = [];
        if (palabras.length >= 2) {
          for (const book of bibliaData) {
            for (const chap of book.chapters || []) {
              (chap.verses || []).forEach((vText, idx) => {
                if (normalizeText(vText).includes(term)) {
                  exactos.push({ libro: book.book, capitulo: chap.chapter, numero: idx + 1, texto: vText });
                }
              });
            }
          }
        }

        // 2) Coincidencias difusas (Fuse) para el resto
        const res = suggestBible(term, 200) || [];

        // Combinar: exactos primero, luego difusos sin duplicados
        const vistos = new Set();
        const resultado = [];
        for (const e of exactos) {
          const k = `${e.libro}|${e.capitulo}|${e.numero}`;
          if (!vistos.has(k)) { vistos.add(k); resultado.push(e); }
        }
        for (const r of res) {
          const k = `${r.libro}|${r.capitulo}|${r.numero}`;
          if (!vistos.has(k)) { vistos.add(k); resultado.push(r); }
        }

        return { items: resultado.slice(0, 300), isSearch: true };
      } catch (err) {
        console.error('Bible search error', err);
        return { items: [], isSearch: true };
      }
    }

    return { items: [], isSearch: true };
  }, [debouncedSearchCanciones, debouncedSearchBiblia, activeTab, allSongs, selectedTone, selectedStyle]);

  // Reinicia el conteo visible al cambiar filtros, búsqueda o pestaña
  useEffect(() => {
    setVisibleCount(80);
  }, [activeTab, selectedSongbook, selectedTone, selectedStyle, debouncedSearchCanciones]);

  // Scroll infinito simple: carga más filas al acercarse al final
  const handleSongsScroll = () => {
    const el = songsScrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) {
      setVisibleCount((c) => Math.min(c + 80, filteredList.items?.length || c));
    }
  };

  // ═══════════════════════════════════════════════════════════════════════
  // HANDLERS: Operaciones de canciones
  // ═══════════════════════════════════════════════════════════════════════
  const handleEditClick = (song) => {
    const localIndex = (songs || []).findIndex(s => s.titulo === song.titulo && s.id === song.id);
    const book = song.songbook ? (songbooks || []).find(book => book.name === song.songbook) : null;
    const bookIndex = book ? book.songs.findIndex(s => s.id === song.id) : -1;
    const index = localIndex !== -1 ? localIndex : bookIndex;
    const editingTarget = localIndex !== -1 ? 'Local' : song.songbook || 'Local';
    
    setEditingSongIndex(index !== -1 ? index : null);
    setEditingSongId(song.id || null);
    setEditingSongBook(editingTarget);
    setFormDestination(editingTarget);
    setSongTitle(song.titulo || song.ti || '');
    setSongAuthor(song.autor || '');
    setSelectedCategory(song.categoria || song.estilo || 'Otros');
    setSongNote(song.tono || '');
    setSongLyrics(song.estrofas?.map(e => e.texto || e).join('\n\n') || song.le || song.letra || '');
    document.getElementById('form-nueva-cancion')?.scrollIntoView({ behavior: 'smooth' });
    setShowForm(true);
  };

  const handleDeleteSong = (song) => {
    const label = song.titulo || song.ti || song.id || 'esta canción';
    if (!window.confirm(`¿Eliminar "${label}" permanentemente?`)) return;

    const sig = songSignature(song);
    const esImportada = song.source === 'imported';

    let updatedSongs = songs;
    let updatedSongbooks = songbooks;
    let updatedDeleted = deletedSongs;

    if (song.songbook) {
      updatedSongbooks = (songbooks || []).map(book =>
        book.name === song.songbook
          ? { ...book, songs: (book.songs || []).filter(s => songSignature(s) !== sig) }
          : book
      );
      setSongbooks(updatedSongbooks);
    } else {
      updatedSongs = (songs || []).filter(s => songSignature(s) !== sig);
      setSongs(updatedSongs);
    }

    // Si era una canción importada, registrar su firma como "tumba" para que no reaparezca al reiniciar
    if (esImportada) {
      updatedDeleted = Array.from(new Set([...(deletedSongs || []), sig]));
      setDeletedSongs(updatedDeleted);
    }

    persistSongs(updatedSongs, updatedSongbooks, updatedDeleted, hiddenSongbooks);

    if (cancionSeleccionada && songSignature(cancionSeleccionada) === sig) {
      setCancionSeleccionada(null);
    }
  };

  // Abre el modal para crear un nuevo himnario vacío
  const crearHimnario = () => {
    setNuevoHimnarioNombre('');
    setShowHimnarioModal(true);
  };

  // Confirma la creación del himnario (validación + alta en el store)
  const confirmarCrearHimnario = () => {
    const nombre = (nuevoHimnarioNombre || '').trim();
    if (!nombre) return;
    if (nombre === 'Local' || nombre === 'Todas' || (songbooks || []).some(b => normalizarNombreHimnario(b.name) === normalizarNombreHimnario(nombre))) {
      window.alert('Ya existe un himnario con ese nombre.');
      return;
    }
    const nuevo = { name: nombre, songs: [], userCreated: true };
    const updated = [...(songbooks || []), nuevo];
    setSongbooks(updated);
    persistSongs(songs, updated, deletedSongs, hiddenSongbooks);
    setSelectedSongbook(nombre);
    setShowHimnarioModal(false);
    setNuevoHimnarioNombre('');
  };

  // Elimina un himnario: reasigna sus canciones de usuario a "Local" y oculta las importadas
  const eliminarHimnario = (nombre) => {
    if (!nombre || nombre === 'Todas' || nombre === 'Local') return;
    const book = (songbooks || []).find(b => b.name === nombre);
    if (!book) return;
    if (book.esNativo) return; // los himnarios nativos del sistema no se pueden eliminar
    const userSongs = (book.songs || []).filter(s => s.source !== 'imported');
    const importedCount = (book.songs || []).length - userSongs.length;
    const detalle = [
      userSongs.length > 0 ? `${userSongs.length} canciones tuyas se reasignarán a "Local".` : '',
      importedCount > 0 ? `${importedCount} canciones importadas quedarán ocultas.` : '',
    ].filter(Boolean).join('\n');
    if (!window.confirm(`¿Eliminar el himnario «${nombre}»?\n${detalle}`)) return;

    // Reasignar canciones del usuario a "Local"
    let updatedSongs = songs || [];
    if (userSongs.length > 0) {
      const localIds = new Set(updatedSongs.map(s => s.id));
      const moved = userSongs
        .filter(s => !localIds.has(s.id))
        .map(s => ({ ...s, songbook: undefined })); // quitar vínculo con el himnario eliminado
      updatedSongs = [...moved, ...updatedSongs];
      setSongs(updatedSongs);
    }

    // Si era un himnario importado, marcarlo como oculto para que no reaparezca
    let updatedHidden = hiddenSongbooks;
    if (!book.userCreated) {
      updatedHidden = Array.from(new Set([...(hiddenSongbooks || []), nombre]));
      setHiddenSongbooks(updatedHidden);
    }

    const updated = (songbooks || []).filter(b => b.name !== nombre);
    setSongbooks(updated);
    persistSongs(updatedSongs, updated, deletedSongs, updatedHidden);

    if (selectedSongbook === nombre) setSelectedSongbook('Todas');
  };

  const saveSong = () => {
    const titulo = songTitle.trim();
    const lyrics = songLyrics.trim();
    if (!titulo || !lyrics) return;

    const estrofas = parseLyricsToStanzas(lyrics);
    if (estrofas.length === 0) return;
    
    const target = editingSongIndex !== null ? editingSongBook : (formDestination || (selectedSongbook !== 'Todas' ? selectedSongbook : 'Local'));
    
    const nuevaCancion = {
      titulo,
      autor: songAuthor.trim() || 'Anónimo',
      categoria: selectedCategory || 'Otros',
      tono: songNote.trim(),
      id: editingSongId || `${target}-${Date.now()}-${titulo.replace(/\s+/g, '-').toLowerCase()}`,
      source: 'local',
      songbook: target === 'Local' ? undefined : target,
      estrofas
    };
    
    let savedSongObj = nuevaCancion;
    if (editingSongIndex !== null) {
      if (editingSongBook === 'Local') {
        const updatedSongs = (songs || []).map((s, i) => {
          if (i !== editingSongIndex) return s;
          savedSongObj = { ...s, ...nuevaCancion, originalSig: s.originalSig || songSignature(s) };
          return savedSongObj;
        });
        setSongs(updatedSongs);
        persistSongs(updatedSongs, songbooks, deletedSongs, hiddenSongbooks);
      } else {
        const updatedSongbooks = (songbooks || []).map(book => {
          if (book.name !== editingSongBook) return book;
          return {
            ...book,
            songs: (book.songs || []).map((s, i) => {
              if (i !== editingSongIndex) return s;
              savedSongObj = { ...s, ...nuevaCancion, originalSig: s.originalSig || songSignature(s) };
              return savedSongObj;
            })
          };
        });
        setSongbooks(updatedSongbooks);
        persistSongs(songs, updatedSongbooks, deletedSongs, hiddenSongbooks);
      }
    } else if (target === 'Local') {
      const updatedSongs = [nuevaCancion, ...(songs || [])];
      setSongs(updatedSongs);
      persistSongs(updatedSongs, songbooks, deletedSongs, hiddenSongbooks);
    } else {
      const updatedSongbooks = (songbooks || []).map(book => {
        if (book.name !== target) return book;
        return { ...book, songs: [nuevaCancion, ...(book.songs || [])] };
      });
      setSongbooks(updatedSongbooks);
      persistSongs(songs, updatedSongbooks, deletedSongs, hiddenSongbooks);
    }

    // Sincronización inmediata en pantalla: actualiza la alabanza seleccionada al instante sin cambiar y volver
    setCancionSeleccionada(savedSongObj);
    
    setSongTitle('');
    setSongAuthor('');
    setSongLyrics('');
    setEditingSongIndex(null);
    setEditingSongBook('Local');
    setEditingSongId(null);
    setFormDestination('Local');
    setShowForm(false);
  };

  // ═══════════════════════════════════════════════════════════════════════
  // LISTA DE CULTO: agregar la selección actual y activar un ítem (click-to-load)
  // ═══════════════════════════════════════════════════════════════════════
  const agregarSeleccionActualALista = () => {
    if (activeTab === 'canciones' && cancionSeleccionada) {
      const titulo = cancionSeleccionada?.titulo || cancionSeleccionada?.ti || '(sin título)';
      agregarAListaCulto({
        tipo: 'alabanza',
        titulo,
        subtitulo: cancionSeleccionada?.autor || 'Alabanza',
        data: { cancion: cancionSeleccionada },
      });
    } else if (activeTab === 'biblias') {
      const versiculo = currentChapterVerses?.[selectedVerse - 1] || '';
      agregarAListaCulto({
        tipo: 'biblia',
        titulo: `${selectedBook} ${selectedChapter}:${selectedVerse}`,
        subtitulo: versiculo,
        data: { libro: selectedBook, capitulo: selectedChapter, versiculo: selectedVerse, texto: versiculo },
      });
    }
  };

  const activarItemListaCulto = (item, { background = false } = {}) => {
    if (!item) return;
    markManualAction();
    if (item.tipo === 'alabanza' && item.data?.cancion) {
      if (background) {
        setRemoteMediaContext({ mode: 'song', song: item.data.cancion, slideIndex: 0 });
        proyectarEstrofa(item.data.cancion, 0, { manual: true, fromRemote: true });
      } else {
        setCancionSeleccionada(item.data.cancion);
        setShowForm(false);
        setActiveTab('canciones');
        proyectarEstrofa(item.data.cancion, 0);
      }
    } else if (item.tipo === 'biblia' && (item.data || item.book)) {
      const libro = item.data?.libro || item.book;
      const cap = Number(item.data?.capitulo || item.chapter) || 1;
      const ver = Number(item.data?.versiculo || item.verse) || 1;
      const chapterVerses =
        bibliaData.find((b) => b.book === libro)?.chapters?.find((c) => c.chapter === cap)?.verses || [];
      const txt = item.data?.texto || item.texto || chapterVerses[ver - 1] || '';
      if (background) {
        setRemoteMediaContext({ mode: 'bible', book: libro, chapter: cap, verse: ver, verses: chapterVerses });
        if (txt) {
          const nextTxt = chapterVerses[ver] || '';
          proyectarVersiculo(
            libro,
            cap,
            ver,
            txt,
            { nextText: nextTxt, nextLabel: nextTxt ? `${libro} ${cap}:${ver + 1}` : '' },
            { fromRemote: true }
          );
        }
      } else {
        setActiveTab('biblias');
        if (libro) setSelectedBook(libro);
        setSelectedChapter(cap);
        setSelectedVerse(ver);
        if (txt) {
          proyectarVersiculo(libro, cap, ver, txt);
        }
      }
    } else if (item.tipo === 'mensaje' && (item.data?.texto || item.texto)) {
      const msgText = item.data?.texto || item.texto;
      const msgTitle = item.data?.tituloProyectado || item.titulo;
      if (background) {
        setRemoteMediaContext({
          mode: 'custom',
          slides: [{ tipo: msgTitle || 'MENSAJE', texto: msgText }],
          slideIndex: 0,
        });
      } else {
        setActiveTab('mensajes');
      }
      enviarTexto(msgText, msgTitle, { etiquetaSeccion: 'MENSAJE' });
    } else if (item.tipo === 'evento') {
      const evtText = item.texto || item.titulo;
      const evtTitle = item.texto ? item.titulo : (item.responsable || planServicio?.nombreServicio || '');
      if (background) {
        setRemoteMediaContext({
          mode: 'custom',
          slides: [{ tipo: evtTitle || 'SERVICIO', texto: evtText }],
          slideIndex: 0,
        });
      }
      enviarTexto(evtText, evtTitle, { etiquetaSeccion: 'SERVICIO' });
    }
  };

  // Handler de comandos recibidos desde Celular / Tablet / Portal del Pastor (Control Remoto WiFi en segundo plano)
  const remoteCmdHandlerRef = useRef(null);
  remoteCmdHandlerRef.current = ({ action, payload } = {}) => {
    if (action === 'toggle-blackout') {
      markManualAction();
      toggleBlackout();
    } else if (action === 'toggle-text') {
      markManualAction();
      toggleText();
    } else if (action === 'clear') {
      markManualAction();
      setEstado({ texto: '', titulo: '', textoSecundario: '', tituloSecundario: '', textoConAcordes: '' });
    } else if (action === 'alert-show' && payload?.texto) {
      setAlertaEmergencia({ visible: true, texto: String(payload.texto) });
    } else if (action === 'alert-hide') {
      setAlertaEmergencia({ visible: false, texto: '' });
    } else if (action === 'select-setlist') {
      markManualAction();
      const target =
        (payload?.id && listaCulto.find((it) => it.id === payload.id)) ||
        (typeof payload?.index === 'number' ? listaCulto[payload.index] : null);
      if (target) activarItemListaCulto(target, { background: true });
    } else if (action === 'add-to-setlist' && payload && typeof payload === 'object') {
      const matchedSong =
        payload.tipo === 'alabanza'
          ? (fullSongsCatalog || []).find(
              (s) =>
                (payload.songId != null && String(s.id) === String(payload.songId)) ||
                (payload.titulo && normalizarBusqueda(s.titulo) === normalizarBusqueda(payload.titulo))
            )
          : null;
      agregarAListaCulto({
        tipo: payload.tipo || 'evento',
        titulo: String(payload.titulo || matchedSong?.titulo || 'Nota del Pastor'),
        subtitulo: String(payload.subtitulo || (matchedSong ? matchedSong.autor || 'Alabanza (Remoto)' : 'Agregado desde Portal del Pastor')),
        responsable: String(payload.responsable || 'Pastor'),
        notas: String(payload.notas || ''),
        duracionMin: Number(payload.duracionMin) || (payload.tipo === 'mensaje' ? 35 : 5),
        texto: payload.texto || '',
        book: payload.book || '',
        chapter: payload.chapter || null,
        verse: payload.verse || null,
        data: matchedSong
          ? { cancion: matchedSong }
          : payload.texto
            ? {
                libro: payload.book,
                capitulo: payload.chapter,
                versiculo: payload.verse,
                texto: payload.texto,
                tituloProyectado: payload.titulo,
              }
            : undefined,
      });
      mostrarAviso(`📋 Agregado a Lista de Culto: ${payload.titulo || matchedSong?.titulo || 'Nuevo elemento'}`);
    } else if (action === 'remote-select-song' && payload) {
      const matched = (fullSongsCatalog || []).find(
        (s) =>
          (payload.id != null && String(s.id) === String(payload.id)) ||
          (payload.titulo && normalizarBusqueda(s.titulo) === normalizarBusqueda(payload.titulo))
      );
      if (matched) {
        markManualAction();
        setRemoteMediaContext({ mode: 'song', song: matched, slideIndex: 0 });
        if (payload.project !== false) {
          proyectarEstrofa(matched, 0, { manual: true, fromRemote: true });
          mostrarAviso(`🎵 Remoto proyectó en 2° plano: ${matched.titulo}`);
        } else {
          mostrarAviso(`🎵 Remoto preparó: ${matched.titulo}`);
        }
      }
    } else if (action === 'remote-project-bible' && payload?.book) {
      const book = String(payload.book);
      const chapter = Number(payload.chapter) || 1;
      const verse = Number(payload.verse) || 1;
      const resolvedBook = bibliaData.find((b) => b.book === book);
      const chapterVerses = resolvedBook?.chapters?.find((c) => c.chapter === chapter)?.verses || [];
      const resolvedText =
        String(payload.text || '').trim() ||
        chapterVerses[verse - 1] ||
        '';
      if (resolvedText) {
        markManualAction();
        setRemoteMediaContext({ mode: 'bible', book, chapter, verse, verses: chapterVerses });
        const nextTxt = chapterVerses[verse] || '';
        proyectarVersiculo(
          book,
          chapter,
          verse,
          resolvedText,
          { nextText: nextTxt, nextLabel: nextTxt ? `${book} ${chapter}:${verse + 1}` : '' },
          { fromRemote: true }
        );
        mostrarAviso(`📖 Remoto proyectó en 2° plano: ${book} ${chapter}:${verse}`);
      }
    } else if (action === 'pastor-project' && payload?.texto) {
      markManualAction();
      const noteText = String(payload.texto);
      const noteTitle = String(payload.titulo || '');
      const noteTag = String(payload.etiquetaSeccion || 'PASTOR');
      setRemoteMediaContext({
        mode: 'custom',
        slides: [{ tipo: noteTitle || noteTag, texto: noteText }],
        slideIndex: 0,
      });
      enviarTexto(noteText, noteTitle, {
        etiquetaSeccion: noteTag,
      });
      mostrarAviso(`📖 Proyectado desde Portal del Pastor: ${noteTitle}`);
    } else if (action === 'select-slide' && typeof payload?.index === 'number') {
      markManualAction();
      if (remoteMediaContext?.mode === 'bible' && remoteMediaContext.verses?.[payload.index]) {
        const vNum = payload.index + 1;
        const verses = remoteMediaContext.verses;
        const nextTxt = verses[vNum] || '';
        setRemoteMediaContext({ ...remoteMediaContext, verse: vNum });
        proyectarVersiculo(
          remoteMediaContext.book,
          remoteMediaContext.chapter,
          vNum,
          verses[payload.index],
          { nextText: nextTxt, nextLabel: nextTxt ? `${remoteMediaContext.book} ${remoteMediaContext.chapter}:${vNum + 1}` : '' },
          { fromRemote: true }
        );
      } else if (remoteMediaContext?.mode === 'song' && remoteMediaContext.song) {
        const detailed = extraerEstrofasDetalladas(remoteMediaContext.song);
        if (payload.index >= 0 && payload.index < detailed.length) {
          setRemoteMediaContext({ ...remoteMediaContext, slideIndex: payload.index });
          proyectarEstrofa(remoteMediaContext.song, payload.index, { manual: true, fromRemote: true });
        }
      } else if (activeTab === 'biblias' && currentChapterVerses[payload.index]) {
        const vNum = payload.index + 1;
        const nextTxt = currentChapterVerses[vNum] || '';
        setRemoteMediaContext({
          mode: 'bible',
          book: selectedBook,
          chapter: selectedChapter,
          verse: vNum,
          verses: currentChapterVerses,
        });
        proyectarVersiculo(
          selectedBook,
          selectedChapter,
          vNum,
          currentChapterVerses[payload.index],
          { nextText: nextTxt, nextLabel: nextTxt ? `${selectedBook} ${selectedChapter}:${vNum + 1}` : '' },
          { fromRemote: true }
        );
      } else if (cancionSeleccionada) {
        setRemoteMediaContext({ mode: 'song', song: cancionSeleccionada, slideIndex: payload.index });
        proyectarEstrofa(cancionSeleccionada, payload.index, { manual: true, fromRemote: true });
      }
    } else if (action === 'next' || action === 'prev') {
      markManualAction();
      const delta = action === 'next' ? 1 : -1;
      if (remoteMediaContext?.mode === 'bible' && remoteMediaContext.verses?.length > 0) {
        const verses = remoteMediaContext.verses;
        const nextV = Math.max(1, Math.min(verses.length, (Number(remoteMediaContext.verse) || 1) + delta));
        const nextTxt = verses[nextV] || '';
        setRemoteMediaContext({ ...remoteMediaContext, verse: nextV });
        proyectarVersiculo(
          remoteMediaContext.book,
          remoteMediaContext.chapter,
          nextV,
          verses[nextV - 1],
          { nextText: nextTxt, nextLabel: nextTxt ? `${remoteMediaContext.book} ${remoteMediaContext.chapter}:${nextV + 1}` : '' },
          { fromRemote: true }
        );
      } else if (remoteMediaContext?.mode === 'song' && remoteMediaContext.song) {
        const detailed = extraerEstrofasDetalladas(remoteMediaContext.song);
        if (detailed.length > 0) {
          const curIdx =
            typeof remoteMediaContext.slideIndex === 'number'
              ? remoteMediaContext.slideIndex
              : detailed.findIndex((s) => s.texto === textoConAcordes || s.texto === texto);
          const nextIdx =
            curIdx === -1
              ? (delta > 0 ? 0 : detailed.length - 1)
              : Math.max(0, Math.min(detailed.length - 1, curIdx + delta));
          setRemoteMediaContext({ ...remoteMediaContext, slideIndex: nextIdx });
          proyectarEstrofa(remoteMediaContext.song, nextIdx, { manual: true, fromRemote: true });
        }
      } else if (activeTab === 'biblias' && currentChapterVerses.length > 0) {
        const nextV = Math.max(1, Math.min(currentChapterVerses.length, selectedVerse + delta));
        const nextTxt = currentChapterVerses[nextV] || '';
        setRemoteMediaContext({
          mode: 'bible',
          book: selectedBook,
          chapter: selectedChapter,
          verse: nextV,
          verses: currentChapterVerses,
        });
        proyectarVersiculo(
          selectedBook,
          selectedChapter,
          nextV,
          currentChapterVerses[nextV - 1],
          { nextText: nextTxt, nextLabel: nextTxt ? `${selectedBook} ${selectedChapter}:${nextV + 1}` : '' },
          { fromRemote: true }
        );
      } else if (cancionSeleccionada && selectedSongDetailedStanzas.length > 0) {
        const idx = selectedSongDetailedStanzas.findIndex((s) => s.texto === textoConAcordes || s.texto === texto);
        const nextIdx =
          idx === -1
            ? (delta > 0 ? 0 : selectedSongDetailedStanzas.length - 1)
            : Math.max(0, Math.min(selectedSongDetailedStanzas.length - 1, idx + delta));
        setRemoteMediaContext({ mode: 'song', song: cancionSeleccionada, slideIndex: nextIdx });
        proyectarEstrofa(cancionSeleccionada, nextIdx, { manual: true, fromRemote: true });
      }
    } else if (action === 'timer-start') {
      const base = stageTimer.remainingSec > 0 ? stageTimer.remainingSec : stageTimer.durationSec;
      setStageTimer({ running: true, remainingSec: base, endsAt: Date.now() + base * 1000 });
    } else if (action === 'timer-pause') {
      const rem = stageTimer.endsAt ? Math.max(0, Math.round((stageTimer.endsAt - Date.now()) / 1000)) : stageTimer.remainingSec;
      setStageTimer({ running: false, remainingSec: rem, endsAt: null });
    } else if (action === 'timer-reset') {
      setStageTimer({ running: false, remainingSec: stageTimer.durationSec, endsAt: null });
    }
  };

  useEffect(() => {
    const api = window.electronAPI?.remote;
    if (!api?.onCommand) return;
    const off = api.onCommand((cmd) => remoteCmdHandlerRef.current?.(cmd));
    return () => { if (off) off(); };
  }, []);

  // Abre o cierra el proyector (soporta multipantalla HDMI, modo PiP compacto en 1 pantalla y modo Web)
  const toggleAbrirProyector = async (allowWindowed = false) => {
    if (window.electronAPI?.openProjector) {
      if (proyectorAbierto) {
        await window.electronAPI.closeProjector?.();
        return;
      }
      const winMode = modoVentanaProyector || 'pip';
      const res = await window.electronAPI.openProjector({
        displayId: selectedDisplayId || null,
        allowWindowed,
        windowMode: winMode,
      });
      if (res && res.noExternal && !allowWindowed) {
        const resWin = await window.electronAPI.openProjector({
          displayId: null,
          allowWindowed: true,
          windowMode: winMode,
        });
        if (resWin && resWin.error) mostrarAviso(resWin.error);
        else mostrarAviso(
          winMode === 'pip'
            ? 'Sin HDMI externo: proyector abierto en Mini PiP (doble clic o F11 para pantalla completa).'
            : 'Sin HDMI externo: proyector abierto en ventana previa (F11 para pantalla completa).'
        );
      } else if (res && res.error) {
        mostrarAviso(res.error);
      }
    } else {
      const url = `${window.location.origin}${window.location.pathname}#/projector`;
      window.open(url, 'vision-iclvd-projector', 'width=1280,height=720');
      mostrarAviso('Proyector web abierto en nueva ventana (sincronizado en vivo).');
    }
  };

  return (
    <ServiceRecorderProvider onNotify={mostrarAviso}>
    <div className="w-screen h-screen overflow-hidden bg-[#070a0f]">
    <div
      style={effectiveUiScale !== 1 ? { zoom: effectiveUiScale } : undefined}
      className="w-full h-full overflow-hidden flex bg-[#070a0f] text-zinc-100 font-sans select-none relative border border-white/[0.06]"
    >
      
      {/* ============ SIDEBAR DE NAVEGACIÓN (Minimalista Obsidian + Esmeralda) ============ */}
      <nav className="w-20 bg-[#0b0f17] border-r border-white/[0.06] flex flex-col items-center py-4 gap-3.5 shrink-0">
        <button
          type="button"
          data-settings-toggle="true"
          onClick={() => {
            setSettingsTab('acerca');
            setShowSettings(true);
          }}
          title="Vision ICLVD — Sobre este software y propósito ministerial"
          className="group relative w-13 h-13 flex items-center justify-center mb-1.5 transition-transform duration-200 hover:scale-105 cursor-pointer"
        >
          <img
            src="./icon.png"
            alt="Vision ICLVD"
            className="w-12 h-12 object-contain drop-shadow-[0_3px_12px_rgba(245,158,11,0.32)] group-hover:drop-shadow-[0_4px_16px_rgba(16,185,129,0.45)] transition-all"
          />
        </button>
        
        {!isGreyMode && (
          <button onClick={() => setActiveTab('canciones')} title="Canciones e Himnarios"
            className={`p-3.5 rounded-2xl transition-all ${activeTab === 'canciones' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
            <Music size={21} />
          </button>
        )}
        
        <button onClick={() => setActiveTab('biblias')} title="Biblia (Español / Bilingüe)"
          className={`p-3.5 rounded-2xl transition-all ${activeTab === 'biblias' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
          <BookOpen size={21} />
        </button>

        {!isGreyMode && (
          <button onClick={() => setActiveTab('images')} title="Media, Ambientes y Fondos"
            className={`p-3.5 rounded-2xl transition-all ${activeTab === 'images' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
            <Image size={21} />
          </button>
        )}

        <button onClick={() => setActiveTab('mensajes')} title="Mensajes (William Branham / Oscar Galdona)"
          className={`p-3.5 rounded-2xl transition-all ${activeTab === 'mensajes' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
          <FileText size={21} />
        </button>

        {!isGreyMode && (
          <>
            <button onClick={() => setActiveTab('plan')} title="Plan de Servicio, Cronograma y Atril con Acordes"
              className={`p-3.5 rounded-2xl transition-all ${activeTab === 'plan' ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/45 shadow-[0_0_20px_rgba(245,158,11,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
              <Calendar size={21} />
            </button>

            <button onClick={() => setActiveTab('atril')} title="Atril / Músicos (Acordes, Escala, Pads y Metrónomo)"
              className={`p-3.5 rounded-2xl transition-all ${activeTab === 'atril' ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/45 shadow-[0_0_20px_rgba(245,158,11,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
              <ListMusic size={21} />
            </button>

            <button onClick={() => setActiveTab('alertas')} title="Alertas y Notas"
              className={`p-3.5 rounded-2xl transition-all ${activeTab === 'alertas' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
              <Megaphone size={21} />
            </button>

            <button onClick={() => setActiveTab('asistente')} title="Copiloto IA (Audio en Vivo · Alabanzas, Biblia y Folletos)"
              className={`relative p-3.5 rounded-2xl transition-all ${activeTab === 'asistente' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
              <Mic size={21} />
              {assistantStatus.listening && (
                <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse ring-2 ring-[#070a0f]" />
              )}
            </button>
          </>
        )}

        <button onClick={() => setActiveTab('chat')} title="Mensajería Interna WiFi (Chat con Músicos y Pastor)"
          className={`relative p-3.5 rounded-2xl transition-all ${activeTab === 'chat' ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)]' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'}`}>
          <MessageSquare size={21} />
          {unreadChatCount > 0 && (
            <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#070a0f] shadow">
              {unreadChatCount > 9 ? '9+' : unreadChatCount}
            </span>
          )}
        </button>

        <div className="mt-auto flex flex-col gap-2.5 pb-2">
          <button
            type="button"
            onClick={toggleAppMode}
            title={isGreyMode ? 'Volver a modo Cabina (Vision ICLVD completo)' : 'Cambiar a Visión Grey (modo estudio para el Pastor)'}
            className={`px-1.5 py-2.5 rounded-2xl text-[9px] font-extrabold uppercase tracking-wider leading-tight text-center transition-all border ${
              isGreyMode
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:bg-amber-500/15 hover:text-amber-200 hover:border-amber-500/35'
            }`}
          >
            {isGreyMode ? 'Cabina' : 'Grey'}
          </button>
          <button
            type="button"
            onClick={() => setShowOnboarding(true)}
            title="Guía rápida interactiva y tips de uso"
            className="p-3 rounded-2xl transition-all bg-white/[0.03] text-zinc-400 hover:bg-emerald-500/15 hover:text-emerald-300"
          >
            <HelpCircle size={20} />
          </button>
          {!isGreyMode && (
            <button onClick={toggleBlackout} title="Blackout (B)" className={`p-3.5 rounded-2xl transition-all ${isBlackout ? 'bg-red-600/90 text-white shadow-lg shadow-red-600/25' : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-white'}`}>
              <MonitorOff size={21} />
            </button>
          )}
        </div>
      </nav>

      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
      {/* Banner global de actualización (visible en todas las pestañas cuando hay nueva versión) */}
      {(updateDisponible || updateListo || updateProgreso !== null) && (
        <div className="bg-emerald-500/15 border-b border-emerald-500/35 px-5 py-2 flex items-center gap-3 text-xs shrink-0">
          {updateListo ? (
            <>
              <span className="text-emerald-200 font-semibold">
                Vision ICLVD {updateDisponible?.version ? `v${updateDisponible.version}` : ''} descargada y lista para instalar.
              </span>
              <button onClick={() => setShowUpdateModal(true)} className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-100 font-semibold transition">Ver novedades</button>
              <button onClick={() => window.electronAPI?.installUpdate?.()} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition shadow">Reiniciar e instalar</button>
            </>
          ) : updateProgreso !== null ? (
            <>
              <span className="text-emerald-200 font-semibold">Descargando actualización… {Math.round(updateProgreso.percent || 0)}%</span>
              <div className="flex-1 max-w-xs h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-emerald-400 transition-all" style={{ width: `${updateProgreso.percent || 0}%` }} />
              </div>
              <button onClick={() => setShowUpdateModal(true)} className="ml-auto px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-100 font-semibold transition">Detalles</button>
            </>
          ) : (
            <>
              <span className="text-emerald-200 font-semibold">
                Nueva versión disponible {updateDisponible?.version ? `(v${updateDisponible.version})` : ''} — ¡hay mejoras listas!
              </span>
              <button onClick={() => setShowUpdateModal(true)} className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-emerald-100 font-semibold transition">Ver qué hay de nuevo</button>
              <button onClick={() => { setShowUpdateModal(true); window.electronAPI?.downloadUpdate?.(); }} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition shadow">Descargar ahora</button>
              <button onClick={() => setUpdateDisponible(null)} className="ml-auto text-zinc-400 hover:text-white text-[11px]">Ocultar</button>
            </>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col overflow-hidden min-h-0">
        {/* BARRA SUPERIOR UNIFICADA — Visible siempre en todas las secciones (incluyendo Mensajes y Plan) */}
        <header className="bg-[#0b0f17]/85 backdrop-blur-xl border-b border-white/[0.06] flex items-center px-5 py-2.5 gap-3 shrink-0">
          {activeTab === 'canciones' && (
            <div className="flex-1 flex flex-col max-w-xl min-w-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={17} />
                <input
                  type="text"
                  placeholder="Buscar alabanza por título, letra o número..."
                  className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg pl-10 pr-10 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500/60 transition-all"
                  value={searchCanciones}
                  onChange={(e) => setSearchCanciones(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setSearchCanciones(''); }}
                />
                {searchCanciones && (
                  <button onClick={() => setSearchCanciones('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"><X size={16} /></button>
                )}
              </div>
            </div>
          )}
          {activeTab === 'biblias' && (
            <div className="flex-1 flex flex-col max-w-xl min-w-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={18} />
                <input 
                  type="text" 
                  placeholder="Buscar palabra o cita rápida (ej: Juan 3:16, Apoc 10:7)..."
                  className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg pl-10 pr-10 text-sm outline-none focus:border-emerald-500/60 transition-all"
                  value={searchBiblia}
                  onChange={(e) => setSearchBiblia(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchBiblia('');
                    } else if (e.key === 'Enter') {
                      const hit = parseBibleCitation(searchBiblia, bibliaData);
                      if (hit) {
                        e.preventDefault();
                        setSelectedBook(hit.book);
                        setSelectedChapter(hit.chapter);
                        setPendingVerse(hit.verse);
                        if (hit.hasExplicitVerse && hit.text) {
                          proyectarVersiculo(hit.book, hit.chapter, hit.verse, hit.text);
                        }
                        setSearchBiblia('');
                      }
                    }
                  }}
                />
                {searchBiblia && (
                  <button onClick={() => setSearchBiblia('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"><X size={16} /></button>
                )}
              </div>
            </div>
          )}
          {activeTab === 'images' && (
            <div className="flex-1 max-w-md min-w-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={18} />
                <input 
                  type="text" 
                  placeholder="Filtrar fotos o videos por nombre..."
                  className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg pl-10 pr-10 text-sm outline-none focus:border-emerald-500/60 transition-all"
                  value={imageSearchTerm}
                  onChange={(e) => setImageSearchTerm(e.target.value)}
                />
                {imageSearchTerm && (
                  <button onClick={() => setImageSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"><X size={16} /></button>
                )}
              </div>
            </div>
          )}
          {activeTab === 'mensajes' && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">Mensajes</span>
              <span className="hidden xl:inline text-xs text-zinc-500">· Búsqueda instantánea SQLite FTS5</span>
            </div>
          )}
          {activeTab === 'plan' && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">Plan de Servicio & Atril</span>
            </div>
          )}
          {activeTab === 'alertas' && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">Consola de Servicio · Avisos, Peticiones & Transmisión</span>
            </div>
          )}
          {activeTab === 'asistente' && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">Copiloto IA · Escucha en Vivo (Consola USB / Zoom)</span>
            </div>
          )}
          {activeTab === 'chat' && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">Mensajería Interna WiFi · Cabina, Músicos & Pastor</span>
            </div>
          )}

          <div className="flex items-center gap-2 ml-auto shrink-0">
            {isGreyMode && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-extrabold uppercase tracking-wider">
                Visión Grey · Pastor
              </span>
            )}
            {!isGreyMode && (
            <div className={`inline-flex items-center rounded-lg border text-xs font-semibold overflow-hidden transition ${
              assistantStatus.listening
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-300'
            }`}>
              <button
                type="button"
                onClick={() => assistantControlRef.current?.toggle?.()}
                title={assistantStatus.listening ? 'Detener escucha del Copiloto IA' : 'Iniciar escucha de audio en vivo (Consola USB / Zoom)'}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 hover:bg-white/[0.06] transition"
              >
                {assistantStatus.listening ? <Radio size={13} className="animate-pulse text-emerald-400" /> : <Mic size={13} />}
                <span className="hidden xl:inline">{assistantStatus.listening ? 'IA ON' : 'IA'}</span>
              </button>
              {activeTab !== 'asistente' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('asistente')}
                  title="Abrir sección Copiloto IA"
                  className="px-2 py-2 border-l border-white/[0.08] hover:bg-white/[0.06] text-[11px] font-bold transition"
                >
                  {assistantStatus.totalSuggestions > 0 ? `${assistantStatus.totalSuggestions}` : 'Ver'}
                </button>
              )}
            </div>
            )}
            <RecordingHeaderPill onOpenRecorder={() => setActiveTab('alertas')} />
            {displays.length > 1 && (
              <select
                value={selectedDisplayId}
                onChange={(e) => setSelectedDisplayId(e.target.value)}
                onClick={cargarMonitores}
                title="Seleccionar pantalla destino del proyector"
                className="h-8 bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 text-xs text-zinc-300 outline-none focus:border-emerald-500/60 max-w-[155px]"
              >
                {displays.map((d) => (
                  <option key={d.id} value={d.id} className="bg-zinc-900">
                    {d.isPrimary ? 'Principal' : d.label} ({d.width}x{d.height})
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() => setShowResumenModal(true)}
              title="Ver resumen automático del culto y descargar PDF para compartir"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:text-emerald-200 hover:border-emerald-500/40 hover:bg-emerald-500/10 text-xs font-semibold transition"
            >
              <FileText size={14} />
              <span className="hidden lg:inline">Resumen</span>
            </button>
            <button
              data-settings-toggle="true"
              onClick={abrirAjustesRemoto}
              title="Conectar celular, tablet o Portal del Pastor por WiFi"
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition ${
                remoteStatus.running
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 shadow-[0_0_16px_rgba(245,158,11,0.18)]'
                  : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Wifi size={14} />
              {remoteStatus.running ? `WiFi (${(remoteStatus.clients || []).length})` : 'Remoto'}
            </button>
            <button
              onClick={() => toggleAbrirProyector(false)}
              title={proyectorAbierto ? 'Apagar la segunda pantalla' : 'Encender el proyector'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition ${proyectorAbierto ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.2)]' : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.08]'}`}
            >
              <Monitor size={14} /> {proyectorAbierto ? 'Proyector ON' : 'Proyector'}
            </button>
            <button
              data-settings-toggle="true"
              onClick={() => { setSettingsTab('estilos'); setShowSettings(!showSettings); }}
              title="Personalizar estilos y pantalla"
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition ${showSettings && settingsTab === 'estilos' ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.08]'}`}
            >
              <Sliders size={14} /> Ajustes
            </button>
            <Reloj />
            <button
              onClick={toggleText}
              title={showText ? 'Ocultar texto (C)' : 'Mostrar texto (C)'}
              className={`p-2 rounded-lg border transition ${!showText ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.08]'}`}
            >
              <EyeOff size={16} />
            </button>
            <button
              onClick={toggleBlackout}
              title="Blackout (B)"
              className={`p-2 rounded-lg border transition ${isBlackout ? 'bg-red-500/20 border-red-500/40 text-red-400' : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.08]'}`}
            >
              <Moon size={16} />
            </button>
            <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${isBlackout ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'}`}>
              {isBlackout ? 'Blackout' : 'En Vivo'}
            </div>
          </div>
        </header>

      {activeTab !== 'asistente' && (activeTab === 'mensajes' ? (
        <div className="flex-1 flex overflow-hidden min-h-0">
          <MensajesView
            listWidth={mensajesListWidth}
            onListSplitterDown={onMensajesListResize}
            externalTarget={externalMensajeTarget}
          />
          <div onMouseDown={onMensajesPanelResize} className="w-1.5 shrink-0 cursor-col-resize bg-white/[0.05] hover:bg-emerald-500/60 transition-colors" title="Arrastrar para ajustar" />
          <aside style={{ width: mensajesPanelWidth }} className="bg-[#0b0f17] border-l border-white/[0.06] flex flex-col p-5 gap-5 overflow-y-auto custom-scrollbar shrink-0">
            <PanelServicio
              onActivarItem={activarItemListaCulto}
              proyectorAbierto={proyectorAbierto}
              onToggleProyector={() => toggleAbrirProyector(false)}
              remoteActive={remoteStatus.running}
              remoteClientsCount={(remoteStatus.clients || []).length}
              onOpenRemoteSettings={abrirAjustesRemoto}
              onOpenPlanTab={() => setActiveTab('plan')}
              isGreyMode={isGreyMode}
            />
          </aside>
        </div>
      ) : activeTab === 'plan' ? (
        <PlanServicioView
          cancionSeleccionada={cancionSeleccionada}
          onActivarItem={activarItemListaCulto}
          onOpenRemoteSettings={abrirAjustesRemoto}
          onOpenSummary={() => setShowResumenModal(true)}
          remoteActive={remoteStatus.running}
          allSongs={fullSongsCatalog}
          onNotify={mostrarAviso}
        />
      ) : (
        <main className="flex-1 flex overflow-hidden">
          
          {/* COLUMNA 1: EXPLORADOR DE LIBRERÍA */}
            {activeTab === 'canciones' && (
            <>
            <aside className="w-80 min-w-[290px] max-w-[340px] flex-shrink-0 flex flex-col border-r border-white/[0.06] bg-[#0a0e15] z-10 relative">
              <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
                <h3 className="text-[11px] font-bold text-zinc-400 uppercase tracking-widest">Alabanzas</h3>
                <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full text-emerald-300 font-semibold">{filteredList.items?.length || 0}</span>
              </div>

              {/* BARRA DE HERRAMIENTAS DE FILTRO (compacta, sin buscador duplicado) */}
              <div className="p-2.5 border-b border-white/[0.06] space-y-2">
                {/* Himnario + acciones de gestión */}
                <div className="flex gap-1.5 items-center">
                  <select value={selectedSongbook} onChange={e => setSelectedSongbook(e.target.value)} title="Himnario" className="flex-1 min-w-0 h-8 text-xs rounded-lg bg-white/[0.04] border border-white/[0.08] px-2 text-zinc-200 outline-none focus:border-emerald-500/60 transition">
                    <option value="Todas" className="bg-zinc-900">Todas</option>
                    <option value="Local" className="bg-zinc-900">Local</option>
                    {(songbooks || []).map(b => <option key={b.name} value={b.name} className="bg-zinc-900">{b.name}</option>)}
                  </select>
                  <button onClick={crearHimnario} className="h-8 px-2 inline-flex items-center gap-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-300 hover:text-white hover:bg-white/[0.1] transition shrink-0" title="Nuevo himnario">
                    <Plus size={13} /> Himnario
                  </button>
                  <button onClick={() => eliminarHimnario(selectedSongbook)} disabled={selectedSongbook === 'Todas' || selectedSongbook === 'Local' || (songbooks || []).some(b => b.name === selectedSongbook && b.esNativo)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-400 hover:text-red-400 hover:border-red-500/40 transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-zinc-400 disabled:hover:border-white/[0.08]" title={(songbooks || []).some(b => b.name === selectedSongbook && b.esNativo) ? 'Himnario nativo (no se puede eliminar)' : 'Eliminar himnario'}>
                    <Trash2 size={14} />
                  </button>
                </div>

                {/* Tono + Estilo + acciones */}
                <div className="flex gap-1.5 items-center">
                  <select value={selectedTone} onChange={e => setSelectedTone(e.target.value)} className="flex-1 min-w-0 h-8 text-xs rounded-lg bg-zinc-900/80 border border-zinc-800 px-2 outline-none focus:border-blue-500 transition">
                    <option value="">Tono</option>
                    {toneOptions.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <select value={selectedStyle} onChange={e => setSelectedStyle(e.target.value)} className="flex-1 min-w-0 h-8 text-xs rounded-lg bg-zinc-900/80 border border-zinc-800 px-2 outline-none focus:border-blue-500 transition">
                    <option value="">Género</option>
                    {styleOptions.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button onClick={() => { setSearchCanciones(''); setSelectedTone(''); setSelectedStyle(''); }} className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-zinc-800/70 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-700 transition shrink-0" title="Limpiar filtros">
                    <X size={15} />
                  </button>
                  <button onClick={() => { setEditingSongIndex(null); setEditingSongId(null); setSongTitle(''); setSongLyrics(''); setShowForm(true); }} className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-green-600 text-white hover:bg-green-500 transition shrink-0" title="Nueva canción">
                    <Plus size={16} />
                  </button>
                </div>
              </div>

              <div ref={songsScrollRef} onScroll={handleSongsScroll} className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-white/[0.05]">
                {(filteredList.items || []).slice(0, visibleCount).map((song, i) => {
                  const selected = cancionSeleccionada?.id === song.id;
                  const genero = generoDeCancion(song);
                  const rawLyrics = extraerLetraCancion(song);
                  const tieneAcordes = hasChords(rawLyrics);
                  return (
                    <div
                      key={song.id || i}
                      onClick={() => { setCancionSeleccionada(song); setShowForm(false); }}
                      className={`group px-3 py-2.5 transition-colors cursor-pointer border-l-[3px] ${
                        selected
                          ? 'bg-emerald-500/15 border-emerald-400 text-white'
                          : 'border-transparent text-zinc-200 hover:bg-white/[0.04]'
                      }`}
                    >
                      {/* Línea 1: Título completo y legible sin apretarse */}
                      <div
                        className={`text-[13px] font-semibold leading-snug line-clamp-2 break-words ${
                          selected ? 'text-white' : 'text-zinc-100'
                        }`}
                        title={song.titulo || song.ti || 'Sin título'}
                      >
                        {song.titulo || song.ti || 'Sin título'}
                      </div>

                      {/* Línea 2: Metadatos (Tono, Género, Autor) + Acciones limpias */}
                      <div className="mt-1.5 flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {song.tono && (
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono border ${
                                selected
                                  ? 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
                                  : 'bg-blue-500/15 text-blue-300 border-blue-500/25'
                              }`}
                            >
                              {song.tono}
                            </span>
                          )}
                          {genero && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-800/80 text-zinc-300 border border-white/[0.06]">
                              {genero}
                            </span>
                          )}
                          {tieneAcordes && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/25">
                              Acordes
                            </span>
                          )}
                          {song.autor && song.autor !== 'Autor desconocido' && (
                            <span className="text-[10px] text-zinc-500 truncate max-w-[110px]">
                              {song.autor}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={(e) => { e.stopPropagation(); handleEditClick(song); }}
                            className="p-1 rounded-md text-zinc-400 hover:text-emerald-300 hover:bg-white/[0.08] transition"
                            title="Editar alabanza y acordes"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDeleteSong(song); }}
                            className="p-1 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition"
                            title="Eliminar alabanza"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {(filteredList.items || []).length === 0 && (
                  <div className="text-xs text-zinc-500 italic p-4">No hay canciones que coincidan con esta búsqueda.</div>
                )}
              </div>
            </aside>
            </>
          )}

          {activeTab === 'biblias' && (
            <aside className="w-[300px] xl:w-[350px] shrink-0 bg-zinc-900/30 border-r border-zinc-800 flex flex-col z-10 relative">
              <div className="p-3 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Biblia · 2 Columnas</h3>
                <span className="text-[10px] bg-zinc-800 px-2 py-0.5 rounded text-zinc-400">
                  {filteredList.isSearch ? `${filteredList.items?.length || 0} resultados` : oldTestamentBooks.length + newTestamentBooks.length}
                </span>
              </div>
              {filteredList.isSearch ? (
                <div className="flex-1 overflow-y-auto p-2 custom-scrollbar space-y-1">
                  {(filteredList.items || []).length === 0 ? (
                    <div className="text-xs text-zinc-500 italic p-4">Sin resultados para «{searchBiblia}».</div>
                  ) : (
                    (filteredList.items || []).map((r, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          setSelectedBook(r.libro);
                          setSelectedChapter(r.capitulo);
                          setPendingVerse(r.numero);
                          enviarTexto(r.texto, `${r.libro} ${r.capitulo}:${r.numero}`);
                        }}
                        className="w-full text-left p-3 rounded-xl hover:bg-zinc-800 transition"
                      >
                        <div className="text-xs font-semibold text-blue-300">{r.libro} {r.capitulo}:{r.numero}</div>
                        <div className="text-[13px] text-zinc-300 mt-1 leading-relaxed" dangerouslySetInnerHTML={{ __html: highlightMatch(String(r.texto || '').slice(0, 160), debouncedSearchBiblia) }} />
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-hidden grid grid-cols-2 divide-x divide-zinc-800/80">
                  {/* Columna 1: Antiguo Testamento */}
                  <div className="flex flex-col min-h-0">
                    <div className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-amber-300/80 bg-white/[0.02] border-b border-zinc-800/60 shrink-0">
                      Antiguo ({oldTestamentBooks.length})
                    </div>
                    <div className="flex-1 overflow-y-auto p-1.5 custom-scrollbar space-y-0.5">
                      {oldTestamentBooks.map((b, i) => (
                        <button
                          key={`ot-${i}`}
                          onClick={() => { setSelectedBook(b.book); setSelectedChapter(1); setSelectedVerse(1); setSearchBiblia(''); }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs truncate transition-all ${selectedBook === b.book ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-semibold' : 'text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200'}`}
                          title={b.book}
                        >
                          {b.book}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Columna 2: Nuevo Testamento */}
                  <div className="flex flex-col min-h-0">
                    <div className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-sky-300/80 bg-white/[0.02] border-b border-zinc-800/60 shrink-0">
                      Nuevo ({newTestamentBooks.length})
                    </div>
                    <div className="flex-1 overflow-y-auto p-1.5 custom-scrollbar space-y-0.5">
                      {newTestamentBooks.map((b, i) => (
                        <button
                          key={`nt-${i}`}
                          onClick={() => { setSelectedBook(b.book); setSelectedChapter(1); setSelectedVerse(1); setSearchBiblia(''); }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs truncate transition-all ${selectedBook === b.book ? 'bg-sky-500/20 border border-sky-500/40 text-sky-200 font-semibold' : 'text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200'}`}
                          title={b.book}
                        >
                          {b.book}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </aside>
          )}

          {activeTab === 'images' && (
            <aside className="w-72 shrink-0 bg-zinc-900/30 border-r border-zinc-800 flex flex-col z-10 relative">
              <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Biblioteca Multimedia</h3>
                <span className="text-[10px] text-zinc-500 font-mono">{activeImages.length}</span>
              </div>

              {/* Vistas Inteligentes */}
              <div className="p-2 border-b border-zinc-800/80 space-y-1">
                <button
                  onClick={() => setImageCategoryFilter('Todas')}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${imageCategoryFilter === 'Todas' ? 'bg-emerald-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}
                >
                  <Image size={15} className="shrink-0" />
                  <span className="truncate">Todos los medios</span>
                  <span className="ml-auto text-[10px] opacity-75">{activeImages.length}</span>
                </button>
                <button
                  onClick={() => setImageCategoryFilter('⭐ Favoritos')}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${imageCategoryFilter === '⭐ Favoritos' ? 'bg-amber-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}
                >
                  <Star size={15} className="shrink-0" />
                  <span className="truncate">Favoritos</span>
                  <span className="ml-auto text-[10px] opacity-75">
                    {activeImages.filter((img) => (favoritosMedia || []).includes(img.filename)).length}
                  </span>
                </button>
                <button
                  onClick={() => setImageCategoryFilter('🎬 Videos')}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${imageCategoryFilter === '🎬 Videos' ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}
                >
                  <Film size={15} className="shrink-0" />
                  <span className="truncate">Videos en Bucle</span>
                  <span className="ml-auto text-[10px] opacity-75">
                    {activeImages.filter((img) => img.kind === 'video' || isVideoFilename(img.filename)).length}
                  </span>
                </button>
                <button
                  onClick={() => setImageCategoryFilter('✨ Ambientes')}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${imageCategoryFilter === '✨ Ambientes' ? 'bg-teal-600 text-white shadow-lg shadow-teal-600/20' : 'text-zinc-300 hover:bg-zinc-800'}`}
                >
                  <Sparkles size={15} className="shrink-0" />
                  <span className="truncate">Ambientes Dinámicos</span>
                  <span className="ml-auto text-[10px] opacity-75">{AMBIENT_PRESETS.length}</span>
                </button>
                <button
                  onClick={() => setImageCategoryFilter('🎨 Fondos Sólidos')}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${imageCategoryFilter === '🎨 Fondos Sólidos' ? 'bg-blue-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}
                >
                  <Palette size={15} className="shrink-0" />
                  <span className="truncate">Fondos Sólidos</span>
                  <span className="ml-auto text-[10px] opacity-75">{FONDOS_SOLIDOS.length}</span>
                </button>
              </div>

              {/* Crear nueva carpeta */}
              <div className="p-3 border-b border-zinc-800/80 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Carpetas personalizadas</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Nueva carpeta..."
                    value={nuevaCarpeta}
                    onChange={(e) => setNuevaCarpeta(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); crearCarpeta(); } }}
                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500 transition"
                  />
                  <button
                    type="button"
                    onClick={crearCarpeta}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition"
                    title="Crear nueva carpeta"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 custom-scrollbar space-y-1">
                {/* Carpetas del usuario */}
                {userFolderNames.map((nombre) => (
                  <div key={nombre} className={`group rounded-xl transition ${imageCategoryFilter === nombre ? 'bg-emerald-600/20 border border-emerald-500/30' : 'hover:bg-zinc-800'}`}>
                    {editandoCarpeta === nombre ? (
                      <div className="flex items-center gap-1 p-1">
                        <input
                          type="text"
                          value={renombreCarpeta}
                          onChange={(e) => setRenombreCarpeta(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') confirmarRenombrarCarpeta(); if (e.key === 'Escape') setEditandoCarpeta(null); }}
                          autoFocus
                          className="flex-1 min-w-0 bg-zinc-900 border border-emerald-500 rounded-lg px-2 py-1 text-xs outline-none"
                        />
                        <button onClick={confirmarRenombrarCarpeta} className="px-2 py-1 text-xs font-bold text-green-400 hover:text-green-300" title="Guardar">✓</button>
                      </div>
                    ) : (
                      <div className="flex items-center">
                        <button
                          onClick={() => setImageCategoryFilter(nombre)}
                          className={`flex-1 min-w-0 flex items-center gap-2 p-2.5 rounded-l-xl text-left transition ${imageCategoryFilter === nombre ? 'text-white font-semibold' : 'text-zinc-300'}`}
                        >
                          <FolderOpen size={15} className="shrink-0 opacity-75" />
                          <span className="text-xs truncate">{nombre}</span>
                          <span className="ml-auto text-[10px] opacity-60">{conteoPorCarpeta[nombre] || 0}</span>
                        </button>
                        {nombre !== 'General' && (
                          <button onClick={() => { setEditandoCarpeta(nombre); setRenombreCarpeta(nombre); }} title="Renombrar carpeta" className="p-1.5 text-zinc-400 hover:text-blue-300 transition"><Pencil size={12} /></button>
                        )}
                        {nombre !== 'General' && (
                          <button onClick={() => eliminarCarpeta(nombre)} title="Eliminar carpeta" className="p-1.5 text-zinc-400 hover:text-red-400 transition"><Trash2 size={12} /></button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </aside>
          )}

          {/* COLUMNA 2: SELECTOR DE CONTENIDO (VERSÍCULOS/ESTROFAS/MULTIMEDIA) */}
          <section className="flex-1 min-w-[420px] flex flex-col overflow-x-hidden bg-zinc-900/10">
            {activeTab !== 'canciones' && (
            <div className="p-4 border-b border-zinc-800 flex flex-col gap-3 bg-zinc-900/30">
              {activeTab === 'chat' ? (
                <div>
                  <h2 className="text-xl font-bold text-zinc-100">Mensajería Interna WiFi</h2>
                  <p className="text-xs text-zinc-400 mt-1">Chat en vivo con Músicos, Atril y Portal del Pastor (nunca sale al proyector)</p>
                </div>
              ) : activeTab === 'atril' ? (
                <div>
                  <h2 className="text-xl font-bold text-zinc-100">Atril / Músicos</h2>
                  <p className="text-xs text-zinc-400 mt-1">Acordes, transposición, escala diatónica, Pads de adoración y metrónomo (sincronizado con Alabanzas)</p>
                </div>
              ) : activeTab === 'alertas' ? (
                <div>
                  <h2 className="text-xl font-bold text-zinc-100">Consola de Servicio, Peticiones & Transmisión</h2>
                  <p className="text-xs text-zinc-400 mt-1">Avisos en vivo, Intercom WiFi, Peticiones de Oración A4, Pre-Culto, Grabadora y Lower Thirds</p>
                </div>
              ) : activeTab === 'images' ? (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-base font-semibold text-white truncate">
                        {imageCategoryFilter === 'Todas'
                          ? 'Todos los medios'
                          : imageCategoryFilter === '✨ Ambientes'
                          ? '✨ Ambientes Dinámicos'
                          : imageCategoryFilter === '🗑️ Papelera'
                          ? '🗑️ Papelera de Reciclaje'
                          : imageCategoryFilter === '🎨 Fondos Sólidos' || imageCategoryFilter === '⭐ Favoritos' || imageCategoryFilter === '🎬 Videos'
                          ? imageCategoryFilter
                          : `📁 ${imageCategoryFilter}`}
                      </h2>
                      <span className="text-[11px] font-mono text-zinc-500">
                        {imageCategoryFilter === '✨ Ambientes'
                          ? `(${AMBIENT_PRESETS.length})`
                          : imageCategoryFilter === '🎨 Fondos Sólidos'
                          ? `(${FONDOS_SOLIDOS.length})`
                          : `(${filteredImages.length})`}
                      </span>
                    </div>

                    {/* Barra unificada única de acciones Multimedia (offline-first: locales y ambientes primero) */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={importImages}
                        title={`Subir fotos o videos MP4 desde tu PC a la carpeta «${getTargetMediaFolder()}» (100% offline)`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-sm"
                      >
                        <Plus size={13} /> Subir Archivo
                      </button>
                      <button
                        type="button"
                        onClick={() => setImageCategoryFilter('✨ Ambientes')}
                        title="Usar Ambientes Dinámicos integrados (100% offline, sin depender de internet)"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                          imageCategoryFilter === '✨ Ambientes'
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-200'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-zinc-200'
                        }`}
                      >
                        <Sparkles size={12} /> Ambientes
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowOnlineMediaModal(true)}
                        title="Opcional (requiere internet): buscar fotos en Pexels o Unsplash"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-sky-600/20 border border-white/[0.08] hover:border-sky-500/35 text-zinc-400 hover:text-sky-200 text-xs font-medium transition"
                      >
                        <Globe size={12} /> Online
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowYoutubePanel((v) => !v)}
                        title="Reproducir un enlace de video de YouTube en el proyector o como fondo"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                          showYoutubePanel
                            ? 'bg-red-600 border-red-500 text-white'
                            : 'bg-red-500/10 hover:bg-red-500/20 border-red-500/35 text-red-200'
                        }`}
                      >
                        <Youtube size={13} /> YouTube
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setImageCategoryFilter(imageCategoryFilter === '🗑️ Papelera' ? 'Todas' : '🗑️ Papelera')
                        }
                        title="Ver Papelera de Reciclaje (restaurar o vaciar elementos borrados)"
                        className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                          imageCategoryFilter === '🗑️ Papelera'
                            ? 'bg-red-600 border-red-500 text-white'
                            : 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-700 text-zinc-300'
                        }`}
                      >
                        <Trash2 size={13} />
                        {trashedImages.length > 0 && (
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                            imageCategoryFilter === '🗑️ Papelera' ? 'bg-white/20 text-white' : 'bg-red-500/25 text-red-300'
                          }`}>
                            {trashedImages.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          quitarFondo();
                          mostrarAviso('Fondo limpiado: pantalla oscura lista.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/40 text-zinc-300 hover:text-red-200 text-xs font-semibold transition"
                        title="Quita cualquier imagen, video, YouTube o ambiente y deja fondo oscuro limpio"
                      >
                        <Ban size={12} /> Quitar Fondo
                      </button>
                      {fondoPredeterminado && (
                        <button
                          type="button"
                          onClick={() => { fijarFondoPredeterminado(''); mostrarAviso('Fondo fijo del culto liberado.'); }}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[10px] font-bold hover:bg-amber-500/25 transition"
                          title="Quitar el fondo predeterminado del culto"
                        >
                          <Pin size={11} /> Fondo Fijo ON
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Panel desplegable de Video de YouTube con normalización de ID y salida rápida ante Error 153 */}
                  {showYoutubePanel && (
                    <div className="p-3 rounded-xl bg-red-950/25 border border-red-500/30 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Youtube size={16} className="text-red-400 shrink-0" />
                        <input
                          type="text"
                          value={youtubeUrlInput}
                          onChange={(e) => setYoutubeUrlInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') proyectarYoutube('presentacion'); }}
                          placeholder="Pega cualquier enlace o ID de YouTube (watch, youtu.be, shorts, live, embed)..."
                          className="flex-1 min-w-[220px] h-9 bg-zinc-950/90 border border-red-500/30 rounded-lg px-3 text-xs text-white outline-none focus:border-red-400"
                        />
                        <button
                          type="button"
                          onClick={() => proyectarYoutube('presentacion')}
                          className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                        >
                          <Play size={13} /> Proyectar (Con Audio)
                        </button>
                        <button
                          type="button"
                          onClick={() => proyectarYoutube('fondo')}
                          className="h-9 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 text-xs font-bold inline-flex items-center gap-1.5 transition"
                        >
                          <Layers size={13} /> Fondo Silenciado
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                        <span>
                          {extractYouTubeId(youtubeUrlInput)
                            ? `ID normalizado: ${extractYouTubeId(youtubeUrlInput)} · Si YouTube restringe la inserción (Error 153), usa salida rápida:`
                            : 'Para fondos continuos sin cortes se recomienda video MP4 local o Ambiente Dinámico.'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => abrirYoutubeExterno(youtubeUrlInput)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-200 text-[11px] font-semibold transition"
                            title="Abrir este video en tu navegador externo"
                          >
                            <ExternalLink size={11} /> Abrir en navegador
                          </button>
                          <button
                            type="button"
                            onClick={usarAmbienteLocalDesdeYoutube}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-200 text-[11px] font-semibold transition"
                            title="Usar fondo/ambiente local sin internet"
                          >
                            <Sparkles size={11} /> Ambiente local
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Barra de Papelera cuando está abierta */}
                  {imageCategoryFilter === '🗑️ Papelera' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-red-950/20 border border-red-500/25">
                      <span className="text-xs text-red-200">
                        Los archivos borrados se guardan aquí temporalmente. Puedes restaurarlos a su carpeta o vaciar la papelera.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setImageCategoryFilter('Todas')}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition"
                        >
                          ← Volver a Galería
                        </button>
                        {trashedImages.length > 0 && (
                          <button
                            type="button"
                            onClick={vaciarPapelera}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition"
                          >
                            <Trash2 size={13} /> Vaciar Papelera ({trashedImages.length})
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className="flex items-center gap-1 text-xs flex-wrap">
                        <span className="text-zinc-500 uppercase tracking-wider text-[10px] font-bold mr-1">Ajuste Pantalla:</span>
                        <button onClick={() => setEstado({ modoImagen: 'cover' })} title="Cubre el 100% de la pantalla 16:9 sin bordes negros" className={`px-2.5 py-1 rounded-lg font-semibold transition ${modoImagen === 'cover' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}>Cubrir 16:9</button>
                        <button onClick={() => setEstado({ modoImagen: 'smart-blur' })} title="Relleno inteligente desenfocado atrás + imagen nítida al centro (ideal para fotos pequeñas o verticales)" className={`px-2.5 py-1 rounded-lg font-semibold transition inline-flex items-center gap-1 ${modoImagen === 'smart-blur' ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}><Sparkles size={11} /> Smart Blur</button>
                        <button onClick={() => setEstado({ modoImagen: 'contain' })} title="Muestra la imagen completa sin recortar" className={`px-2.5 py-1 rounded-lg font-semibold transition ${modoImagen === 'contain' ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}>Contener</button>
                        <button onClick={() => setEstado({ modoImagen: 'fill' })} title="Estira la imagen al marco" className={`px-2.5 py-1 rounded-lg font-semibold transition ${modoImagen === 'fill' ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}>Estirar</button>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer ml-auto">
                        <input type="checkbox" checked={mostrarPieFoto} onChange={(e) => setEstado({ mostrarPieFoto: e.target.checked })} className="accent-emerald-500" />
                        Pie de Foto
                      </label>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-base font-semibold text-white leading-snug truncate">
                        {selectedBook}
                      </h2>
                      <span className="text-[11px] text-zinc-400 font-medium shrink-0">
                        Cap. {selectedChapter}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400 shrink-0">
                        {ntBooks.has(selectedBook) ? 'NT' : 'AT'}
                      </span>
                    </div>

                    {activeTab === 'biblias' && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {/* Segmentación de versículos largos (discreto) */}
                        <button
                          type="button"
                          onClick={() => setSegmentLongVerses((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition ${
                            segmentLongVerses
                              ? 'bg-teal-500/15 border-teal-500/35 text-teal-200'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]'
                          }`}
                          title="Divide versículos bíblicos largos en párrafos cortos ordenados (1/2, 2/2...)"
                        >
                          <Scissors size={11} className="opacity-80" /> {segmentLongVerses ? 'Segmentar ON' : 'Completo'}
                        </button>

                        {/* Modo Estudio: Conexiones Biblia <-> Folletos (icono y estilo discretos) */}
                        <button
                          type="button"
                          onClick={() => setShowEstudioModal(true)}
                          title="Ver en qué folletos se cita este pasaje bíblico y armar bosquejo de estudio"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.1] bg-white/[0.04] hover:border-amber-500/35 hover:bg-amber-500/10 text-zinc-300 hover:text-amber-200 text-[11px] font-medium transition"
                        >
                          <Sparkles size={11} className="text-amber-400/75" /> Estudio
                        </button>

                        {/* Control Bilingüe Español arriba / Inglés abajo (discreto) */}
                        <button
                          type="button"
                          onClick={() => setEstado({ modoBilingue: !modoBilingue })}
                          title="Proyectar Español arriba e Inglés (KJV) debajo en cada versículo"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition ${
                            modoBilingue
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]'
                          }`}
                        >
                          <Languages size={11} className="opacity-80" />
                          {modoBilingue ? 'ES + EN ON' : 'ES + EN'}
                        </button>

                        {modoBilingue && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setEstado({
                                  bilingualModeType: bilingualModeType === 'palabra' ? 'bloque' : 'palabra',
                                })
                              }
                              title="Alternar entre Bloque (ES arriba / EN abajo) y Palabra × Palabra (ES arriba / EN debajo en MAYÚSCULAS)"
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition ${
                                bilingualModeType === 'palabra'
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                                  : 'bg-white/[0.03] border-white/[0.08] text-zinc-300 hover:bg-white/[0.07]'
                              }`}
                            >
                              {bilingualModeType === 'palabra' ? 'Palabra × Palabra' : 'Bloque ES/EN'}
                            </button>

                            <button
                              type="button"
                              onClick={importarBibliaIngles}
                              title={englishBibleReady ? 'Biblia en inglés cargada offline (clic para cambiar archivo JSON)' : 'Importar archivo JSON de Biblia en inglés (KJV/NIV/ESV) para uso 100% offline'}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-[11px] text-zinc-400 hover:text-zinc-200 transition"
                            >
                              <Upload size={11} className="opacity-80" />
                              {englishBibleReady ? 'EN ✓' : loadingEnglishChapter ? 'Cargando…' : 'EN JSON'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {activeTab === 'biblias' && (
                    <div className="mt-2 pt-2 border-t border-white/[0.07] grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                          Capítulos ({selectedBook})
                        </div>
                        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto custom-scrollbar pr-1">
                          {(bibliaData.find((b) => b.book === selectedBook)?.chapters || []).map((c) => (
                            <button
                              key={`cap-${c.chapter}`}
                              type="button"
                              onClick={() => { setSelectedChapter(Number(c.chapter)); setSelectedVerse(1); }}
                              className={`min-w-[26px] h-6 px-1.5 rounded text-[11px] font-mono font-semibold transition ${
                                Number(selectedChapter) === Number(c.chapter)
                                  ? 'bg-emerald-500 text-zinc-950 font-bold'
                                  : 'bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300'
                              }`}
                            >
                              {c.chapter}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                          Versículos (Cap. {selectedChapter}) · Clic proyecta directo
                        </div>
                        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto custom-scrollbar pr-1">
                          {currentChapterVerses.map((vText, idx) => {
                            const vNum = idx + 1;
                            return (
                              <button
                                key={`ver-${vNum}`}
                                type="button"
                                onClick={() => {
                                  setSelectedVerse(vNum);
                                  proyectarVersiculo(selectedBook, selectedChapter, vNum, vText);
                                }}
                                className={`min-w-[26px] h-6 px-1.5 rounded text-[11px] font-mono font-semibold transition ${
                                  Number(selectedVerse) === vNum
                                    ? 'bg-sky-500 text-zinc-950 font-bold'
                                    : 'bg-white/[0.05] hover:bg-sky-500/30 text-zinc-300'
                                }`}
                                title={`Proyectar ${selectedBook} ${selectedChapter}:${vNum}`}
                              >
                                {vNum}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            )}

            <div
              onDragOver={(e) => { if (activeTab === 'images') { e.preventDefault(); setIsDraggingMedia(true); } }}
              onDragLeave={() => setIsDraggingMedia(false)}
              onDrop={activeTab === 'images' ? handleDropMedia : undefined}
              className={`flex-1 overflow-y-auto p-4 custom-scrollbar space-y-4 relative ${
                activeTab === 'images' && isDraggingMedia ? 'ring-2 ring-inset ring-emerald-400 bg-emerald-500/5' : ''
              }`}
            >
              {activeTab === 'chat' ? (
                <div className="h-full min-h-[420px]">
                  <ChatIntercomView
                    messages={chatMessages}
                    onSendMessage={enviarMensajeChat}
                    onClearChat={limpiarChat}
                    remoteActive={remoteStatus.running}
                    onOpenRemoteSettings={abrirAjustesRemoto}
                  />
                </div>
              ) : activeTab === 'atril' ? (
                <div className="h-full min-h-[420px]">
                  <AtrilView
                    allSongs={allSongs}
                    selectedSong={cancionSeleccionada}
                    onSelectSong={(song) => setCancionSeleccionada(song)}
                    onEditSong={(song) => handleEditClick(song)}
                    onProjectSong={(song) => {
                      setCancionSeleccionada(song);
                      setActiveTab('canciones');
                    }}
                  />
                </div>
              ) : activeTab === 'alertas' ? (
                <ConsolaAlertas
                  remoteActive={remoteStatus.running}
                  remoteStatus={remoteStatus}
                  onOpenRemoteSettings={abrirAjustesRemoto}
                  onOpenChat={() => setActiveTab('chat')}
                  unreadChatCount={unreadChatCount}
                  onNotify={mostrarAviso}
                />
              ) : activeTab === 'images' ? (
                <div className="space-y-4">
                  {isDraggingMedia && (
                    <div className="p-4 rounded-2xl bg-emerald-500/15 border-2 border-dashed border-emerald-400 text-center text-emerald-200 text-xs font-bold">
                      Suelta aquí tus fotos o videos (.jpg, .png, .webp, .mp4, .webm) para importarlos a «{getTargetMediaFolder()}»
                    </div>
                  )}

                  {imageCategoryFilter === '✨ Ambientes' ? (
                    <div className="space-y-4">
                      <p className="text-xs text-zinc-400">
                        Selecciona un ambiente dinámico animado para proyectar detrás de tus alabanzas, Biblia o mensajes. Al activarlo se quita automáticamente cualquier imagen fija previa.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {AMBIENT_PRESETS.map((preset) => {
                          const isActive =
                            ambientePreset === preset.id &&
                            (!fondo || !String(fondo).includes('url('));
                          return (
                            <div
                              key={preset.id}
                              className={`group rounded-2xl overflow-hidden border transition ${
                                isActive
                                  ? 'border-emerald-400 ring-2 ring-emerald-500/35 bg-emerald-500/10'
                                  : 'border-zinc-800 hover:border-zinc-600 bg-zinc-900/60'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  aplicarAmbiente(preset.id);
                                  mostrarAviso(
                                    preset.id === 'ninguno'
                                      ? 'Ambiente desactivado: fondo oscuro limpio.'
                                      : `Ambiente «${preset.nombre}» aplicado al proyector.`
                                  );
                                }}
                                className="relative w-full aspect-video overflow-hidden bg-[#030507] cursor-pointer block"
                              >
                                {preset.id === 'ninguno' ? (
                                  <div className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500 font-medium">
                                    Fondo negro puro
                                  </div>
                                ) : (
                                  <AmbientBackground preset={preset.id} preview />
                                )}
                                {isActive && (
                                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-emerald-500 text-zinc-950 text-[10px] font-extrabold uppercase tracking-wider shadow">
                                    Activo
                                  </span>
                                )}
                              </button>
                              <div className="p-3 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-zinc-100 truncate">{preset.nombre}</div>
                                  <div className="text-[10px] text-zinc-400">
                                    {preset.id === 'ninguno' ? 'Sin animación' : 'Movimiento GPU suave'}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    aplicarAmbiente(preset.id);
                                    mostrarAviso(
                                      preset.id === 'ninguno'
                                        ? 'Ambiente desactivado: fondo oscuro limpio.'
                                        : `Ambiente «${preset.nombre}» aplicado al proyector.`
                                    );
                                  }}
                                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition shrink-0 ${
                                    isActive
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-zinc-800 hover:bg-emerald-600 text-zinc-200 hover:text-white'
                                  }`}
                                >
                                  {isActive ? 'En uso' : 'Usar'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : imageCategoryFilter === '🎨 Fondos Sólidos' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                      {FONDOS_SOLIDOS.map((c, i) => (
                        <div key={i} className="rounded-2xl overflow-hidden border border-zinc-700 bg-zinc-800/40 hover:border-zinc-500 transition">
                          <button
                            onClick={() => usarColorFondo(c)}
                            className="w-full h-24 cursor-pointer"
                            style={{ backgroundColor: c.color }}
                            title="Usar como fondo"
                          />
                          <div className="p-2">
                            <div className="text-xs font-semibold text-zinc-200 truncate">{c.nombre}</div>
                            <div className="text-[10px] text-zinc-400 truncate uppercase">{c.color}</div>
                            <button onClick={() => usarColorFondo(c)} className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 mt-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold transition"><Image size={12} /> Usar de Fondo</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      {filteredImages.length === 0 ? (
                        <div className="p-10 rounded-3xl bg-zinc-900/40 border border-dashed border-zinc-700 text-zinc-400 text-center space-y-3">
                          {imageCategoryFilter === '🗑️ Papelera' ? (
                            <>
                              <Trash2 size={28} className="mx-auto text-zinc-600" />
                              <p className="text-sm font-medium text-zinc-200">La Papelera está vacía.</p>
                              <p className="text-xs text-zinc-500">Cuando borres una foto o video de tu galería, aparecerá aquí para que puedas restaurarlo o eliminarlo definitivamente.</p>
                            </>
                          ) : (
                            <>
                              <p className="text-sm font-medium text-zinc-200">No hay archivos multimedia en esta vista.</p>
                              <p className="text-xs text-zinc-500">Arrastra y suelta fotos o videos aquí, o usa la barra superior para subir archivos, buscar en Pixabay o proyectar YouTube.</p>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
                          {filteredImages.map((img, i) => {
                            const isTrashView = imageCategoryFilter === '🗑️ Papelera';
                            const isVid = img.kind === 'video' || isVideoFilename(img.filename);
                            const isFav = (favoritosMedia || []).includes(img.filename);
                            const dims = mediaDims[img.filename] || { w: img.width || 0, h: img.height || 0 };
                            const quality = isVid ? null : evaluateImageQuality(dims.w, dims.h);
                            const isPinned = Boolean(fondoPredeterminado && fondoPredeterminado.includes(encodeURIComponent(img.filename)));
                            const currentCat = img.category && img.category !== 'Papelería' ? img.category : 'General';
                            return (
                              <div key={img.filename || i} className={`group relative rounded-2xl overflow-hidden border transition ${isTrashView ? 'border-red-500/30 bg-red-950/10' : isPinned ? 'border-amber-400/70 ring-1 ring-amber-400/40 bg-zinc-900/60' : selectedImage?.filename === img.filename ? 'border-emerald-500 ring-2 ring-emerald-500/35 bg-zinc-900/60' : 'border-zinc-800 hover:border-zinc-600 bg-zinc-900/60'}`}>
                                <button
                                  onClick={() => !isTrashView && setSelectedImage(img)}
                                  className="relative w-full aspect-video bg-zinc-950 flex items-center justify-center overflow-hidden cursor-pointer"
                                  title={quality?.warning || img.filename}
                                >
                                  {isVid ? (
                                    <video
                                      src={imageUrl(img)}
                                      muted
                                      loop
                                      playsInline
                                      preload="metadata"
                                      onMouseEnter={(e) => { try { e.currentTarget.play(); } catch {} }}
                                      onMouseLeave={(e) => { try { e.currentTarget.pause(); } catch {} }}
                                      className={`w-full h-full object-cover ${isTrashView ? 'opacity-65' : ''}`}
                                    />
                                  ) : (
                                    <img
                                      src={imageUrl(img)}
                                      alt={img.filename}
                                      loading="lazy"
                                      onLoad={(e) => recordMediaDim(img.filename, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                                      className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-200 ${isTrashView ? 'opacity-65' : ''}`}
                                    />
                                  )}

                                  {/* Etiqueta de calidad / tipo */}
                                  <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
                                    {isVid ? (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-950/90 border border-indigo-400/40 text-[9px] font-bold text-indigo-200 uppercase">
                                        🎬 Video Loop
                                      </span>
                                    ) : quality?.tier === 'hd' ? (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/85 border border-emerald-400/40 text-[9px] font-bold text-emerald-300">
                                        HD · {quality.aspectLabel}
                                      </span>
                                    ) : quality?.needsSmartBlur ? (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/40 text-[9px] font-bold text-amber-200" title={quality.warning}>
                                        Auto-Blur · {dims.w}×{dims.h}
                                      </span>
                                    ) : null}
                                  </div>
                                </button>

                                {/* Acciones rápidas flotantes (solo en vista normal) */}
                                {!isTrashView && (
                                  <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                                    <button
                                      onClick={(e) => { e.stopPropagation(); toggleFavoritoMedia(img.filename); }}
                                      title={isFav ? 'Quitar de favoritos' : 'Marcar como favorito'}
                                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full backdrop-blur-md transition ${isFav ? 'bg-amber-500 text-zinc-950' : 'bg-black/60 text-zinc-300 hover:text-amber-300'}`}
                                    >
                                      <Star size={12} fill={isFav ? 'currentColor' : 'none'} />
                                    </button>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); pinImageAsDefaultBackground(img); }}
                                      title="Fijar como fondo predeterminado para todo el culto"
                                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full backdrop-blur-md transition ${isPinned ? 'bg-emerald-500 text-zinc-950' : 'bg-black/60 text-zinc-300 hover:text-emerald-300'}`}
                                    >
                                      <Pin size={11} />
                                    </button>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); enviarAPapelera(img); }}
                                      title="Mover a la Papelera"
                                      className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-600/85 hover:bg-red-500 text-white shadow transition"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </div>
                                )}

                                <div className="p-2">
                                  <div className="text-xs font-semibold text-zinc-200 truncate" title={img.filename}>{cleanImageName(img.filename)}</div>
                                  {isTrashView ? (
                                    <>
                                      <div className="text-[10px] text-zinc-500 truncate mt-0.5">Carpeta: {currentCat}</div>
                                      <div className="flex gap-1.5 mt-2">
                                        <button
                                          type="button"
                                          onClick={() => restaurarImagen(img)}
                                          className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition"
                                        >
                                          <RotateCcw size={11} /> Restaurar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => eliminarImagenDefinitivo(img)}
                                          className="px-2 py-1.5 rounded-lg bg-red-600/85 hover:bg-red-500 text-white text-[11px] font-bold transition"
                                          title="Borrar definitivamente del disco"
                                        >
                                          <Trash2 size={11} />
                                        </button>
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <select
                                        value={currentCat}
                                        onChange={(e) => moverImagenACarpeta(img, e.target.value)}
                                        onClick={(e) => e.stopPropagation()}
                                        title="Mover a otra carpeta"
                                        className="w-full mt-1 h-6 bg-zinc-950/70 border border-zinc-800 hover:border-zinc-600 rounded px-1.5 text-[10px] text-zinc-400 outline-none focus:border-emerald-500"
                                      >
                                        {userFolderNames.map((f) => (
                                          <option key={f} value={f} className="bg-zinc-900 text-zinc-200">
                                            📁 {f}
                                          </option>
                                        ))}
                                      </select>
                                      <div className="flex gap-1.5 mt-2">
                                        <button onClick={() => useImageAsBackground(img)} title="Usar como fondo de la letra" className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition whitespace-nowrap"><Image size={12} /> Fondo</button>
                                        <button onClick={() => projectImageOnly(img)} title="Proyectar solo el medio sin texto" className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-[11px] font-bold transition whitespace-nowrap"><Monitor size={12} /> Sola</button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h1 className="text-xl font-bold text-zinc-100 truncate">
                        {activeTab === 'canciones'
                          ? (cancionSeleccionada?.titulo || 'Selecciona una canción')
                          : `${selectedBook} ${selectedChapter}${modoBilingue ? ` · ${getEnglishBookName(selectedBook)} ${selectedChapter}` : ''}`}
                      </h1>
                      <p className="text-xs text-zinc-400 mt-1 truncate">
                        {activeTab === 'canciones'
                          ? `${cancionSeleccionada?.autor || 'Autor desconocido'}${cancionSeleccionada?.tono ? ` · ${cancionSeleccionada.tono}` : ''}`
                          : (modoBilingue ? 'Proyección Bilingüe: Español arriba · English (KJV) debajo' : 'Reina-Valera 1960')}
                      </p>
                    </div>
                    <div className="flex-shrink-0 flex gap-2">
                      {activeTab === 'biblias' && (
                        <button
                          type="button"
                          onClick={() => setShowSermonThemeModal(true)}
                          title="Proyectar título, tema o puntos del sermón"
                          className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 hover:text-white transition whitespace-nowrap"
                        >
                          <Type size={14} /> TEMA / PUNTOS
                        </button>
                      )}
                      {((activeTab === 'canciones' && cancionSeleccionada) || activeTab === 'biblias') && (
                        <button
                          onClick={agregarSeleccionActualALista}
                          title="Agregar a la lista de culto"
                          className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500 hover:text-white transition whitespace-nowrap"
                        >
                          <ListPlus size={14} /> AGREGAR A LISTA
                        </button>
                      )}
                      {activeTab === 'canciones' && cancionSeleccionada && (
                        <button
                          onClick={() => handleEditClick(cancionSeleccionada)}
                          className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-blue-500 hover:text-white transition whitespace-nowrap"
                        >
                          <Pencil size={14} /> EDITAR LETRA
                        </button>
                      )}
                    </div>
                  </div>
                  {(activeTab === 'canciones' ? selectedSongStanzas : currentChapterVerses).length > 0 ? (
                    (activeTab === 'canciones' ? selectedSongStanzas : currentChapterVerses).map((item, index) => {
                      const verseSegments =
                        activeTab === 'biblias' && segmentLongVerses ? segmentLongVerse(item, 155) : [item];
                      const isSelected = activeTab === 'canciones' ? (texto === item || textoConAcordes === item) : selectedVerse === index + 1;
                      const isOnAir =
                        (activeTab === 'canciones' && isSelected) ||
                        (activeTab === 'biblias' && (texto === item || verseSegments.includes(texto)));
                      const englishVerseText =
                        activeTab === 'biblias' && modoBilingue
                          ? (englishChapterVerses[index] || getEnglishVerseSync(selectedBook, selectedChapter, index + 1))
                          : '';
                      const stanzaHasChords = activeTab === 'canciones' && hasChords(item);
                      const displayLine = activeTab === 'canciones' ? stripChords(item) : item;
                      const sectionMeta = activeTab === 'canciones' ? selectedSongDetailedStanzas[index]?.tipo : null;
                      const isChorus = sectionMeta && /coro/i.test(sectionMeta);
                      const isBridge = sectionMeta && /(puente|pre-?coro|intro|final)/i.test(sectionMeta);
                      return (
                        <div
                          key={index}
                          data-verse-num={activeTab === 'biblias' ? index + 1 : undefined}
                          onClick={() => {
                            if (activeTab === 'canciones') {
                              proyectarEstrofa(cancionSeleccionada, index);
                            } else {
                              setSelectedVerse(index + 1);
                              if (verseSegments.length > 1) {
                                proyectarVersiculo(selectedBook, selectedChapter, index + 1, verseSegments[0], {
                                  partIdx: 0,
                                  totalParts: verseSegments.length,
                                  nextText: verseSegments[1],
                                  nextLabel: `${selectedBook} ${selectedChapter}:${index + 1} (2/${verseSegments.length})`,
                                });
                              } else {
                                proyectarVersiculo(selectedBook, selectedChapter, index + 1, item);
                              }
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.currentTarget.click();
                            }
                          }}
                          className={`relative w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${isOnAir ? 'border-emerald-500/70 bg-emerald-950/25 ring-1 ring-emerald-500/40 shadow-[0_0_24px_rgba(16,185,129,0.08)]' : isSelected ? 'border-teal-500/50 bg-teal-950/20' : 'border-white/[0.07] bg-white/[0.025] hover:border-white/[0.16] hover:bg-white/[0.045]'}`}
                        >
                          {isOnAir && (
                            <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500 text-emerald-950 text-[9px] font-extrabold uppercase tracking-widest shadow">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-950 animate-pulse" />
                              En pantalla
                            </span>
                          )}
                          <div className={`flex items-start gap-4 ${isOnAir ? 'pr-20' : ''}`}>
                            <span className="min-w-[28px] text-xs font-bold text-emerald-400/70">{index + 1}</span>
                            <div className="min-w-0 flex-1">
                              {activeTab === 'canciones' && (
                                <div className="flex items-center gap-2 mb-1.5">
                                  <span
                                    className={`text-[10px] font-bold uppercase tracking-[0.2em] px-2 py-0.5 rounded-full border ${
                                      isChorus
                                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                        : isBridge
                                        ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                                        : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300/90'
                                    }`}
                                  >
                                    {sectionMeta || `Estrofa ${index + 1}`}
                                  </span>
                                  {stanzaHasChords && (
                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                      Acordes Atril
                                    </span>
                                  )}
                                </div>
                              )}
                              <p className="text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap">{displayLine}</p>

                              {/* Segmentos ordenados para versículos bíblicos largos */}
                              {activeTab === 'biblias' && verseSegments.length > 1 && (
                                <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                                  {verseSegments.map((seg, sIdx) => {
                                    const segActive = texto === seg;
                                    const nextSeg = verseSegments[sIdx + 1] || '';
                                    const nextSegLabel = nextSeg
                                      ? `${selectedBook} ${selectedChapter}:${index + 1} (${sIdx + 2}/${verseSegments.length})`
                                      : '';
                                    return (
                                      <button
                                        key={sIdx}
                                        type="button"
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          setSelectedVerse(index + 1);
                                          proyectarVersiculo(selectedBook, selectedChapter, index + 1, seg, {
                                            partIdx: sIdx,
                                            totalParts: verseSegments.length,
                                            nextText: nextSeg,
                                            nextLabel: nextSegLabel,
                                          });
                                        }}
                                        className={`px-2 py-1 rounded-lg text-[11px] font-medium text-left transition border ${
                                          segActive
                                            ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 font-bold'
                                            : 'bg-white/[0.04] hover:bg-emerald-500/15 border-white/[0.08] text-zinc-300'
                                        }`}
                                      >
                                        <span className="font-mono text-[10px] text-emerald-300 mr-1.5">
                                          {sIdx + 1}/{verseSegments.length}
                                        </span>
                                        {seg.length > 52 ? `${seg.slice(0, 52)}…` : seg}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              {activeTab === 'biblias' && modoBilingue && (
                                bilingualModeType === 'palabra' && englishVerseText ? (
                                  <div className="mt-2 pt-2 border-t border-white/[0.06] flex flex-wrap gap-x-2.5 gap-y-1.5">
                                    {buildWordByWordPairs(item, englishVerseText).slice(0, 36).map((p, pIdx) => (
                                      <span key={pIdx} className="inline-flex flex-col items-center leading-tight">
                                        <span className="text-[11px] font-bold uppercase text-zinc-100">{p.es}</span>
                                        {p.en && (
                                          <span className="text-[9px] font-serif uppercase tracking-wider text-emerald-300/80">
                                            {p.en}
                                          </span>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-xs leading-relaxed text-teal-200/70 italic mt-2 pt-2 border-t border-white/[0.06] whitespace-pre-wrap">
                                    {englishVerseText || (loadingEnglishChapter ? 'Cargando traducción en inglés…' : 'Traducción en inglés no disponible offline (importa JSON o conecta internet).')}
                                  </p>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-5 rounded-3xl bg-zinc-800/40 border border-zinc-700 text-zinc-400">
                      {selectedSongLyrics ? (
                        <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">{stripChords(selectedSongLyrics)}</div>
                      ) : (
                        'No hay letra disponible para esta canción.'
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* COLUMNA 3: CONTROL Y PROYECCIÓN */}
          <aside className="w-88 min-w-[320px] max-w-[360px] flex-shrink-0 flex flex-col border-l border-white/[0.06] bg-[#0b0f17] p-4 gap-3 overflow-hidden">
            <PanelServicio
              onActivarItem={activarItemListaCulto}
              proyectorAbierto={proyectorAbierto}
              onToggleProyector={() => toggleAbrirProyector(false)}
              remoteActive={remoteStatus.running}
              remoteClientsCount={(remoteStatus.clients || []).length}
              onOpenRemoteSettings={abrirAjustesRemoto}
              onOpenPlanTab={() => setActiveTab('plan')}
              isGreyMode={isGreyMode}
            />
          </aside>

        </main>
      ))}

      {/* SECCIÓN DEDICADA: COPILOTO IA (siempre montada en segundo plano para no cortar el audio al cambiar de pestaña) */}
      <div className={activeTab === 'asistente' ? 'flex-1 flex overflow-hidden min-h-0' : 'hidden'}>
        <LiveAudioAssistant
          bibliaData={bibliaData}
          allSongs={fullSongsCatalog}
          activeSongStanzas={selectedSongStanzas}
          activeStanzaIndex={selectedSongStanzas.findIndex((s) => s === texto || (typeof s === 'object' && s?.texto === texto))}
          lastManualActionAt={lastManualActionAt}
          onProjectVerse={(esText, esRef) => {
            enviarTexto(esText, esRef, {
              textoSecundario: '',
              tituloSecundario: '',
              etiquetaSeccion: 'BIBLIA',
            });
          }}
          onOpenBibleVerse={(book, chapter, verse) => {
            setActiveTab('biblias');
            if (verse) {
              setPendingVerse(Number(verse));
              setSelectedVerse(Number(verse));
            }
            if (book) setSelectedBook(book);
            if (chapter) setSelectedChapter(Number(chapter));
          }}
          onProjectQuote={(quoteText, quoteTitle) => {
            enviarTexto(quoteText, quoteTitle, { etiquetaSeccion: 'MENSAJE' });
          }}
          onOpenMessage={(m) => {
            setActiveTab('mensajes');
            setExternalMensajeTarget({
              mensajeId: m?.mensaje_id || m?.id || null,
              numero: m?.numero ?? null,
              query: m?.query || (!m?.mensaje_id && !m?.id ? (m?.codigo || m?.titulo || '') : ''),
              ts: Date.now(),
            });
          }}
          onSelectSong={(song, projectFirst = false) => {
            if (!song) return;
            setActiveTab('canciones');
            setCancionSeleccionada(song);
            if (projectFirst) {
              proyectarEstrofa(song, 0, { manual: false });
              mostrarAviso(`🎵 Proyectando alabanza detectada: ${song.titulo}`);
            } else {
              mostrarAviso(`🎵 Alabanza abierta en cabina: ${song.titulo}`);
            }
          }}
          onSelectStanza={(idx) => {
            if (cancionSeleccionada && idx >= 0) {
              proyectarEstrofa(cancionSeleccionada, idx, { manual: false });
            }
          }}
          onAddToSetlist={(item) => {
            agregarAListaCulto(item);
            mostrarAviso(`Agregado a Lista de Culto: ${item.titulo}`);
          }}
          onTranscriptChunk={(chunk) => agregarTranscripcionBitacora(chunk)}
          onStatusChange={setAssistantStatus}
          controlRef={assistantControlRef}
          onOpenSummary={() => setShowResumenModal(true)}
          onNotify={mostrarAviso}
        />
        <aside className="w-88 min-w-[320px] max-w-[360px] flex-shrink-0 flex flex-col border-l border-white/[0.06] bg-[#0b0f17] p-4 gap-3 overflow-hidden">
          <PanelServicio
            onActivarItem={activarItemListaCulto}
            proyectorAbierto={proyectorAbierto}
            onToggleProyector={() => toggleAbrirProyector(false)}
            remoteActive={remoteStatus.running}
            remoteClientsCount={(remoteStatus.clients || []).length}
            onOpenRemoteSettings={abrirAjustesRemoto}
            onOpenPlanTab={() => setActiveTab('plan')}
            isGreyMode={isGreyMode}
          />
        </aside>
      </div>
      </div>
      </div>

      {/* Panel lateral vertical: Configuración (Estilos y Pantalla / Control Remoto WiFi / Acerca de & Respaldos) */}
      {showSettings && (
        <SettingsDrawer
          settingsTab={settingsTab}
          setSettingsTab={setSettingsTab}
          onClose={() => setShowSettings(false)}
          versionApp={versionApp}
          mostrarAviso={mostrarAviso}
          remoteStatus={remoteStatus}
          onToggleRemote={toggleRemoteServer}
          onUpdateRemotePin={updateRemotePin}
          onOpenWhatsNew={() => setShowWhatsNewModal(true)}
          onOpenOnboarding={() => setShowOnboarding(true)}
          uiScale={uiScale}
          onChangeUiScale={setUiScale}
        />
      )}

      {/* Modal automático de nueva actualización con detalle de cambios */}
      {showUpdateModal && (updateDisponible || updateListo) && (
        <UpdateModal
          mode="available"
          currentVersion={versionApp}
          updateInfo={updateDisponible}
          updateProgress={updateProgreso}
          updateReady={updateListo}
          onDownload={() => window.electronAPI?.downloadUpdate?.()}
          onInstall={() => window.electronAPI?.installUpdate?.()}
          onClose={() => setShowUpdateModal(false)}
        />
      )}

      {/* Modal informativo Qué hay de nuevo (se abre automáticamente tras actualizar o desde Acerca de) */}
      {showWhatsNewModal && !showUpdateModal && (
        <UpdateModal
          mode="whats-new"
          currentVersion={versionApp}
          onClose={() => setShowWhatsNewModal(false)}
        />
      )}

      {/* Modal: Nuevo Himnario */}
      {showHimnarioModal && (
        <div className="absolute inset-0 z-[60] bg-black/60 flex items-center justify-center" onClick={() => setShowHimnarioModal(false)}>
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl p-6 w-[360px] space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-zinc-100">Nuevo Himnario</h3>
            <input
              autoFocus
              type="text"
              value={nuevoHimnarioNombre}
              onChange={(e) => setNuevoHimnarioNombre(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') confirmarCrearHimnario(); if (e.key === 'Escape') setShowHimnarioModal(false); }}
              placeholder="Nombre del nuevo himnario..."
              className="w-full bg-zinc-800/60 border border-zinc-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowHimnarioModal(false)} className="px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-zinc-200 text-xs font-semibold transition">Cancelar</button>
              <button onClick={confirmarCrearHimnario} disabled={!nuevoHimnarioNombre.trim()} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-50">Crear</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Editor Visual Amigable de Canciones y Acordes (Clic en Palabra + Auto-combinar 2 líneas + YouTube/WhatsApp) */}
      {(showForm || editingSongIndex !== null) && (
        <SongEditorModal
          isEditing={editingSongIndex !== null}
          songTitle={songTitle}
          setSongTitle={setSongTitle}
          songAuthor={songAuthor}
          setSongAuthor={setSongAuthor}
          songNote={songNote}
          setSongNote={setSongNote}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          categories={categories}
          formDestination={formDestination}
          setFormDestination={setFormDestination}
          songbooks={songbooks}
          songLyrics={songLyrics}
          setSongLyrics={setSongLyrics}
          onSave={saveSong}
          onClose={() => { setShowForm(false); setEditingSongIndex(null); }}
          onNotify={mostrarAviso}
        />
      )}

      {/* Modal: Buscador de Fondos HD y Recursos de Enseñanza Bíblica */}
      {showOnlineMediaModal && (
        <OnlineMediaModal
          targetCategory={getTargetMediaFolder()}
          availableFolders={userFolderNames}
          onImported={(metadata) => {
            if (Array.isArray(metadata)) setImagesList(metadata);
          }}
          onUseImmediately={(entry) => {
            if (entry) {
              setSelectedImage(entry);
              useImageAsBackground(entry);
            }
          }}
          onClose={() => setShowOnlineMediaModal(false)}
          onNotify={mostrarAviso}
        />
      )}

      {/* Modal: Resumen Automático del Culto (PDF + WhatsApp) */}
      {showResumenModal && (
        <ResumenCultoModal
          onClose={() => setShowResumenModal(false)}
          onNotify={mostrarAviso}
        />
      )}

      {/* Modal: Modo Estudio Bíblico & Conexiones con Folletos */}
      {showSermonThemeModal && (
        <SermonThemeModal onClose={() => setShowSermonThemeModal(false)} />
      )}

      {showEstudioModal && (
        <EstudioBiblicoModal
          initialBook={selectedBook}
          initialChapter={selectedChapter}
          initialVerse={selectedVerse}
          initialVerseText={
            currentChapterVerses[selectedVerse - 1]?.text ||
            currentChapterVerses[selectedVerse - 1] ||
            ''
          }
          onClose={() => setShowEstudioModal(false)}
          onNotify={mostrarAviso}
        />
      )}

      {/* Modal: Guía Intuitiva de Primer Uso (Onboarding Interactivo) */}
      {showOnboarding && !showUpdateModal && !showWhatsNewModal && (
        <OnboardingModal
          onClose={() => setShowOnboarding(false)}
          onJumpToTab={(tab) => setActiveTab(tab)}
        />
      )}

      {chatToast && activeTab !== 'chat' && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-[75] w-[340px] max-w-[92vw] rounded-2xl bg-zinc-900/95 border border-emerald-500/45 shadow-2xl shadow-black/60 backdrop-blur-md p-3.5 text-zinc-100"
        >
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
              <MessageSquare size={15} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-bold text-emerald-300 truncate">{chatToast.from || 'Equipo'}</span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] uppercase text-zinc-300">
                  {CHAT_CHANNEL_LABELS[chatToast.channel]?.label || 'Todos'}
                </span>
                <span className="ml-auto font-mono text-[10px] text-zinc-400">{chatToast.hora}</span>
              </div>
              <p className="text-xs text-zinc-100 mt-1 line-clamp-2 break-words leading-relaxed">
                {chatToast.text}
              </p>
              <div className="flex items-center gap-2 mt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('chat');
                    setChatToast(null);
                    setUnreadChatCount(0);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition"
                >
                  Abrir chat
                </button>
                <button
                  type="button"
                  onClick={() => setChatToast(null)}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-[11px] font-semibold transition"
                >
                  Visto
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setChatToast(null)}
              className="text-zinc-500 hover:text-zinc-200 transition p-0.5"
              title="Cerrar aviso"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {aviso && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-[70] max-w-[90vw] px-4 py-2.5 rounded-xl bg-zinc-900/95 border border-amber-500/40 text-amber-200 text-sm shadow-2xl animate-in fade-in slide-in-from-bottom-2 line-clamp-2">
          {aviso}
        </div>
      )}
    </div>
    </div>
    </ServiceRecorderProvider>
  );
}

function RecordingHeaderPill({ onOpenRecorder }) {
  const recorder = useServiceRecorder();
  if (!recorder || !recorder.recording) return null;
  const { elapsedSec, currentPartName, splitToNextPart, stopRecording } = recorder;
  const nextPart =
    currentPartName === 'Alabanzas'
      ? 'Predicación'
      : currentPartName === 'Predicación'
      ? 'Oración y Cierre'
      : 'Alabanzas';

  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-950/75 border border-red-500/45 text-red-100 text-[11px] font-semibold shrink-0 shadow-[0_0_14px_rgba(239,68,68,0.2)]">
      <button
        type="button"
        onClick={onOpenRecorder}
        className="inline-flex items-center gap-1.5 hover:text-white transition"
        title="Grabación continua activa — clic para abrir consola de grabación"
      >
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
        <span className="font-mono font-bold tabular-nums">{formatRecDuration(elapsedSec)}</span>
        <span className="hidden xl:inline text-red-200/90 max-w-[95px] truncate">· {currentPartName}</span>
      </button>
      <button
        type="button"
        onClick={() => splitToNextPart(nextPart)}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 text-[10px] font-bold transition"
        title={`Cortar parte actual y pasar a «${nextPart}» sin detener el Culto Completo`}
      >
        <Scissors size={10} /> {nextPart.split(' ')[0]}
      </button>
      <button
        type="button"
        onClick={stopRecording}
        className="p-1 rounded bg-red-600/80 hover:bg-red-500 text-white transition"
        title="Detener grabación"
      >
        <Square size={10} />
      </button>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Operador />} />
      <Route path="/projector" element={<ProyectorView />} />
    </Routes>
  );
}