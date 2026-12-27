import { create } from 'zustand';

// Persistencia de la Lista de Culto en localStorage (manejo seguro de JSON).
// La clave se mantiene como 'proyektor_setlist' por compatibilidad con datos
// guardados por versiones anteriores de la aplicación.
const SETLIST_KEY = 'proyektor_setlist';
const PREFS_KEY = 'iclvd_projector_prefs_v1';
const PLAN_KEY = 'iclvd_service_plan_v1';
const BITACORA_KEY = 'iclvd_service_log_v1';
const FAVORITES_MEDIA_KEY = 'iclvd_media_favorites_v1';

const cargarJson = (key, fallback) => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : fallback;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const guardarJson = (key, value) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch { /* almacenamiento no disponible */ }
};

export const DEFAULT_STYLE_PREFS = {
  fuente: 'Montserrat, sans-serif',
  negrita: true,
  autoSize: true,
  tamanoLetra: 64,
  tamanoMaximoAuto: 112,
  mayusculas: true,
  colorTexto: '#ffffff',
  colorSombra: '#000000',
  sombraBlur: 22,
  sombraOpacidad: 85,
  interlineado: 1.18,
  paddingSuperior: 7,
  paddingLateral: 8,
  strokeWidth: 0,
  strokeColor: '#000000',
  alineacionVertical: 'center',
  alineacionHorizontal: 'center',
  iluminacion: 100,
  modoImagen: 'cover', // 'cover' | 'smart-blur' | 'contain' | 'fill'
  mostrarPieFoto: false,
  velocidadCintillo: 25,
  modoBilingue: false,
  bilingualModeType: 'bloque', // 'bloque' | 'palabra'
  ambientePreset: 'aurora-esmeralda',
  transicion: 'fade',
  mostrarBarraInferior: true,
  aspectRatio: 'auto', // 'auto' | '16:9' | '4:3'
  mostrarGuiasSeguras: false,
  modoVentanaProyector: 'pip', // 'pip' | 'ventana'
  fondoPredeterminado: '',
};

const PERSISTED_PREF_KEYS = Object.keys(DEFAULT_STYLE_PREFS);

const cargarPrefs = () => {
  const parsed = cargarJson(PREFS_KEY, {});
  return parsed && typeof parsed === 'object' ? parsed : {};
};

const guardarPrefs = (state) => {
  const out = {};
  for (const k of PERSISTED_PREF_KEYS) {
    if (state[k] !== undefined) out[k] = state[k];
  }
  guardarJson(PREFS_KEY, out);
};

const savedPrefs = cargarPrefs();
const savedSetlist = (() => {
  const list = cargarJson(SETLIST_KEY, []);
  return Array.isArray(list) ? list : [];
})();
const savedPlan = (() => {
  const plan = cargarJson(PLAN_KEY, {});
  return {
    horaInicio: plan?.horaInicio || '19:00',
    nombreServicio: plan?.nombreServicio || 'Servicio General',
    predicador: plan?.predicador || '',
    temaServicio: plan?.temaServicio || '',
    notasGenerales: plan?.notasGenerales || '',
  };
})();
const savedBitacora = (() => {
  const raw = cargarJson(BITACORA_KEY, null);
  const today = new Date().toISOString().slice(0, 10);
  if (raw && typeof raw === 'object' && raw.fecha === today) {
    return {
      fecha: today,
      iniciadoEn: raw.iniciadoEn || Date.now(),
      eventos: Array.isArray(raw.eventos) ? raw.eventos : [],
      transcripciones: Array.isArray(raw.transcripciones) ? raw.transcripciones : [],
      notasResumen: raw.notasResumen || '',
    };
  }
  return {
    fecha: today,
    iniciadoEn: Date.now(),
    eventos: [],
    transcripciones: [],
    notasResumen: '',
  };
})();
const savedFavoritesMedia = (() => {
  const arr = cargarJson(FAVORITES_MEDIA_KEY, []);
  return Array.isArray(arr) ? arr : [];
})();

const TELEPROMPTER_PREFS_KEY = 'iclvd_teleprompter_prefs_v1';
const savedTeleprompterPrefs = (() => {
  const prefs = cargarJson(TELEPROMPTER_PREFS_KEY, {});
  return prefs && typeof prefs === 'object' ? prefs : {};
})();

export function clampTeleprompterSpeed(speed) {
  const n = Number(speed);
  if (!Number.isFinite(n)) return 4.5;
  return Math.max(1.5, Math.min(14, Math.round(n * 10) / 10));
}

export function clampTeleprompterFontScale(scale) {
  const n = Number(scale);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0.75, Math.min(1.65, Math.round(n * 20) / 20));
}

const guardarTeleprompterPrefs = (tp) => {
  if (!tp) return;
  guardarJson(TELEPROMPTER_PREFS_KEY, {
    speedVhPerSec: clampTeleprompterSpeed(tp.speedVhPerSec),
    fontScale: clampTeleprompterFontScale(tp.fontScale),
  });
};

// Estado compartido del modo alternativo de Lectura Continua (desplazamiento vertical suave para folletos)
export const DEFAULT_TELEPROMPTER = {
  active: false,
  playing: false,
  mensajeId: null,
  titulo: '',
  codigo: '',
  parrafos: [],
  loop: false,
  speedVhPerSec: clampTeleprompterSpeed(savedTeleprompterPrefs.speedVhPerSec ?? 4.5),
  fontScale: clampTeleprompterFontScale(savedTeleprompterPrefs.fontScale ?? 1),
  anchorOffsetVh: 0,
  anchorTimestamp: 0,
  manualHoldUntil: 0,
  jumpToNumero: null,
  hasJumpAnchor: false,
  manualSeq: 0,
};

export function computeTeleprompterOffsetVh(tp, nowMs = Date.now()) {
  if (!tp || !tp.active) return 0;
  const base = Number(tp.anchorOffsetVh) || 0;
  const clampedBase = tp.hasJumpAnchor ? base : Math.max(0, base);
  if (!tp.playing || !tp.anchorTimestamp) return clampedBase;
  const effectiveStart = Math.max(tp.anchorTimestamp, Number(tp.manualHoldUntil) || 0);
  if (nowMs <= effectiveStart) return clampedBase;
  const elapsedSec = Math.max(0, (nowMs - effectiveStart) / 1000);
  const speed = clampTeleprompterSpeed(tp.speedVhPerSec);
  const next = clampedBase + elapsedSec * speed;
  return tp.hasJumpAnchor ? next : Math.max(0, next);
}

// Lista única y compartida de campos sincronizados entre Operador y Proyector (IPC + BroadcastChannel)
export const PROJECTOR_SYNC_KEYS = [
  'texto', 'titulo', 'textoSecundario', 'tituloSecundario', 'etiquetaSeccion',
  'fondo', 'ambientePreset', 'transicion', 'mostrarBarraInferior', 'modoBilingue', 'bilingualModeType',
  'isBlackout', 'showText', 'fuente', 'negrita', 'autoSize', 'tamanoLetra', 'tamanoMaximoAuto',
  'mayusculas', 'colorTexto', 'colorSombra', 'sombraBlur', 'sombraOpacidad', 'interlineado',
  'paddingSuperior', 'paddingLateral', 'strokeWidth', 'strokeColor',
  'alineacionVertical', 'alineacionHorizontal', 'aspectRatio', 'mostrarGuiasSeguras',
  'alertaEmergencia', 'preCulto', 'iluminacion', 'modoImagen', 'mostrarPieFoto', 'pieFoto', 'velocidadCintillo',
  'teleprompter',
];

export function extractProjectorPayload(state) {
  const payload = {};
  for (const key of PROJECTOR_SYNC_KEYS) {
    payload[key] = state[key];
  }
  return payload;
}

function classifyLogCategory(titulo = '', etiqueta = '', tono = '') {
  const et = String(etiqueta || '').toUpperCase();
  const ti = String(titulo || '');
  if (et.includes('PÁRR') || et.includes('MENSAJE') || /^\d{2}-\d{4}/.test(ti)) return 'mensaje';
  if (et.includes('BIBLIA') || et.includes('ES · EN') || /\b\d+:\d+\b/.test(ti)) return 'biblia';
  if (tono || et.includes('ESTROFA') || et.includes('CORO') || et.includes('PUENTE') || et.includes('VERSO')) return 'alabanza';
  if (et === 'SERVICIO') return 'segmento';
  return 'otro';
}

export const useStore = create((set) => ({
  texto: 'Dios te bendiga, eres Bienvenido',
  titulo: '',
  textoSecundario: '',
  tituloSecundario: '',
  etiquetaSeccion: '',
  // Metadatos adicionales para Stage Display / Atril de Músicos y Control Remoto
  textoConAcordes: '',
  tonoActual: '',
  siguienteTexto: '',
  siguienteEtiqueta: '',
  fondo: savedPrefs.fondoPredeterminado || '#05090b',
  fondoPredeterminado: savedPrefs.fondoPredeterminado || '',
  isBlackout: false,
  showText: true,

  // Opciones de estilo de proyección (panel Ajustes)
  fuente: savedPrefs.fuente ?? DEFAULT_STYLE_PREFS.fuente,
  negrita: savedPrefs.negrita ?? DEFAULT_STYLE_PREFS.negrita,
  autoSize: savedPrefs.autoSize ?? DEFAULT_STYLE_PREFS.autoSize,
  tamanoLetra: savedPrefs.tamanoLetra ?? DEFAULT_STYLE_PREFS.tamanoLetra,
  tamanoMaximoAuto: savedPrefs.tamanoMaximoAuto ?? DEFAULT_STYLE_PREFS.tamanoMaximoAuto,
  mayusculas: savedPrefs.mayusculas ?? DEFAULT_STYLE_PREFS.mayusculas,
  colorTexto: savedPrefs.colorTexto ?? DEFAULT_STYLE_PREFS.colorTexto,
  colorSombra: savedPrefs.colorSombra ?? DEFAULT_STYLE_PREFS.colorSombra,
  sombraBlur: savedPrefs.sombraBlur ?? DEFAULT_STYLE_PREFS.sombraBlur,
  sombraOpacidad: savedPrefs.sombraOpacidad ?? DEFAULT_STYLE_PREFS.sombraOpacidad,
  interlineado: savedPrefs.interlineado ?? DEFAULT_STYLE_PREFS.interlineado,
  paddingSuperior: savedPrefs.paddingSuperior ?? DEFAULT_STYLE_PREFS.paddingSuperior,
  paddingLateral: savedPrefs.paddingLateral ?? DEFAULT_STYLE_PREFS.paddingLateral,

  strokeWidth: savedPrefs.strokeWidth ?? DEFAULT_STYLE_PREFS.strokeWidth,
  strokeColor: savedPrefs.strokeColor ?? DEFAULT_STYLE_PREFS.strokeColor,
  alineacionVertical: savedPrefs.alineacionVertical ?? DEFAULT_STYLE_PREFS.alineacionVertical,
  alineacionHorizontal: savedPrefs.alineacionHorizontal ?? DEFAULT_STYLE_PREFS.alineacionHorizontal,
  aspectRatio: savedPrefs.aspectRatio ?? DEFAULT_STYLE_PREFS.aspectRatio,
  mostrarGuiasSeguras: savedPrefs.mostrarGuiasSeguras ?? DEFAULT_STYLE_PREFS.mostrarGuiasSeguras,
  modoVentanaProyector: savedPrefs.modoVentanaProyector ?? DEFAULT_STYLE_PREFS.modoVentanaProyector,

  modoBilingue: savedPrefs.modoBilingue ?? DEFAULT_STYLE_PREFS.modoBilingue,
  bilingualModeType: savedPrefs.bilingualModeType ?? DEFAULT_STYLE_PREFS.bilingualModeType,
  ambientePreset: savedPrefs.ambientePreset ?? DEFAULT_STYLE_PREFS.ambientePreset,
  transicion: savedPrefs.transicion ?? DEFAULT_STYLE_PREFS.transicion,
  mostrarBarraInferior: savedPrefs.mostrarBarraInferior ?? DEFAULT_STYLE_PREFS.mostrarBarraInferior,

  iluminacion: savedPrefs.iluminacion ?? DEFAULT_STYLE_PREFS.iluminacion,
  modoImagen: savedPrefs.modoImagen ?? DEFAULT_STYLE_PREFS.modoImagen,
  mostrarPieFoto: savedPrefs.mostrarPieFoto ?? DEFAULT_STYLE_PREFS.mostrarPieFoto,
  pieFoto: '',
  velocidadCintillo: savedPrefs.velocidadCintillo ?? DEFAULT_STYLE_PREFS.velocidadCintillo,

  favoritosMedia: savedFavoritesMedia,
  toggleFavoritoMedia: (filename) => set((state) => {
    const exists = state.favoritosMedia.includes(filename);
    const favoritosMedia = exists
      ? state.favoritosMedia.filter((f) => f !== filename)
      : [...state.favoritosMedia, filename];
    guardarJson(FAVORITES_MEDIA_KEY, favoritosMedia);
    return { favoritosMedia };
  }),

  setEstado: (nuevoEstado) => {
    set((state) => {
      const actualizacion = typeof nuevoEstado === 'function' ? nuevoEstado(state) : nuevoEstado;
      const activatingAmbient =
        actualizacion &&
        typeof actualizacion.ambientePreset === 'string' &&
        actualizacion.ambientePreset !== 'ninguno' &&
        actualizacion.fondo === undefined;
      const next = {
        ...state,
        ...actualizacion,
        ...(activatingAmbient
          ? { fondo: '#05090b', pieFoto: '', fondoPredeterminado: '', isBlackout: false }
          : {}),
      };
      guardarPrefs(next);
      return next;
    });
  },

  aplicarAmbiente: (presetId) => {
    set((state) => {
      const id = String(presetId || 'ninguno');
      const next = {
        ...state,
        ambientePreset: id,
        fondo: '#05090b',
        fondoPredeterminado: '',
        pieFoto: '',
        isBlackout: false,
      };
      guardarPrefs(next);
      return next;
    });
  },

  quitarFondo: () => {
    set((state) => {
      const next = {
        ...state,
        fondo: '#05090b',
        ambientePreset: 'ninguno',
        fondoPredeterminado: '',
        pieFoto: '',
        isBlackout: false,
      };
      guardarPrefs(next);
      return next;
    });
  },

  resetEstilos: () => {
    set((state) => {
      const next = { ...state, ...DEFAULT_STYLE_PREFS };
      guardarPrefs(next);
      return next;
    });
  },

  fijarFondoPredeterminado: (fondo) => {
    set((state) => {
      const val = String(fondo || '');
      const isCustomImage = val.includes('url(');
      const next = {
        ...state,
        fondoPredeterminado: val,
        ...(val ? { fondo: val, isBlackout: false } : {}),
        ...(isCustomImage ? { ambientePreset: 'ninguno' } : {}),
      };
      guardarPrefs(next);
      return next;
    });
  },

  enviarTexto: (texto, nuevoTitulo = '', opciones = {}) => {
    const opts = opciones && typeof opciones === 'object' ? opciones : {};
    set((state) => {
      const nextState = {
        texto,
        titulo: nuevoTitulo,
        textoSecundario: opts.textoSecundario || '',
        tituloSecundario: opts.tituloSecundario || '',
        etiquetaSeccion: opts.etiquetaSeccion || '',
        textoConAcordes: opts.textoConAcordes !== undefined ? opts.textoConAcordes : texto,
        tonoActual: opts.tonoActual || '',
        siguienteTexto: opts.siguienteTexto || '',
        siguienteEtiqueta: opts.siguienteEtiqueta || '',
        showText: true,
        isBlackout: false,
        ...(state.teleprompter?.active
          ? {
              teleprompter: {
                ...DEFAULT_TELEPROMPTER,
                speedVhPerSec: state.teleprompter.speedVhPerSec,
              },
            }
          : {}),
      };

      // Registro automático en la bitácora del servicio (sin duplicar elementos consecutivos)
      const cleanText = String(texto || '').trim();
      const cleanTitle = String(nuevoTitulo || '').trim();
      if (cleanText && !opts.omitirBitacora) {
        const tipo = opts.tipoBitacora || classifyLogCategory(cleanTitle, opts.etiquetaSeccion, opts.tonoActual);
        const now = Date.now();
        const prev = state.bitacoraCulto.eventos;
        const last = prev[prev.length - 1];
        const isDuplicateSong = tipo === 'alabanza' && cleanTitle && prev.some((e) => e.tipo === 'alabanza' && e.titulo === cleanTitle);
        const isSameAsLast = last && last.titulo === cleanTitle && last.texto === cleanText;

        if (!isSameAsLast && !isDuplicateSong) {
          const entry = {
            id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
            ts: now,
            hora: new Date(now).toTimeString().slice(0, 5),
            tipo,
            titulo: cleanTitle || cleanText.slice(0, 60),
            texto: cleanText.slice(0, 600),
            tono: opts.tonoActual || '',
          };
          const eventos = [...prev, entry].slice(-250);
          const bitacoraCulto = { ...state.bitacoraCulto, eventos };
          guardarJson(BITACORA_KEY, bitacoraCulto);
          nextState.bitacoraCulto = bitacoraCulto;
        }
      }

      return nextState;
    });
  },

  setFondo: (fondo) => {
    set((state) => {
      const next = {
        ...state,
        fondo,
        ambientePreset: 'ninguno',
        isBlackout: false,
      };
      guardarPrefs(next);
      return next;
    });
  },

  toggleBlackout: () => set((state) => ({ isBlackout: !state.isBlackout })),
  toggleText: () => set((state) => ({ showText: !state.showText })),

  // Bitácora del Culto (para Resumen Automático y Exportación en PDF)
  bitacoraCulto: savedBitacora,

  agregarTranscripcionBitacora: (texto) => set((state) => {
    const clean = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2) return {};
    const prev = state.bitacoraCulto.transcripciones || [];
    const now = Date.now();
    const hora = new Date(now).toTimeString().slice(0, 5);
    const last = prev[prev.length - 1];

    // Evita repetir el mismo fragmento consecutivo
    if (last && (last.texto === clean || last.texto.endsWith(clean))) return {};

    let transcripciones;
    // Une fragmentos consecutivos del mismo minuto en un párrafo continuo
    if (last && last.hora === hora && last.texto.length < 900) {
      const merged = `${last.texto} ${clean}`.replace(/\s+/g, ' ').trim();
      transcripciones = [
        ...prev.slice(0, -1),
        { ...last, ts: now, texto: merged },
      ];
    } else {
      transcripciones = [
        ...prev,
        { id: `${now}-${Math.random().toString(36).slice(2, 5)}`, ts: now, hora, texto: clean },
      ].slice(-240);
    }

    const bitacoraCulto = { ...state.bitacoraCulto, transcripciones };
    guardarJson(BITACORA_KEY, bitacoraCulto);
    return { bitacoraCulto };
  }),

  setNotasResumenBitacora: (notasResumen) => set((state) => {
    const bitacoraCulto = { ...state.bitacoraCulto, notasResumen: String(notasResumen || '') };
    guardarJson(BITACORA_KEY, bitacoraCulto);
    return { bitacoraCulto };
  }),

  limpiarBitacora: () => {
    const fresh = {
      fecha: new Date().toISOString().slice(0, 10),
      iniciadoEn: Date.now(),
      eventos: [],
      transcripciones: [],
      notasResumen: '',
    };
    guardarJson(BITACORA_KEY, fresh);
    set({ bitacoraCulto: fresh });
  },

  // Lista de Culto / Plan de Servicio con horarios, duración y responsables
  listaCulto: savedSetlist,
  planServicio: savedPlan,

  setPlanServicio: (patch) => set((state) => {
    const planServicio = { ...state.planServicio, ...patch };
    guardarJson(PLAN_KEY, planServicio);
    return { planServicio };
  }),

  agregarAListaCulto: (item) => set((state) => {
    const defaultDuracion = item.tipo === 'alabanza' ? 5 : item.tipo === 'mensaje' ? 35 : item.tipo === 'biblia' ? 3 : 10;
    const listaCulto = [
      ...state.listaCulto,
      {
        duracionMin: defaultDuracion,
        responsable: '',
        notas: '',
        ...item,
        id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    ];
    guardarJson(SETLIST_KEY, listaCulto);
    return { listaCulto };
  }),

  actualizarItemListaCulto: (id, patch) => set((state) => {
    const listaCulto = state.listaCulto.map((it) => (it.id === id ? { ...it, ...patch } : it));
    guardarJson(SETLIST_KEY, listaCulto);
    return { listaCulto };
  }),

  quitarDeListaCulto: (id) => set((state) => {
    const listaCulto = state.listaCulto.filter((it) => it.id !== id);
    guardarJson(SETLIST_KEY, listaCulto);
    return { listaCulto };
  }),

  moverItemListaCulto: (id, direccion) => set((state) => {
    const idx = state.listaCulto.findIndex((it) => it.id === id);
    if (idx === -1) return {};
    const nuevoIdx = idx + direccion;
    if (nuevoIdx < 0 || nuevoIdx >= state.listaCulto.length) return {};
    const lista = [...state.listaCulto];
    const [item] = lista.splice(idx, 1);
    lista.splice(nuevoIdx, 0, item);
    guardarJson(SETLIST_KEY, lista);
    return { listaCulto: lista };
  }),

  reordenarListaCulto: (fromIndex, toIndex) => set((state) => {
    const len = state.listaCulto.length;
    if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len || fromIndex === toIndex) {
      return {};
    }
    const lista = [...state.listaCulto];
    const [moved] = lista.splice(fromIndex, 1);
    lista.splice(toIndex, 0, moved);
    guardarJson(SETLIST_KEY, lista);
    return { listaCulto: lista };
  }),

  vaciarListaCulto: () => {
    guardarJson(SETLIST_KEY, []);
    set({ listaCulto: [] });
  },

  reemplazarListaCulto: (items) => {
    const lista = (Array.isArray(items) ? items : []).map((it, i) => ({
      duracionMin: it?.duracionMin ?? 5,
      responsable: it?.responsable ?? '',
      notas: it?.notas ?? '',
      ...it,
      id: it && it.id ? it.id : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${i}`,
    }));
    guardarJson(SETLIST_KEY, lista);
    set({ listaCulto: lista });
  },

  // Temporizador de escenario / predicación (visible en cabina y en Stage Display remoto)
  stageTimer: {
    running: false,
    durationSec: 1800,
    remainingSec: 1800,
    label: 'Predicación',
    endsAt: null,
  },
  setStageTimer: (patch) => set((state) => ({
    stageTimer: typeof patch === 'function' ? patch(state.stageTimer) : { ...state.stageTimer, ...patch },
  })),

  // Alerta de emergencia (ticker en vivo sobre el proyector)
  alertaEmergencia: { visible: false, texto: '' },
  setAlertaEmergencia: (alerta) => set((state) => ({
    alertaEmergencia: typeof alerta === 'function'
      ? { ...state.alertaEmergencia, ...alerta(state.alertaEmergencia) }
      : { ...state.alertaEmergencia, ...alerta },
  })),

  // Cuenta regresiva Pre-Culto en el proyector
  preCulto: {
    active: false,
    titulo: 'El servicio comenzará en breve',
    subtitulo: 'Bienvenidos al Tabernáculo',
    durationSec: 300,
    endsAt: null,
  },
  setPreCulto: (patch) => set((state) => ({
    preCulto: typeof patch === 'function'
      ? { ...state.preCulto, ...patch(state.preCulto) }
      : { ...state.preCulto, ...patch },
  })),

  // Modo alternativo de Lectura Continua (desplazamiento vertical suave para mensajes/folletos)
  teleprompter: { ...DEFAULT_TELEPROMPTER },

  startTeleprompter: ({ mensajeId = null, titulo = '', codigo = '', parrafos = [], startNumero = null, speedVhPerSec, fontScale, autoPlay = true, loop = false }) => set((state) => {
    const cleanParrafos = Array.isArray(parrafos)
      ? parrafos
          .filter((p) => p && String(p.texto || '').trim())
          .map((p, idx) => ({ numero: p.numero ?? idx + 1, texto: String(p.texto).trim() }))
      : [];
    if (cleanParrafos.length === 0) return {};

    const now = Date.now();
    const speed = clampTeleprompterSpeed(
      speedVhPerSec ?? state.teleprompter?.speedVhPerSec ?? DEFAULT_TELEPROMPTER.speedVhPerSec
    );
    const scale = clampTeleprompterFontScale(
      fontScale ?? state.teleprompter?.fontScale ?? DEFAULT_TELEPROMPTER.fontScale
    );
    const fullTitle = `${codigo ? `${codigo} ` : ''}${titulo || ''}`.trim();
    const nextTp = {
      active: true,
      playing: Boolean(autoPlay),
      mensajeId,
      titulo: String(titulo || ''),
      codigo: String(codigo || ''),
      parrafos: cleanParrafos,
      loop: Boolean(loop),
      speedVhPerSec: speed,
      fontScale: scale,
      anchorOffsetVh: 0,
      anchorTimestamp: now,
      manualHoldUntil: 0,
      jumpToNumero: startNumero != null ? Number(startNumero) : -1,
      hasJumpAnchor: startNumero != null,
      manualSeq: (state.teleprompter?.manualSeq || 0) + 1,
    };
    guardarTeleprompterPrefs(nextTp);
    return {
      titulo: fullTitle,
      etiquetaSeccion: 'LECTURA CONTINUA',
      showText: true,
      isBlackout: false,
      teleprompter: nextTp,
    };
  }),

  toggleTeleprompterPlay: () => set((state) => {
    const tp = state.teleprompter;
    if (!tp?.active) return {};
    const now = Date.now();
    const currentVh = computeTeleprompterOffsetVh(tp, now);
    return {
      teleprompter: {
        ...tp,
        playing: !tp.playing,
        anchorOffsetVh: currentVh,
        anchorTimestamp: now,
        manualHoldUntil: 0,
        jumpToNumero: null,
      },
    };
  }),

  setTeleprompterSpeed: (nextSpeed) => set((state) => {
    const tp = state.teleprompter || DEFAULT_TELEPROMPTER;
    const speed = clampTeleprompterSpeed(nextSpeed);
    const now = Date.now();
    const currentVh = tp.active ? computeTeleprompterOffsetVh(tp, now) : 0;
    const nextTp = {
      ...tp,
      speedVhPerSec: speed,
      anchorOffsetVh: currentVh,
      anchorTimestamp: now,
      manualHoldUntil: 0,
      jumpToNumero: null,
    };
    guardarTeleprompterPrefs(nextTp);
    return { teleprompter: nextTp };
  }),

  setTeleprompterFontScale: (nextScale) => set((state) => {
    const tp = state.teleprompter || DEFAULT_TELEPROMPTER;
    const fontScale = clampTeleprompterFontScale(nextScale);
    const now = Date.now();
    const currentVh = tp.active ? computeTeleprompterOffsetVh(tp, now) : 0;
    const nextTp = {
      ...tp,
      fontScale,
      anchorOffsetVh: currentVh,
      anchorTimestamp: now,
      jumpToNumero: null,
    };
    guardarTeleprompterPrefs(nextTp);
    return { teleprompter: nextTp };
  }),

  nudgeTeleprompter: (deltaVh) => set((state) => {
    const tp = state.teleprompter;
    if (!tp?.active) return {};
    const now = Date.now();
    const currentVh = computeTeleprompterOffsetVh(tp, now);
    const nextVh = currentVh + (Number(deltaVh) || 0);
    const holdUntil = tp.playing ? now + 1350 : 0;
    return {
      teleprompter: {
        ...tp,
        anchorOffsetVh: tp.hasJumpAnchor ? nextVh : Math.max(0, nextVh),
        anchorTimestamp: holdUntil || now,
        manualHoldUntil: holdUntil,
        jumpToNumero: null,
        manualSeq: (tp.manualSeq || 0) + 1,
      },
    };
  }),

  jumpTeleprompterToParagraph: (numero) => set((state) => {
    const tp = state.teleprompter;
    if (!tp?.active) return {};
    const targetNum = Number(numero);
    if (!Number.isFinite(targetNum)) return {};
    const now = Date.now();
    return {
      teleprompter: {
        ...tp,
        anchorOffsetVh: 0,
        anchorTimestamp: tp.playing ? now + 1100 : now,
        manualHoldUntil: tp.playing ? now + 1100 : 0,
        jumpToNumero: targetNum,
        hasJumpAnchor: true,
        manualSeq: (tp.manualSeq || 0) + 1,
      },
    };
  }),

  resetTeleprompterPosition: () => set((state) => {
    const tp = state.teleprompter;
    if (!tp?.active) return {};
    const now = Date.now();
    return {
      teleprompter: {
        ...tp,
        anchorOffsetVh: 0,
        anchorTimestamp: now,
        manualHoldUntil: 0,
        jumpToNumero: -1,
        hasJumpAnchor: false,
        manualSeq: (tp.manualSeq || 0) + 1,
      },
    };
  }),

  stopTeleprompter: () => set((state) => ({
    teleprompter: {
      ...DEFAULT_TELEPROMPTER,
      speedVhPerSec: state.teleprompter?.speedVhPerSec ?? DEFAULT_TELEPROMPTER.speedVhPerSec,
      fontScale: state.teleprompter?.fontScale ?? DEFAULT_TELEPROMPTER.fontScale,
    },
  })),
}));
