import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic, MonitorSpeaker, Sparkles, BookOpen, FileText, Play, ListPlus,
  Settings2, Trash2, Send, Volume2, Radio, Music, Zap, ExternalLink,
  AlertCircle, Cpu, ChevronLeft, ChevronRight, Link2, Crosshair,
} from 'lucide-react';
import { detectPrayerSpeech } from './sermonDetector';
import { detectActiveStanzaIndex } from './autoFollowEngine';
import {
  buildDeepgramStreamUrl,
  float32ToInt16PCM,
  parseDeepgramMessage,
} from './deepgramStream';
import {
  syncCopilotIndex,
  invalidateCopilotMessagesIndex,
  normalizeCopilotTranscript,
  queryCopilotCitationsAndReading,
  queryCopilotSongs,
  queryCopilotThemes,
  queryCopilotSemanticBible,
  queryCopilotMessages,
  matchSpokenMessages,
  getCopilotIndexStats,
  subscribeCopilotIndex,
} from './copilotLocalIndex';

const AUDIO_CFG_KEY = 'iclvd_live_audio_cfg_v1';

export const AUDIO_PROFILES = {
  voz: {
    id: 'voz',
    label: '🎙️ Voz / Predicación',
    shortLabel: 'Voz (Sin ruido)',
    desc: 'Supresión de ruido + filtro vocal (95–7600 Hz) + compresor de voz y ventanas continuas (2.2s–6.0s).',
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
    highpassHz: 95,
    lowpassHz: 7600,
    compressor: true,
    minMs: 2200,
    maxMs: 6000,
    overlapMs: 320,
    silenceThreshold: 2.8,
    silenceTicksNeeded: 4,
    vadEnergyPeak: 1.8,
  },
  mixto: {
    id: 'mixto',
    label: '🎵 Alabanza / Culto Mixto',
    shortLabel: 'Alabanza / Mixto',
    desc: 'Audio abierto sin supresión agresiva ni compresión dura para captar instrumentos y canto congregacional (1.65s–3.4s).',
    noiseSuppression: false,
    echoCancellation: false,
    autoGainControl: false,
    highpassHz: 0,
    lowpassHz: 0,
    compressor: false,
    minMs: 2600,
    maxMs: 7000,
    overlapMs: 360,
    silenceThreshold: 2.2,
    silenceTicksNeeded: 3,
    vadEnergyPeak: 2.0,
  },
};

export const LOCAL_IA_MODELS = {
  auto: {
    id: 'auto',
    label: 'Auto · Adaptativo según equipo',
  },
  tiny: {
    id: 'Xenova/whisper-tiny',
    label: 'Ligero · Rápido (~39 MB · Equipos básicos)',
  },
  base: {
    id: 'Xenova/whisper-base',
    label: 'Preciso · Equilibrado (~75 MB · Equipos medios/avanzados)',
  },
  small: {
    id: 'Xenova/whisper-small',
    label: 'Pro · Alta Precisión Español (~240 MB · Equipos potentes)',
  },
};

export function detectHardwareTier(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const cores = Number(nav?.hardwareConcurrency) || 4;
  const memory = Number(nav?.deviceMemory) || 0;
  if (cores <= 4 || (memory > 0 && memory <= 4)) {
    return 'tiny';
  }
  return 'base';
}

export function computeAdaptiveWindow(profile, avgRtf = 0) {
  const baseMin = profile?.minMs || 900;
  const baseMax = profile?.maxMs || 2300;
  if (!avgRtf || avgRtf <= 0) {
    return { minMs: baseMin, maxMs: baseMax };
  }
  // Equipo rápido: acorta ligeramente la ventana para detectar citas antes
  if (avgRtf <= 0.42) {
    return {
      minMs: Math.max(720, Math.round(baseMin * 0.88)),
      maxMs: Math.max(1850, Math.round(baseMax * 0.88)),
    };
  }
  // Equipo básico / cargado: amplía levemente para evitar acumulación en cola
  if (avgRtf >= 0.82) {
    return {
      minMs: Math.round(baseMin * 1.18),
      maxMs: Math.round(baseMax * 1.18),
    };
  }
  return { minMs: baseMin, maxMs: baseMax };
}

export function trimSilence16k(pcm, threshold = 0.0085, padSamples = 880) {
  if (!pcm || pcm.length === 0) return new Float32Array(0);
  let start = 0;
  while (start < pcm.length && Math.abs(pcm[start]) < threshold) {
    start += 1;
  }
  if (start >= pcm.length) return new Float32Array(0);

  let end = pcm.length - 1;
  while (end > start && Math.abs(pcm[end]) < threshold) {
    end -= 1;
  }
  const lo = Math.max(0, start - padSamples);
  const hi = Math.min(pcm.length, end + 1 + padSamples);
  return lo === 0 && hi === pcm.length ? pcm : pcm.slice(lo, hi);
}

import { VISION_PRO_TRANSCRIBE_URL, getProLicenseToken } from '../../utils/proLicense';

const WHISPER_PRESETS = {
  visionPro: {
    label: 'Vision Pro Cloud (Automático · Proxy)',
    endpoint: VISION_PRO_TRANSCRIBE_URL,
    model: 'whisper-large-v3-turbo',
  },
  local: {
    label: 'Whisper Local (Offline · 127.0.0.1:8080)',
    endpoint: 'http://127.0.0.1:8080/inference',
    model: 'whisper-1',
  },
  groq: {
    label: 'Groq Whisper Turbo (Gratis · Lee USB/Zoom)',
    endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
    model: 'whisper-large-v3-turbo',
  },
  openai: {
    label: 'OpenAI Whisper (API)',
    endpoint: 'https://api.openai.com/openai/v1/audio/transcriptions',
    model: 'whisper-1',
  },
};

export function resampleTo16k(floatChunks, inputSampleRate) {
  if (!floatChunks || floatChunks.length === 0) return new Float32Array(0);
  let totalLen = 0;
  for (const c of floatChunks) totalLen += c.length;
  if (totalLen === 0) return new Float32Array(0);

  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of floatChunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  if (!inputSampleRate || inputSampleRate === targetRate) return merged;

  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const srcIdx = i * ratio;
    const lo = Math.floor(srcIdx);
    const hi = Math.min(merged.length - 1, lo + 1);
    const frac = srcIdx - lo;
    out[i] = merged[lo] * (1 - frac) + merged[hi] * frac;
  }
  return out;
}

function getAdjacentBibleVerse(bibliaData, book, chapter, verse, delta) {
  if (!Array.isArray(bibliaData) || !book) return null;
  const bIdx = bibliaData.findIndex((b) => (b.book || b.nombre) === book);
  if (bIdx < 0) return null;
  const bObj = bibliaData[bIdx];
  const chaps = bObj.chapters || [];
  const cIdx = chaps.findIndex((c) => Number(c.chapter) === Number(chapter));
  if (cIdx < 0) return null;
  const verses = chaps[cIdx].verses || [];
  const nextV = Number(verse) + delta;

  if (nextV >= 1 && nextV <= verses.length) {
    return {
      book,
      chapter: Number(chapter),
      verse: nextV,
      text: verses[nextV - 1],
      ref: `${book} ${chapter}:${nextV}`,
      confidence: 'secuencia',
    };
  }
  if (delta > 0 && cIdx + 1 < chaps.length) {
    const nc = chaps[cIdx + 1];
    if (nc.verses?.length > 0) {
      return {
        book,
        chapter: Number(nc.chapter),
        verse: 1,
        text: nc.verses[0],
        ref: `${book} ${nc.chapter}:1`,
        confidence: 'secuencia',
      };
    }
  }
  if (delta < 0 && cIdx - 1 >= 0) {
    const pc = chaps[cIdx - 1];
    const lastIdx = (pc.verses?.length || 1) - 1;
    if (pc.verses?.length > 0) {
      return {
        book,
        chapter: Number(pc.chapter),
        verse: lastIdx + 1,
        text: pc.verses[lastIdx],
        ref: `${book} ${pc.chapter}:${lastIdx + 1}`,
        confidence: 'secuencia',
      };
    }
  }
  return null;
}

function loadAudioConfig() {
  try {
    const raw = window.localStorage.getItem(AUDIO_CFG_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveAudioConfig(cfg) {
  try {
    window.localStorage.setItem(AUDIO_CFG_KEY, JSON.stringify(cfg));
  } catch { /* ignore */ }
}

export default function LiveAudioAssistant({
  bibliaData = [],
  allSongs = [],
  activeSongStanzas = [],
  activeStanzaIndex = -1,
  lastManualActionAt = 0,
  onProjectVerse,
  onOpenBibleVerse,
  onProjectQuote,
  onOpenMessage,
  onSelectSong,
  onSelectStanza,
  onAddToSetlist,
  onTranscriptChunk,
  onNotify,
  onStatusChange,
  controlRef,
  onOpenSummary,
}) {
  const savedCfg = loadAudioConfig() || {};
  const [showConfig, setShowConfig] = useState(false);

  // Modo del asistente: 'sugerir' (Copiloto seguro) | 'auto-biblia' | 'auto-culto'
  const [autoMode, setAutoMode] = useState(savedCfg.autoMode || 'sugerir');
  // Etapa del culto: 'todo' | 'alabanza' | 'predicacion' | 'oracion'
  const [servicePhase, setServicePhase] = useState(savedCfg.servicePhase || 'todo');
  // Perfil de captura DSP: 'voz' (supresión ruido, baja latencia) | 'mixto' (alabanza/música)
  const [audioProfile, setAudioProfile] = useState(
    AUDIO_PROFILES[savedCfg.audioProfile] ? savedCfg.audioProfile : 'voz'
  );
  // Auto-enfoque en la sugerencia entrante (pausable con 1 clic o temporalmente si el usuario hace scroll)
  const [autoFocusEnabled, setAutoFocusEnabled] = useState(savedCfg.autoFocusEnabled ?? true);
  const [autoJumpOnDetect, setAutoJumpOnDetect] = useState(savedCfg.autoJumpOnDetect ?? false);
  const [manualScrollPauseUntil, setManualScrollPauseUntil] = useState(0);

  // Fuente de audio y motor de transcripción
  const [sourceMode, setSourceMode] = useState(savedCfg.sourceMode || 'mic'); // 'system' | 'mic'
  const [sttMode, setSttMode] = useState(
    ['local-ia', 'whisper', 'deepgram'].includes(savedCfg.sttMode) ? savedCfg.sttMode : 'local-ia'
  );
  const [deepgramApiKey, setDeepgramApiKey] = useState(savedCfg.deepgramApiKey || '');
  const [localModelTier, setLocalModelTier] = useState(
    LOCAL_IA_MODELS[savedCfg.localModelTier] ? savedCfg.localModelTier : 'auto'
  );
  const [resolvedAutoTier, setResolvedAutoTier] = useState(() => detectHardwareTier());
  const [lastLatencyMs, setLastLatencyMs] = useState(0);
  const [localModelProgress, setLocalModelProgress] = useState(null);
  const [localModelReady, setLocalModelReady] = useState(false);

  const effectiveTierKey = localModelTier === 'auto' ? resolvedAutoTier : localModelTier;
  const effectiveModelMeta = LOCAL_IA_MODELS[effectiveTierKey] || LOCAL_IA_MODELS.tiny;

  const [whisperPreset, setWhisperPreset] = useState(savedCfg.whisperPreset || 'groq');
  const [whisperEndpoint, setWhisperEndpoint] = useState(
    savedCfg.whisperEndpoint || WHISPER_PRESETS.groq.endpoint
  );
  const [whisperApiKey, setWhisperApiKey] = useState(savedCfg.whisperApiKey || '');
  const [whisperModel, setWhisperModel] = useState(
    savedCfg.whisperModel || WHISPER_PRESETS.groq.model
  );
  const [geminiApiKey, setGeminiApiKey] = useState(savedCfg.geminiApiKey || '');
  const [openaiApiKey, setOpenaiApiKey] = useState(savedCfg.openaiApiKey || '');
  // Detección bíblica y de voz restringida únicamente a español (ES) para mayor ligereza y precisión
  const language = 'es';
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(savedCfg.selectedDeviceId || '');

  // Estado de escucha en vivo
  const [listening, setListening] = useState(false);
  const [signalAlert, setSignalAlert] = useState(null);
  const signalHealthRef = useRef({ clipFrames: 0, lastSoundAt: Date.now(), alert: null });
  const [audioLevel, setAudioLevel] = useState(0);
  const [statusText, setStatusText] = useState('En espera');
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [capturedCount, setCapturedCount] = useState(0);
  const [manualInput, setManualInput] = useState('');

  // Sugerencias en 3 columnas + Temas conectados (Biblia ↔ Folletos)
  const [topics, setTopics] = useState([]);
  const [thematicConnections, setThematicConnections] = useState([]);
  const [bibleSuggestions, setBibleSuggestions] = useState([]);
  const [messageSuggestions, setMessageSuggestions] = useState([]);
  const [songSuggestions, setSongSuggestions] = useState([]);
  const [prayerDetected, setPrayerDetected] = useState(false);
  const [focusedVerseRef, setFocusedVerseRef] = useState('');
  const [focusedSongId, setFocusedSongId] = useState('');
  const [focusedMsgId, setFocusedMsgId] = useState('');

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const processorRef = useRef(null);
  const pcmBufferRef = useRef([]);
  const pcmTailRef = useRef(null);
  const pcmStartAtRef = useRef(0);
  const pcmSilenceTicksRef = useRef(0);
  const queuedPcmRef = useRef([]);
  const avgRtfRef = useRef(0);
  const slowRtfStreakRef = useRef(0);
  const cloudFailStreakRef = useRef(0);
  const cloudFallbackActiveRef = useRef(false);
  const captureNodeRef = useRef(null);
  const rafRef = useRef(null);
  const speechRef = useRef(null);
  const recorderCheckRef = useRef(null);
  const activeRecorderRef = useRef(null);
  const deepgramWsRef = useRef(null);
  const deepgramKeepAliveRef = useRef(null);
  const localWorkerRef = useRef(null);
  const localPendingRef = useRef(new Map());
  const localBusyRef = useRef(false);
  const currentEnergyRef = useRef(0);
  const peakEnergyRef = useRef(0);
  const listeningRef = useRef(false);
  const lastQueryRef = useRef('');
  const lastThemeQueryRef = useRef('');
  const lastAutoVerseRef = useRef('');
  const lastAutoJumpKeyRef = useRef('');
  const lastAutoStanzaTsRef = useRef(0);
  const topBibleCardRef = useRef(null);
  const topSongCardRef = useRef(null);
  const topMessageCardRef = useRef(null);

  // Persistir configuración de audio
  useEffect(() => {
    saveAudioConfig({
      autoMode,
      servicePhase,
      audioProfile,
      autoFocusEnabled,
      autoJumpOnDetect,
      sourceMode,
      sttMode,
      localModelTier,
      whisperPreset,
      whisperEndpoint,
      whisperApiKey,
      whisperModel,
      geminiApiKey,
      openaiApiKey,
      deepgramApiKey,
      language,
      selectedDeviceId,
    });
  }, [
    autoMode,
    servicePhase,
    audioProfile,
    autoFocusEnabled,
    autoJumpOnDetect,
    sourceMode,
    sttMode,
    localModelTier,
    whisperPreset,
    whisperEndpoint,
    whisperApiKey,
    whisperModel,
    geminiApiKey,
    openaiApiKey,
    deepgramApiKey,
    language,
    selectedDeviceId,
  ]);

  const applyWhisperPreset = (presetKey) => {
    setWhisperPreset(presetKey);
    const meta = WHISPER_PRESETS[presetKey];
    if (meta) {
      setWhisperEndpoint(meta.endpoint);
      setWhisperModel(meta.model);
    }
  };


  const pauseFocusOnManualScroll = () => {
    if (autoFocusEnabled) {
      setManualScrollPauseUntil(Date.now() + 8000);
    }
  };

  // Listar entradas de audio disponibles (Consola USB, interfaz, micrófono)
  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all.filter((d) => d.kind === 'audioinput');
      setAudioDevices(inputs);
      if (!selectedDeviceId && inputs.length > 0) {
        const usb = inputs.find((d) => /usb|codec|mixer|consola|behringer|yamaha|focusrite/i.test(d.label || ''));
        if (usb) setSelectedDeviceId(usb.deviceId);
      }
    } catch { /* ignore */ }
  }, [selectedDeviceId]);

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  // Notifica estado hacia la barra superior de App.jsx
  useEffect(() => {
    onStatusChange?.({
      listening,
      audioLevel,
      statusText,
      capturedCount,
      servicePhase,
      audioProfile,
      totalSuggestions: bibleSuggestions.length + messageSuggestions.length + songSuggestions.length,
    });
  }, [
    listening,
    audioLevel,
    statusText,
    capturedCount,
    servicePhase,
    audioProfile,
    bibleSuggestions.length,
    messageSuggestions.length,
    songSuggestions.length,
    onStatusChange,
  ]);

  // Sincronización automática en segundo plano del índice local normalizado (Biblia + Alabanzas + Folletos + Vocabulario)
  const [indexStats, setIndexStats] = useState(() => getCopilotIndexStats());

  useEffect(() => subscribeCopilotIndex(setIndexStats), []);

  useEffect(() => {
    if (Array.isArray(bibliaData) && bibliaData.length > 0) {
      syncCopilotIndex({ bibliaData });
    }
  }, [bibliaData]);

  useEffect(() => {
    syncCopilotIndex({ songs: allSongs || [] });
  }, [allSongs]);

  useEffect(() => {
    syncCopilotIndex({ mensajesApi: window.electronAPI?.mensajes });

    const handleMensajesUpdated = () => {
      lastThemeQueryRef.current = '';
      invalidateCopilotMessagesIndex(window.electronAPI?.mensajes);
    };

    const unsubIpc = window.electronAPI?.mensajes?.onUpdated?.(handleMensajesUpdated);
    window.addEventListener('iclvd:mensajes-updated', handleMensajesUpdated);
    return () => {
      if (typeof unsubIpc === 'function') unsubIpc();
      window.removeEventListener('iclvd:mensajes-updated', handleMensajesUpdated);
    };
  }, []);

  // Analiza el texto recién transcrito consultando el índice local normalizado (Biblia, Alabanzas, Folletos y Vocabulario)
  const analyzeTranscript = useCallback(async (fullText) => {
    const corrected = normalizeCopilotTranscript(String(fullText || '').slice(-650));
    if (!corrected) return;

    const isPrayerNow =
      servicePhase === 'oracion' || (servicePhase === 'todo' && detectPrayerSpeech(corrected));
    setPrayerDetected(isPrayerNow);

    // 1) Referencias bíblicas explícitas (O(1) sobre índice) + lectura bíblica en vivo (índice invertido)
    const { explicitRefs, liveReadingRefs, combinedVerses } = queryCopilotCitationsAndReading(
      corrected,
      bibliaData,
      servicePhase !== 'alabanza' && !isPrayerNow
    );

    // Protege cambios manuales recientes (operador / Remoto WiFi / Portal del Pastor) durante 12 s
    const recentlyControlledManually =
      Number(lastManualActionAt || 0) > 0 && Date.now() - Number(lastManualActionAt) < 12000;

    // 2) Auto Biblia (proyección automática solo en Español, respetando cambios manuales recientes)
    const autoCandidate =
      explicitRefs[explicitRefs.length - 1] ||
      (liveReadingRefs[0] && liveReadingRefs[0].confidence === 'lectura' && liveReadingRefs[0].score >= 0.72
        ? liveReadingRefs[0]
        : null);

    if (
      (autoMode === 'auto-biblia' || autoMode === 'auto-culto') &&
      autoCandidate &&
      onProjectVerse &&
      !isPrayerNow &&
      !recentlyControlledManually
    ) {
      if (autoCandidate.ref && autoCandidate.ref !== lastAutoVerseRef.current) {
        lastAutoVerseRef.current = autoCandidate.ref;
        onProjectVerse(autoCandidate.text, autoCandidate.ref, '', '');
        onNotify?.(`⚡ Auto Biblia (ES) proyectó: ${autoCandidate.ref}`);
      }
    }

    // 3) Detección de Alabanza cantada sobre índice incremental normalizado
    if (servicePhase !== 'predicacion' && !isPrayerNow && Array.isArray(allSongs) && allSongs.length > 0) {
      const detectedSongs = queryCopilotSongs(corrected, allSongs, 4);
      setSongSuggestions(detectedSongs);
      if (detectedSongs[0]?.song) {
        const sKey = String(detectedSongs[0].song.id || detectedSongs[0].song.titulo || '');
        setFocusedSongId(sKey);
        if (
          autoJumpOnDetect &&
          !recentlyControlledManually &&
          detectedSongs[0].confidence >= 70 &&
          sKey !== lastAutoJumpKeyRef.current
        ) {
          lastAutoJumpKeyRef.current = sKey;
          onSelectSong?.(detectedSongs[0].song, false);
        }
      }
    } else if (servicePhase === 'predicacion' || isPrayerNow) {
      setSongSuggestions([]);
    }

    // 3b) Auto-Follow de estrofas en la canción activa (solo en modo 'auto-culto', respetando cambios manuales)
    if (
      autoMode === 'auto-culto' &&
      servicePhase !== 'predicacion' &&
      !isPrayerNow &&
      !recentlyControlledManually &&
      Array.isArray(activeSongStanzas) &&
      activeSongStanzas.length > 1 &&
      onSelectStanza
    ) {
      const now = Date.now();
      if (now - lastAutoStanzaTsRef.current >= 2000) {
        const match = detectActiveStanzaIndex(corrected, activeSongStanzas, activeStanzaIndex);
        if (match && match.index !== activeStanzaIndex) {
          lastAutoStanzaTsRef.current = now;
          onSelectStanza(match.index);
          onNotify?.(`🎵 Auto-Estrofa avanzó a la diapositiva ${match.index + 1}`);
        }
      }
    }

    // 4) Si está en oración o solo alabanza, omitir sugerencias temáticas
    if (isPrayerNow || servicePhase === 'alabanza') {
      setTopics([]);
      setThematicConnections([]);
      setBibleSuggestions(combinedVerses.slice(0, 5));
      if (combinedVerses[0]?.ref) setFocusedVerseRef(combinedVerses[0].ref);
      if (isPrayerNow) setMessageSuggestions([]);
      return;
    }

    // 5) Cruce Temático Biblia ↔ Folletos y extracción de términos ponderados por vocabulario indexado
    const { detectedThemes, keywords, query } = queryCopilotThemes(corrected, bibliaData, 5, 2);
    setTopics(keywords);

    for (const th of detectedThemes) {
      for (const v of th.verses || []) {
        if (combinedVerses.length < 5 && !combinedVerses.some((e) => e.ref === v.ref)) {
          combinedVerses.push({ ...v, confidence: 'tema' });
        }
      }
    }

    const semanticQuery = query || detectedThemes[0]?.bibleQuery || '';
    if (semanticQuery && combinedVerses.length < 4 && (keywords.length >= 1 || detectedThemes.length > 0)) {
      try {
        const semantic = queryCopilotSemanticBible(semanticQuery, 4);
        for (const v of semantic) {
          const ref = `${v.libro} ${v.capitulo}:${v.numero}`;
          if (!combinedVerses.some((e) => e.ref === ref)) {
            combinedVerses.push({
              book: v.libro,
              chapter: v.capitulo,
              verse: v.numero,
              text: v.texto,
              ref,
              confidence: 'tema',
            });
          }
        }
      } catch { /* ignore */ }
    }

    const finalVerses = combinedVerses.slice(0, 5);
    setBibleSuggestions(finalVerses);
    if (finalVerses[0]?.ref) {
      setFocusedVerseRef(finalVerses[0].ref);
      const jumpKey = `bib:${finalVerses[0].ref}`;
      if (
        autoJumpOnDetect &&
        !recentlyControlledManually &&
        (finalVerses[0].confidence === 'exacta' || finalVerses[0].confidence === 'lectura') &&
        jumpKey !== lastAutoJumpKeyRef.current
      ) {
        lastAutoJumpKeyRef.current = jumpKey;
        onOpenBibleVerse?.(finalVerses[0].book, finalVerses[0].chapter, finalVerses[0].verse);
      }
    }

    // 6) Consulta de Folletos / Mensajes: títulos/códigos hablados desde índice local (< 1 ms) + FTS5 con caché LRU
    const primaryFolletoQuery = detectedThemes[0]?.folletoQuery || query;
    const directSpokenMsgs = matchSpokenMessages(corrected, 2);
    const spokenSig = directSpokenMsgs.map((m) => m.id).join(',');
    const themeSig = `${detectedThemes.map((t) => t.id).join(',')}|${primaryFolletoQuery}|${spokenSig}`;
    let loadedMessages = [];

    if ((primaryFolletoQuery || directSpokenMsgs.length > 0) && themeSig !== lastThemeQueryRef.current) {
      lastQueryRef.current = primaryFolletoQuery;
      lastThemeQueryRef.current = themeSig;
      try {
        loadedMessages = await queryCopilotMessages({
          transcript: corrected,
          folletoQuery: primaryFolletoQuery,
          mensajesApi: window.electronAPI?.mensajes,
          limit: 4,
        });
        if (loadedMessages.length > 0) {
          setMessageSuggestions(loadedMessages);
          const mKey = `${loadedMessages[0].mensaje_id || loadedMessages[0].id}-${loadedMessages[0].numero || 0}`;
          setFocusedMsgId(mKey);
        }
      } catch { /* ignore */ }
    }

    if (detectedThemes.length > 0) {
      setThematicConnections(
        detectedThemes.map((th, idx) => ({
          ...th,
          folletos: idx === 0 && loadedMessages.length ? loadedMessages.slice(0, 2) : [],
        }))
      );
    } else {
      setThematicConnections([]);
    }
  }, [
    bibliaData,
    allSongs,
    activeSongStanzas,
    activeStanzaIndex,
    autoMode,
    servicePhase,
    autoJumpOnDetect,
    onProjectVerse,
    onOpenBibleVerse,
    onSelectSong,
    onSelectStanza,
    onNotify,
    lastManualActionAt,
  ]);

  // Disparo inmediato (0 ms) para bloques transcritos finales; debounce ligero (45 ms) solo durante interimText
  useEffect(() => {
    const combined = `${transcript} ${interimText}`.trim();
    if (!combined) return;
    if (!interimText) {
      analyzeTranscript(combined);
      return undefined;
    }
    const t = setTimeout(() => analyzeTranscript(combined), 45);
    return () => clearTimeout(t);
  }, [transcript, interimText, analyzeTranscript]);

  // Auto-enfoque visual en la sugerencia entrante cuando el operador no está scrolleando manualmente
  useEffect(() => {
    if (!autoFocusEnabled || Date.now() < manualScrollPauseUntil) return;
    const opts = { behavior: 'smooth', block: 'nearest' };
    if (focusedVerseRef && topBibleCardRef.current) {
      topBibleCardRef.current.scrollIntoView(opts);
    }
  }, [focusedVerseRef, autoFocusEnabled, manualScrollPauseUntil]);

  useEffect(() => {
    if (!autoFocusEnabled || Date.now() < manualScrollPauseUntil) return;
    if (focusedSongId && topSongCardRef.current) {
      topSongCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusedSongId, autoFocusEnabled, manualScrollPauseUntil]);

  useEffect(() => {
    if (!autoFocusEnabled || Date.now() < manualScrollPauseUntil) return;
    if (focusedMsgId && topMessageCardRef.current) {
      topMessageCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusedMsgId, autoFocusEnabled, manualScrollPauseUntil]);

  const stopListening = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    setAudioLevel(0);
    currentEnergyRef.current = 0;
    peakEnergyRef.current = 0;
    pcmBufferRef.current = [];
    pcmTailRef.current = null;
    queuedPcmRef.current = null;
    setInterimText('');
    setStatusText('En espera');

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderCheckRef.current) {
      clearInterval(recorderCheckRef.current);
      recorderCheckRef.current = null;
    }
    if (activeRecorderRef.current) {
      try { activeRecorderRef.current.stop(); } catch { /* ignore */ }
      activeRecorderRef.current = null;
    }
    if (deepgramKeepAliveRef.current) {
      clearInterval(deepgramKeepAliveRef.current);
      deepgramKeepAliveRef.current = null;
    }
    if (deepgramWsRef.current) {
      try {
        deepgramWsRef.current.onopen = null;
        deepgramWsRef.current.onmessage = null;
        deepgramWsRef.current.onclose = null;
        deepgramWsRef.current.onerror = null;
        deepgramWsRef.current.close();
      } catch { /* ignore */ }
      deepgramWsRef.current = null;
    }
    if (processorRef.current) {
      try { processorRef.current.disconnect(); } catch { /* ignore */ }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (speechRef.current) {
      try { speechRef.current.onend = null; speechRef.current.stop(); } catch { /* ignore */ }
      speechRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch { /* ignore */ }
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => stopListening, [stopListening]);

  const ensureLocalWorker = useCallback(() => {
    if (localWorkerRef.current) return localWorkerRef.current;
    const worker = new Worker(new URL('./localWhisperWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type === 'progress' && msg.progress) {
        const p = msg.progress;
        if (p.status === 'progress' && typeof p.progress === 'number') {
          setLocalModelProgress({ pct: Math.round(p.progress), file: p.file || 'modelo Whisper' });
          setStatusText(`Descargando IA local (${Math.round(p.progress)}%)...`);
        } else if (p.status === 'ready') {
          setLocalModelProgress(null);
          setLocalModelReady(true);
        }
      } else if (msg.type === 'status' && msg.status === 'ready') {
        setLocalModelProgress(null);
        setLocalModelReady(true);
        if (listeningRef.current) {
          setStatusText(`Escuchando (${AUDIO_PROFILES[audioProfile]?.shortLabel || 'IA Local'})`);
        }
      } else if (msg.type === 'result' && msg.id) {
        const resolver = localPendingRef.current.get(msg.id);
        if (resolver) {
          localPendingRef.current.delete(msg.id);
          resolver.resolve({
            text: msg.text || '',
            inferenceMs: Number(msg.inferenceMs) || 0,
            audioMs: Number(msg.audioMs) || 0,
          });
        }
      } else if (msg.type === 'error') {
        if (msg.id && localPendingRef.current.has(msg.id)) {
          const resolver = localPendingRef.current.get(msg.id);
          localPendingRef.current.delete(msg.id);
          resolver.reject(new Error(msg.error || 'Error Whisper IA local'));
        } else if (msg.error) {
          setStatusText(msg.error);
        }
      }
    };
    localWorkerRef.current = worker;
    return worker;
  }, [audioProfile]);

  // Pre-calienta el modelo Whisper en segundo plano si ya está en caché local (elimina latencia inicial offline)
  useEffect(() => {
    if (sttMode !== 'local-ia' || typeof Worker === 'undefined' || typeof caches === 'undefined') return;
    let cancelled = false;
    caches.has('transformers-cache').then((hasCache) => {
      if (!cancelled && hasCache) {
        try {
          ensureLocalWorker().postMessage({ type: 'warmup', model: effectiveModelMeta.id });
        } catch { /* ignore */ }
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sttMode, effectiveModelMeta.id, ensureLocalWorker]);

  const sendPcmToWorker = useCallback((pcmFloat32, lang, modelId) => {
    const worker = ensureLocalWorker();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve, reject) => {
      localPendingRef.current.set(id, { resolve, reject });
      worker.postMessage(
        { type: 'transcribe', id, audio: pcmFloat32, language: lang, model: modelId },
        [pcmFloat32.buffer]
      );
    });
  }, [ensureLocalWorker]);

  // Captura directa PCM 16 kHz con recorte de silencios, traslape de borde y adaptación ligera según CPU
  const startDirectPcmLoop = useCallback((ctx, inputNode, activeProfId = audioProfile) => {
    const prof = AUDIO_PROFILES[activeProfId] || AUDIO_PROFILES.voz;
    const worker = ensureLocalWorker();
    if (localModelReady) {
      setStatusText(`Escuchando (${prof.shortLabel})`);
    } else {
      setStatusText(`Preparando ${effectiveModelMeta.label.split('·')[0].trim()}...`);
    }
    worker.postMessage({ type: 'warmup', model: effectiveModelMeta.id });

    // 2048 muestras a 16 kHz = 128 ms por callback (menor latencia de detección de pausa)
    const bufferSize = ctx.sampleRate <= 24000 ? 2048 : 4096;
    const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    inputNode.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    processorRef.current = processor;

    pcmBufferRef.current = [];
    pcmTailRef.current = null;
    pcmStartAtRef.current = Date.now();
    pcmSilenceTicksRef.current = 0;

    const flushPcmBuffer = async (pcmFloat32) => {
      const trimmed = trimSilence16k(pcmFloat32);
      if (!trimmed || trimmed.length < 3600) return;
      if (localBusyRef.current) {
        // Cola FIFO acotada (máx 10 segmentos) para no perder frases en discurso continuo
        if (!Array.isArray(queuedPcmRef.current)) queuedPcmRef.current = [];
        if (queuedPcmRef.current.length < 10) {
          queuedPcmRef.current.push(trimmed);
        }
        return;
      }
      localBusyRef.current = true;
      try {
        let nextPcm = trimmed;
        while (nextPcm && listeningRef.current) {
          const currentTierKey = localModelTier === 'auto' ? resolvedAutoTier : localModelTier;
          const currentModelId = (LOCAL_IA_MODELS[currentTierKey] || LOCAL_IA_MODELS.tiny).id;

          const res = await sendPcmToWorker(nextPcm, language, currentModelId);
          if (res.inferenceMs > 0) {
            setLastLatencyMs(res.inferenceMs);
            if (res.audioMs >= 650) {
              const rtf = res.inferenceMs / res.audioMs;
              avgRtfRef.current = avgRtfRef.current > 0 ? avgRtfRef.current * 0.65 + rtf * 0.35 : rtf;
              // En modo Auto, si el CPU tarda casi más que el tiempo real en 'base', baja a 'tiny' automáticamente
              if (localModelTier === 'auto' && currentTierKey === 'base' && rtf > 0.92) {
                slowRtfStreakRef.current += 1;
                if (slowRtfStreakRef.current >= 2) {
                  slowRtfStreakRef.current = 0;
                  setResolvedAutoTier('tiny');
                }
              } else {
                slowRtfStreakRef.current = 0;
              }
            }
          }

          const chunk = normalizeCopilotTranscript(res.text);
          if (chunk) {
            setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-20000));
            setCapturedCount((c) => c + 1);
            onTranscriptChunk?.(chunk);
          }
          setStatusText(`Escuchando (${prof.shortLabel})`);
          if (Array.isArray(queuedPcmRef.current) && queuedPcmRef.current.length > 0) {
            nextPcm = queuedPcmRef.current.shift();
          } else {
            nextPcm = null;
          }
        }
      } catch (err) {
        setStatusText(err?.message || 'Error al procesar audio local');
      } finally {
        localBusyRef.current = false;
      }
    };

    processor.onaudioprocess = (ev) => {
      if (!listeningRef.current) return;
      const channelData = ev.inputBuffer.getChannelData(0);
      pcmBufferRef.current.push(new Float32Array(channelData));

      let sq = 0;
      let clipped = 0;
      for (let i = 0; i < channelData.length; i += 4) {
        const x = channelData[i];
        sq += x * x;
        if (Math.abs(x) >= 0.985) clipped += 1;
      }
      const rms = Math.sqrt(sq / (channelData.length / 4)) * 260;
      {
        const h = signalHealthRef.current;
        const now = Date.now();
        h.clipFrames = clipped / (channelData.length / 4) > 0.015 ? h.clipFrames + 1 : 0;
        if (rms > 2) h.lastSoundAt = now;
        let next = null;
        if (h.clipFrames >= 3) next = 'sat';
        else if (now - h.lastSoundAt > 18000) next = 'silence';
        if (next !== h.alert) {
          h.alert = next;
          setSignalAlert(next);
        }
      }

      if (rms < prof.silenceThreshold) pcmSilenceTicksRef.current += 1;
      else pcmSilenceTicksRef.current = 0;

      const elapsed = Date.now() - pcmStartAtRef.current;
      const { minMs, maxMs } = computeAdaptiveWindow(prof, avgRtfRef.current);
      const hitSilencePause = elapsed >= minMs && pcmSilenceTicksRef.current >= prof.silenceTicksNeeded;
      const hitMaxWindow = elapsed >= maxMs;

      if (hitSilencePause || hitMaxWindow) {
        const hadVoice = peakEnergyRef.current >= prof.vadEnergyPeak;
        const segments = pcmTailRef.current
          ? [pcmTailRef.current, ...pcmBufferRef.current]
          : pcmBufferRef.current;

        pcmBufferRef.current = [];
        pcmStartAtRef.current = Date.now();
        pcmSilenceTicksRef.current = 0;
        peakEnergyRef.current = 0;

        if (hadVoice && segments.length > 0) {
          const pcm16k = resampleTo16k(segments, ctx.sampleRate);
          // Si cortó por tope de ventana (mitad de frase), conserva cola de traslape para no partir nombres de libros
          if (hitMaxWindow && !hitSilencePause && prof.overlapMs > 0) {
            const overlapSamples = Math.min(pcm16k.length, Math.round((prof.overlapMs / 1000) * 16000));
            pcmTailRef.current = overlapSamples > 0 ? pcm16k.slice(-overlapSamples) : null;
          } else {
            pcmTailRef.current = null;
          }
          flushPcmBuffer(pcm16k);
        } else {
          pcmTailRef.current = null;
        }
      }
    };
  }, [
    audioProfile,
    localModelTier,
    resolvedAutoTier,
    effectiveModelMeta,
    localModelReady,
    language,
    ensureLocalWorker,
    sendPcmToWorker,
    onTranscriptChunk,
  ]);

  // Ciclo para Whisper Cloud (Groq / OpenAI) adaptado al perfil de escucha activo
  const startCloudWhisperLoop = useCallback((audioStream) => {
    if (!window.MediaRecorder) {
      setStatusText('MediaRecorder no soportado');
      return;
    }
    const prof = AUDIO_PROFILES[audioProfile] || AUDIO_PROFILES.voz;
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    const launchSegment = () => {
      if (!listeningRef.current || !audioStream.active || cloudFallbackActiveRef.current) return;
      const chunks = [];
      let mr;
      try {
        mr = new MediaRecorder(audioStream, { mimeType });
      } catch {
        mr = new MediaRecorder(audioStream);
      }
      activeRecorderRef.current = mr;
      const startedAt = Date.now();
      let silenceTicks = 0;

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      mr.onstop = async () => {
        if (recorderCheckRef.current) {
          clearInterval(recorderCheckRef.current);
          recorderCheckRef.current = null;
        }
        const hadVoice = peakEnergyRef.current >= prof.vadEnergyPeak;
        peakEnergyRef.current = 0;

        if (listeningRef.current && audioStream.active && !cloudFallbackActiveRef.current) launchSegment();
        if (!hadVoice || chunks.length === 0 || cloudFallbackActiveRef.current) return;

        try {
          const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
          const ab = await blob.arrayBuffer();
          const audioBytes = new Uint8Array(ab);
          if (window.electronAPI?.transcribeAudio) {
            const res = await window.electronAPI.transcribeAudio({
              audioBytes,
              mimeType: blob.type,
              endpoint: whisperEndpoint,
              apiKey: whisperApiKey || (whisperEndpoint === VISION_PRO_TRANSCRIBE_URL ? getProLicenseToken() : ''),
              openaiApiKey,
              model: whisperModel,
              language,
            });
            if (cloudFallbackActiveRef.current || !listeningRef.current) return;
            if (res && res.ok && res.text) {
              cloudFailStreakRef.current = 0;
              const chunk = normalizeCopilotTranscript(res.text);
              if (chunk) {
                setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-20000));
                setCapturedCount((c) => c + 1);
                onTranscriptChunk?.(chunk);
              }
              setStatusText(`Escuchando (${prof.shortLabel} · Cloud)`);
            } else if (res && res.error) {
              cloudFailStreakRef.current += 1;
              const isRateLimit = /429/.test(String(res.error));
              if (
                res.shouldFallback &&
                (isRateLimit || cloudFailStreakRef.current >= 2) &&
                !cloudFallbackActiveRef.current &&
                audioCtxRef.current &&
                captureNodeRef.current &&
                listeningRef.current
              ) {
                cloudFallbackActiveRef.current = true;
                try { activeRecorderRef.current?.stop(); } catch { /* ignore */ }
                activeRecorderRef.current = null;
                if (recorderCheckRef.current) {
                  clearInterval(recorderCheckRef.current);
                  recorderCheckRef.current = null;
                }
                const reason = isRateLimit
                  ? 'Límite Groq alcanzado (429) · usando Whisper Local automáticamente'
                  : 'Cloud sin señal · usando Whisper Local (respaldo automático)';
                setStatusText(reason);
                onNotify?.(isRateLimit
                  ? 'Límite de cuota en la nube alcanzado: cambiado automáticamente a Whisper Local.'
                  : 'Sin conexión Cloud: cambiado automáticamente a Whisper Local para no detener el culto.');
                startDirectPcmLoop(audioCtxRef.current, captureNodeRef.current, audioProfile);
                return;
              }
              setStatusText(isRateLimit ? 'Límite de cuota Groq (429). Reintentando...' : res.error);
            }
          }
        } catch (err) {
          cloudFailStreakRef.current += 1;
          setStatusText(err?.message || 'Error al procesar audio');
        }
      };

      mr.start();

      const cloudMinMs = 8000;
      const cloudMaxMs = 12000;
      const cloudSilenceTicks = Math.max(6, prof.silenceTicksNeeded);

      recorderCheckRef.current = setInterval(() => {
        if (mr.state !== 'recording') return;
        const elapsed = Date.now() - startedAt;
        if (currentEnergyRef.current < prof.silenceThreshold) silenceTicks += 1;
        else silenceTicks = 0;

        if ((elapsed >= cloudMinMs && silenceTicks >= cloudSilenceTicks) || elapsed >= cloudMaxMs) {
          try { mr.stop(); } catch { /* ignore */ }
        }
      }, 180);
    };

    launchSegment();
  }, [audioProfile, whisperEndpoint, whisperApiKey, whisperModel, language, onTranscriptChunk, onNotify, startDirectPcmLoop]);

  // Motor Deepgram Streaming en tiempo real (WebSocket PCM16 16kHz, estilo Zoom)
  const startDeepgramStream = useCallback((ctx, inputNode, activeProfId) => {
    const prof = AUDIO_PROFILES[activeProfId] || AUDIO_PROFILES.voz;
    const key = String(deepgramApiKey || '').trim();
    if (!key) {
      setStatusText('Falta API Key de Deepgram · usando Whisper Local');
      onNotify?.('Configura tu API Key de Deepgram en Ajustes IA; usando Whisper Local mientras tanto.');
      startDirectPcmLoop(ctx, inputNode, activeProfId);
      return;
    }

    let ws;
    try {
      ws = new WebSocket(buildDeepgramStreamUrl({ model: 'nova-2', language: 'es' }), ['token', key]);
    } catch {
      setStatusText('No se pudo abrir Deepgram · usando Whisper Local');
      startDirectPcmLoop(ctx, inputNode, activeProfId);
      return;
    }
    deepgramWsRef.current = ws;

    const triggerFallback = (msg) => {
      if (cloudFallbackActiveRef.current || !listeningRef.current) return;
      cloudFallbackActiveRef.current = true;
      if (deepgramKeepAliveRef.current) {
        clearInterval(deepgramKeepAliveRef.current);
        deepgramKeepAliveRef.current = null;
      }
      if (deepgramWsRef.current) {
        try {
          deepgramWsRef.current.onclose = null;
          deepgramWsRef.current.onerror = null;
          deepgramWsRef.current.close();
        } catch { /* ignore */ }
        deepgramWsRef.current = null;
      }
      if (processorRef.current) {
        try { processorRef.current.disconnect(); } catch { /* ignore */ }
        processorRef.current.onaudioprocess = null;
        processorRef.current = null;
      }
      setInterimText('');
      setStatusText(msg);
      onNotify?.(msg);
      startDirectPcmLoop(ctx, inputNode, activeProfId);
    };

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (!listeningRef.current || ws.readyState !== WebSocket.OPEN) return;
      const input = ev.inputBuffer.getChannelData(0);
      const resampled = resampleTo16k([input], ctx.sampleRate);
      const pcm16 = float32ToInt16PCM(resampled);
      try {
        ws.send(pcm16.buffer);
      } catch { /* ignore */ }
    };

    ws.onopen = () => {
      setStatusText(`Escuchando (${prof.shortLabel} · Deepgram Tiempo Real)`);
      inputNode.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      processorRef.current = processor;

      deepgramKeepAliveRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'KeepAlive' })); } catch { /* ignore */ }
        }
      }, 8000);
    };

    ws.onmessage = (ev) => {
      if (!listeningRef.current || cloudFallbackActiveRef.current) return;
      const { text, isFinal } = parseDeepgramMessage(ev.data);
      if (!text) {
        if (!isFinal) setInterimText('');
        return;
      }
      if (isFinal) {
        setInterimText('');
        const chunk = normalizeCopilotTranscript(text);
        if (chunk) {
          setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-20000));
          setCapturedCount((c) => c + 1);
          onTranscriptChunk?.(chunk);
        }
      } else {
        setInterimText(text);
      }
    };

    ws.onerror = () => {
      triggerFallback('Deepgram sin conexión · usando Whisper Local automáticamente');
    };

    ws.onclose = () => {
      if (listeningRef.current && !cloudFallbackActiveRef.current) {
        triggerFallback('Conexión Deepgram cerrada · usando Whisper Local automáticamente');
      }
    };
  }, [deepgramApiKey, onNotify, onTranscriptChunk, startDirectPcmLoop]);

  // Motor Web Speech opcional
  const startWebSpeech = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatusText('Web Speech no disponible: usa Whisper IA Integrado');
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = language === 'en' ? 'en-US' : 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      let finals = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) finals += ` ${txt}`;
        else interim += ` ${txt}`;
      }
      if (interim.trim()) setInterimText(interim.trim());
      if (finals.trim()) {
        const cleanFinal = normalizeCopilotTranscript(finals);
        setInterimText('');
        setTranscript((prev) => `${prev} ${cleanFinal}`.trim().slice(-20000));
        setCapturedCount((c) => c + 1);
        onTranscriptChunk?.(cleanFinal);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'network') {
        setStatusText('Web Speech requiere internet. Cambia a Whisper IA Integrado.');
      }
    };

    rec.onend = () => {
      if (listeningRef.current) {
        try { rec.start(); } catch { /* ignore */ }
      }
    };

    speechRef.current = rec;
    try { rec.start(); } catch { /* ignore */ }
  }, [language, onTranscriptChunk]);

  const startListening = useCallback(async (profileOverride = null) => {
    const activeProfId =
      typeof profileOverride === 'string' && AUDIO_PROFILES[profileOverride]
        ? profileOverride
        : audioProfile;
    try {
      setStatusText('Conectando audio...');
      const prof = AUDIO_PROFILES[activeProfId] || AUDIO_PROFILES.voz;
      let rawStream;

      if (sourceMode === 'system') {
        rawStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        rawStream.getVideoTracks().forEach((vt) => {
          vt.stop();
          rawStream.removeTrack(vt);
        });
        if (rawStream.getAudioTracks().length === 0) {
          throw new Error('No se recibió audio del sistema. Verifica que Zoom o el PC tenga audio activo.');
        }
      } else {
        const audioConstraint = {
          ...(selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : {}),
          // Modo pasivo/compartido: sin DSP del SO ni ajuste de ganancia (convive con Zoom/ManyCam)
          noiseSuppression: false,
          echoCancellation: false,
          autoGainControl: false,
          googAutoGainControl: false,
          googAutoGainControl2: false,
          googEchoCancellation: false,
          googNoiseSuppression: false,
          googHighpassFilter: false,
        };
        rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      }

      streamRef.current = rawStream;
      listeningRef.current = true;
      signalHealthRef.current = { clipFrames: 0, lastSoundAt: Date.now(), alert: null };
      setSignalAlert(null);
      setListening(true);
      refreshDevices();

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      let ctx;
      try {
        ctx = new AudioCtx({ sampleRate: 16000, latencyHint: 'interactive' });
      } catch {
        ctx = new AudioCtx();
      }
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(rawStream);

      // Cadena DSP diferenciada por perfil:
      // - Voz/Predicación: paso-alto 95 Hz + paso-bajo 7600 Hz + compresor vocal suave
      // - Alabanza/Mixto: paso directo sin compresión agresiva para conservar instrumentos y coro
      let captureNode = source;
      if (prof.highpassHz > 0) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = prof.highpassHz;
        hp.Q.value = 0.7;
        captureNode.connect(hp);
        captureNode = hp;
      }
      if (prof.lowpassHz > 0 && ctx.sampleRate > prof.lowpassHz * 2) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = prof.lowpassHz;
        lp.Q.value = 0.7;
        captureNode.connect(lp);
        captureNode = lp;
      }
      if (prof.compressor && typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -24;
        comp.knee.value = 18;
        comp.ratio.value = 3.2;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;
        captureNode.connect(comp);
        captureNode = comp;
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      captureNode.connect(analyser);
      analyserRef.current = analyser;
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!listeningRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const avg = Math.min(100, Math.round((sum / dataArray.length) * 1.4));
        currentEnergyRef.current = avg;
        if (avg > peakEnergyRef.current) peakEnergyRef.current = avg;
        setAudioLevel(avg);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      captureNodeRef.current = captureNode;
      cloudFailStreakRef.current = 0;
      cloudFallbackActiveRef.current = false;

      if (sttMode === 'local-ia') {
        startDirectPcmLoop(ctx, captureNode, activeProfId);
      } else if (sttMode === 'deepgram') {
        setStatusText(`Conectando (${prof.shortLabel} · Deepgram Tiempo Real)...`);
        startDeepgramStream(ctx, captureNode, activeProfId);
      } else if (sttMode === 'whisper') {
        setStatusText(`Escuchando (${prof.shortLabel} · Cloud)`);
        startCloudWhisperLoop(rawStream);
      } else {
        setStatusText(`Escuchando (${prof.shortLabel} · Web Speech)`);
        startWebSpeech();
      }
    } catch (err) {
      stopListening();
      const msg = err?.message || 'No se pudo iniciar la captura de audio.';
      setStatusText(msg);
      onNotify?.(msg);
    }
  }, [
    sourceMode,
    selectedDeviceId,
    sttMode,
    audioProfile,
    refreshDevices,
    startDirectPcmLoop,
    startDeepgramStream,
    startCloudWhisperLoop,
    startWebSpeech,
    stopListening,
    onNotify,
  ]);

  // Permite cambiar entre Voz (Sin ruido) y Alabanza / Mixto incluso en caliente mientras escucha
  const handleSelectAudioProfile = useCallback((nextProfId) => {
    if (!AUDIO_PROFILES[nextProfId] || nextProfId === audioProfile) return;
    setAudioProfile(nextProfId);
    if (listeningRef.current && sourceMode !== 'system') {
      stopListening();
      setTimeout(() => {
        startListening(nextProfId);
      }, 60);
    }
  }, [audioProfile, sourceMode, stopListening, startListening]);

  // Al cambiar etapa rápida entre Alabanza y Predicación, sincroniza también el perfil de escucha en vivo
  const handleSelectPhase = useCallback((phaseId) => {
    setServicePhase(phaseId);
    if (phaseId === 'alabanza') handleSelectAudioProfile('mixto');
    else if (phaseId === 'predicacion') handleSelectAudioProfile('voz');
  }, [handleSelectAudioProfile]);

  // Expone toggle rápido para la barra superior de App.jsx
  useEffect(() => {
    if (controlRef) {
      controlRef.current = {
        toggle: () => (listeningRef.current ? stopListening() : startListening()),
        start: () => startListening(),
        stop: stopListening,
      };
    }
  }, [controlRef, startListening, stopListening]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const val = manualInput.trim();
    if (!val) return;
    const clean = normalizeCopilotTranscript(val);
    setTranscript((prev) => `${prev} ${clean}`.trim().slice(-20000));
    setCapturedCount((c) => c + 1);
    onTranscriptChunk?.(clean);
    setManualInput('');
  };

  const handleProjectSuggestedVerse = (v) => {
    setFocusedVerseRef(v.ref);
    onProjectVerse?.(v.text, v.ref, '', '');
  };

  // Permite seguir avanzando o retrocediendo en el versículo sugerido sin perder el hilo
  const handleStepSuggestedVerse = async (currentVerse, delta) => {
    const nextVerse = getAdjacentBibleVerse(
      bibliaData,
      currentVerse.book,
      currentVerse.chapter,
      currentVerse.verse,
      delta
    );
    if (!nextVerse) return;
    setBibleSuggestions((prev) => [nextVerse, ...prev.filter((item) => item.ref !== nextVerse.ref)].slice(0, 5));
    setFocusedVerseRef(nextVerse.ref);
    await handleProjectSuggestedVerse(nextVerse);
  };

  const handleProjectMessageQuote = (m) => {
    const mKey = `${m.mensaje_id || m.id}-${m.numero || 0}`;
    setFocusedMsgId(mKey);
    const fullText = String(m.texto_completo || m.snippet || m.titulo || '').replace(/\[\[|\]\]/g, '').trim();
    const title = `${m.codigo || ''} ${m.titulo || ''}${m.numero ? ` (Párr. ${m.numero})` : ''}`.trim();
    onProjectQuote?.(fullText, title);
  };

  const usingCustomUsbOrSystemWithWebSpeech =
    sttMode === 'webspeech' && (sourceMode === 'system' || Boolean(selectedDeviceId));

  const activeProfileMeta = AUDIO_PROFILES[audioProfile] || AUDIO_PROFILES.voz;
  const focusPausedByScroll = autoFocusEnabled && Date.now() < manualScrollPauseUntil;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080c12]">
      {/* Barra de control superior de la sección Copiloto IA */}
      <div className="px-5 py-3 border-b border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center gap-2.5 text-xs shrink-0">
        <button
          type="button"
          onClick={listening ? stopListening : () => startListening()}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold transition border ${
            listening
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
              : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/30 text-white'
          }`}
        >
          {listening ? <Radio size={14} className="animate-pulse text-emerald-300" /> : <MonitorSpeaker size={14} />}
          <span>{listening ? 'Detener Escucha' : 'Iniciar Copiloto IA'}</span>
        </button>

        {/* Perfiles claros de escucha (Voz con supresión vs Alabanza/Mixto) */}
        <div
          className="inline-flex items-center rounded-xl bg-white/[0.04] border border-white/[0.08] p-0.5"
          title="Cambia entre Voz limpia con supresión de ruido o Audio abierto para Alabanza y culto mixto"
        >
          {Object.values(AUDIO_PROFILES).map((prof) => (
            <button
              key={prof.id}
              type="button"
              disabled={listening && sourceMode === 'system'}
              onClick={() => handleSelectAudioProfile(prof.id)}
              title={
                listening && sourceMode === 'system'
                  ? `${prof.desc} (En audio del sistema detén y reinicia para cambiar)`
                  : prof.desc
              }
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                audioProfile === prof.id
                  ? prof.id === 'voz'
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-500/40'
                    : 'bg-amber-500/25 text-amber-200 border border-amber-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              } disabled:opacity-65`}
            >
              {prof.shortLabel}
            </button>
          ))}
        </div>

        {/* Modo de Automatización */}
        <div className="inline-flex items-center rounded-xl bg-white/[0.04] border border-white/[0.08] p-0.5">
          {[
            ['sugerir', 'Copiloto'],
            ['auto-biblia', 'Auto Biblia'],
            ['auto-culto', 'Auto Culto'],
          ].map(([modeId, label]) => (
            <button
              key={modeId}
              type="button"
              onClick={() => setAutoMode(modeId)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition inline-flex items-center gap-1 ${
                autoMode === modeId
                  ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {modeId !== 'sugerir' && <Zap size={10} />}
              {label}
            </button>
          ))}
        </div>

        {/* Etapa del Culto */}
        <div className="inline-flex items-center rounded-xl bg-white/[0.04] border border-white/[0.08] p-0.5">
          {[
            ['todo', 'Todo'],
            ['alabanza', '🎵 Alabanza'],
            ['predicacion', '📖 Predicación'],
            ['oracion', '🙏 Oración'],
          ].map(([phaseId, label]) => (
            <button
              key={phaseId}
              type="button"
              onClick={() => handleSelectPhase(phaseId)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                servicePhase === phaseId
                  ? phaseId === 'oracion'
                    ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40'
                    : 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
              title="Enfoca las sugerencias según la parte actual del servicio"
            >
              {label}
            </button>
          ))}
        </div>

        {/* Toggle Auto-Enfoque (pausable para respetar control manual) */}
        <button
          type="button"
          onClick={() => {
            setAutoFocusEnabled((v) => !v);
            setManualScrollPauseUntil(0);
          }}
          title={
            autoFocusEnabled
              ? 'Auto-Enfoque activo: resalta y posiciona cada nueva sugerencia para avanzar al instante (clic para pausar)'
              : 'Auto-Enfoque pausado: control 100% manual sin auto-scroll'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition ${
            autoFocusEnabled
              ? focusPausedByScroll
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
          }`}
        >
          <Crosshair size={12} />
          {autoFocusEnabled ? (focusPausedByScroll ? 'Enfoque (Manual)' : 'Auto-Enfoque') : 'Manual'}
        </button>

        {/* Nivel de señal (VU meter) */}
        <div className="flex items-center gap-2 min-w-[95px]">
          <Volume2 size={14} className={listening ? 'text-emerald-400' : 'text-zinc-500'} />
          <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 transition-all duration-75"
              style={{ width: `${audioLevel}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
            showConfig
              ? 'bg-white/[0.1] border-white/[0.2] text-white'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]'
          }`}
        >
          <Settings2 size={13} /> Ajustes IA
        </button>
      </div>

      {/* Estado / Latencia IA / Temas / Salto automático opcional */}
      <div className="px-5 py-2 border-b border-white/[0.06] bg-white/[0.012] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-2 overflow-hidden min-w-0">
          <span className="text-zinc-400 shrink-0">{statusText}</span>
          {listening && signalAlert && (
            <span className="text-amber-400 shrink-0 text-[11px] font-semibold">
              {signalAlert === 'sat'
                ? '⚠️ Señal saturada: baja la ganancia de consola/entrada'
                : '🔇 Silencio prolongado: revisa la entrada o usa respaldo ManyCam/USB'}
            </span>
          )}
          {sttMode === 'local-ia' && (listening || lastLatencyMs > 0) && (
            <span
              className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-200 text-[10px] font-mono shrink-0"
              title="Modelo Whisper activo y tiempo de transcripción del último fragmento"
            >
              {localModelTier === 'auto' ? `Auto→${effectiveTierKey.toUpperCase()}` : effectiveTierKey.toUpperCase()}
              {lastLatencyMs > 0 ? ` · ⚡ ${lastLatencyMs} ms` : ''}
            </span>
          )}
          {prayerDetected && (
            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-200 text-[10px] font-bold shrink-0">
              🙏 Oración detectada (sugerencias pausadas)
            </span>
          )}
          {topics.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <Sparkles size={11} className="text-emerald-400 shrink-0" />
              {topics.map((kw) => (
                <span
                  key={kw}
                  className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-medium capitalize shrink-0"
                >
                  {kw}
                </span>
              ))}
            </div>
          )}
        </div>

        <label
          className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer shrink-0"
          title="Si está activo, al detectar una cita exacta o alabanza cambia automáticamente a esa pestaña para que sigas avanzando"
        >
          <input
            type="checkbox"
            checked={autoJumpOnDetect}
            onChange={(e) => setAutoJumpOnDetect(e.target.checked)}
            className="accent-emerald-500"
          />
          Ir a vista al detectar
        </label>
      </div>

      {/* Panel de configuración de audio y potencia IA Local */}
      {showConfig && (
        <div className="px-5 py-3 border-b border-white/[0.08] bg-white/[0.025] space-y-2.5 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-zinc-400">
              <span>Fuente:</span>
              <select
                value={sourceMode}
                onChange={(e) => setSourceMode(e.target.value)}
                disabled={listening}
                className="bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-zinc-200"
              >
                <option value="mic">Consola USB / Micrófono</option>
                <option value="system">Audio del PC / Zoom</option>
              </select>
            </label>

            {sourceMode === 'mic' && audioDevices.length > 0 && (
              <label className="flex items-center gap-2 text-zinc-400">
                <span>Entrada:</span>
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={listening}
                  className="bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-zinc-200 max-w-[230px]"
                >
                  <option value="">Predeterminado</option>
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {(d.label || `Entrada de audio ${i + 1}`) + (/manycam/i.test(d.label || "") ? " (Respaldo ManyCam)" : "")}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="flex items-center gap-2 text-zinc-400">
              <span>Motor:</span>
              <select
                value={sttMode}
                onChange={(e) => setSttMode(e.target.value)}
                disabled={listening}
                className="bg-zinc-900 border border-emerald-500/30 rounded-lg px-2 py-1 text-emerald-200 font-semibold"
              >
                <option value="local-ia">Whisper IA Integrado (Offline · PCM Directo)</option>
                <option value="deepgram">Deepgram Streaming (Tiempo Real · tipo Zoom)</option>
                <option value="whisper">Whisper Cloud (Groq / OpenAI con API Key)</option>
                <option value="webspeech">Web Speech (Navegador)</option>
              </select>
            </label>

            {sttMode === 'local-ia' && (
              <label className="flex items-center gap-2 text-zinc-400">
                <Cpu size={13} className="text-emerald-400" />
                <span>Potencia IA:</span>
                <select
                  value={localModelTier}
                  onChange={(e) => setLocalModelTier(e.target.value)}
                  disabled={listening}
                  className="bg-zinc-900 border border-emerald-500/30 rounded-lg px-2 py-1 text-emerald-200 font-semibold"
                >
                  {Object.entries(LOCAL_IA_MODELS).map(([key, meta]) => (
                    <option key={key} value={key}>{meta.label}</option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center gap-2 text-zinc-400">
              <span>Idioma detección:</span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 font-semibold">
                Solo Español (ES)
              </span>
            </div>
          </div>

          <div className="text-[11px] text-sky-200/85 bg-sky-500/10 border border-sky-500/25 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Perfil activo — {activeProfileMeta.label}:</strong> {activeProfileMeta.desc}
            </span>
            <span className="font-mono text-[10px] text-emerald-300/90 shrink-0">
              {indexStats.updating ? '⟳ Sincronizando índice local…' : '✓ Índice local:'}{' '}
              {indexStats.bible.versesCount.toLocaleString('es-EC')} vers. ·{' '}
              {indexStats.songs.songsCount.toLocaleString('es-EC')} cantos ·{' '}
              {indexStats.messages.messagesCount.toLocaleString('es-EC')} folletos ·{' '}
              {indexStats.vocabulary.termsCount.toLocaleString('es-EC')} térm.
            </span>
          </div>

          {sttMode === 'local-ia' && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-200">
              <span>
                <strong>
                  IA Local Directa (
                  {localModelTier === 'auto'
                    ? `Auto → ${effectiveTierKey.toUpperCase()} (${effectiveModelMeta.id})`
                    : LOCAL_IA_MODELS[localModelTier]?.label}
                  ):
                </strong>{' '}
                Captura PCM 16 kHz directa con recorte de silencios y decodificación rápida para responder apenas se nombra la cita.
                {localModelReady ? ' Modelo cargado y listo (100% offline).' : ' Primera vez descarga una sola vez y queda offline.'}
              </span>
              {localModelProgress && (
                <div className="flex items-center gap-2 min-w-[180px]">
                  <div className="flex-1 h-2 bg-zinc-900 rounded-full overflow-hidden border border-emerald-500/30">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{ width: `${Math.min(100, Math.max(4, localModelProgress.pct || 0))}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-emerald-300">{localModelProgress.pct}%</span>
                </div>
              )}
            </div>
          )}

          {usingCustomUsbOrSystemWithWebSpeech && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
              <span className="flex items-center gap-1.5">
                <AlertCircle size={14} className="text-amber-400 shrink-0" />
                <strong>Nota:</strong> Web Speech en Electron ignora la consola USB y falla sin clave. Usa <strong>Whisper IA Integrado</strong>.
              </span>
              <button
                type="button"
                disabled={listening}
                onClick={() => setSttMode('local-ia')}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition"
              >
                Usar Whisper IA Integrado
              </button>
            </div>
          )}

          {sttMode === 'deepgram' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-semibold text-sky-300">
                Deepgram Nova-2 (WebSocket en vivo · palabra por palabra, sin cortes de 8–12 s):
              </span>
              <input
                type="password"
                value={deepgramApiKey}
                onChange={(e) => setDeepgramApiKey(e.target.value)}
                placeholder="API Key de Deepgram (console.deepgram.com)"
                aria-label="Clave API de Deepgram Streaming"
                className="flex-1 min-w-[240px] bg-zinc-900 border border-sky-500/35 rounded-lg px-2.5 py-1 text-zinc-200"
              />
            </div>
          )}

          {sttMode === 'whisper' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                value={whisperPreset}
                onChange={(e) => applyWhisperPreset(e.target.value)}
                className="bg-zinc-900 border border-emerald-500/30 rounded-lg px-2.5 py-1 text-emerald-200 font-semibold"
              >
                {Object.entries(WHISPER_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
              <input
                type="text"
                value={whisperEndpoint}
                onChange={(e) => setWhisperEndpoint(e.target.value)}
                placeholder="URL Whisper..."
                className="flex-1 min-w-[200px] bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1 text-zinc-200"
              />
              <input
                type="password"
                value={whisperApiKey}
                onChange={(e) => setWhisperApiKey(e.target.value)}
                placeholder="API Key (Groq gratis en console.groq.com)"
                className="w-56 bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1 text-zinc-200"
              />
              <input
                type="text"
                value={whisperModel}
                onChange={(e) => setWhisperModel(e.target.value)}
                placeholder="Modelo"
                className="w-40 bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1 text-zinc-200"
              />
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder="Gemini Key opcional (resúmenes largos)"
                aria-label="Clave API de Google Gemini opcional"
                className="w-56 bg-zinc-900 border border-purple-500/25 rounded-lg px-2.5 py-1 text-zinc-200"
              />
              <input
                type="password"
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder="OpenAI Key opcional (respaldo automático)"
                aria-label="Clave API de OpenAI opcional de respaldo"
                className="w-56 bg-zinc-900 border border-sky-500/25 rounded-lg px-2.5 py-1 text-zinc-200"
              />
            </div>
          )}
        </div>
      )}

      {/* Barra de descarga del modelo si está descargando fuera de Ajustes */}
      {!showConfig && localModelProgress && (
        <div className="px-5 py-2 bg-emerald-950/40 border-b border-emerald-500/20 flex items-center gap-3 text-xs text-emerald-200 shrink-0">
          <span>Descargando modelo IA local (primera vez):</span>
          <div className="flex-1 max-w-xs h-2 bg-zinc-900 rounded-full overflow-hidden border border-emerald-500/30">
            <div className="h-full bg-emerald-400 transition-all" style={{ width: `${Math.min(100, Math.max(4, localModelProgress.pct || 0))}%` }} />
          </div>
          <span className="font-mono font-bold">{localModelProgress.pct}%</span>
        </div>
      )}

      {/* Temas Conectados (Biblia ↔ Folletos) cuando el predicador desarrolla un tema sin citar */}
      {thematicConnections.length > 0 && (
        <div className="px-5 pt-3 shrink-0">
          <div className="rounded-2xl bg-gradient-to-r from-emerald-950/40 via-sky-950/35 to-teal-950/40 border border-emerald-500/30 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <span className="inline-flex items-center gap-1.5">
                <Link2 size={13} /> Temas Conectados (Biblia ↔ Folletos)
              </span>
              <span className="text-[10px] font-normal text-zinc-400">
                Propuesta automática por contexto predicado
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {thematicConnections.map((th) => (
                <div key={th.id} className="rounded-xl bg-black/35 border border-white/[0.08] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{th.title}</span>
                    <span className="text-[10px] text-emerald-300/80 capitalize truncate">
                      {th.matchedTerms.join(' · ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(th.verses || []).map((v) => (
                      <button
                        key={v.ref}
                        type="button"
                        onClick={() => handleProjectSuggestedVerse(v)}
                        title={`Proyectar ${v.ref}`}
                        className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-[10px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <BookOpen size={10} /> {v.ref}
                      </button>
                    ))}
                    {th.folletos?.length > 0 ? (
                      th.folletos.map((m, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onOpenMessage?.(m)}
                          title="Abrir este folleto y párrafo para continuar la lectura"
                          className="px-2 py-1 rounded-lg bg-teal-500/15 hover:bg-teal-500/30 border border-teal-500/35 text-teal-200 text-[10px] font-bold inline-flex items-center gap-1 transition max-w-[190px] truncate"
                        >
                          <FileText size={10} /> {m.codigo || m.titulo} {m.numero ? `§${m.numero}` : ''}
                        </button>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenMessage?.({ query: th.folletoQuery })}
                        className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-teal-500/20 border border-white/[0.1] text-zinc-200 text-[10px] font-semibold inline-flex items-center gap-1 transition"
                      >
                        <FileText size={10} /> Buscar folletos del tema
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Área principal: 3 Columnas limpias con Auto-Enfoque y secuencia directa */}
      <div className="flex-1 min-h-0 p-5 overflow-hidden grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Columna 1: Alabanzas Detectadas */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Music size={14} /> Alabanza Detectada
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{songSuggestions.length}</span>
          </div>
          <div
            onWheel={pauseFocusOnManualScroll}
            className="flex-1 overflow-y-auto custom-scrollbar space-y-2 pr-1"
          >
            {songSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                {servicePhase === 'predicacion' || prayerDetected
                  ? 'Detección de alabanzas pausada durante predicación u oración.'
                  : 'Cuando canten una alabanza aparecerá enfocada aquí para abrir o avanzar estrofas.'}
              </p>
            ) : (
              songSuggestions.map((item, idx) => {
                const sKey = String(item.song.id || item.song.titulo || '');
                const isFocused = idx === 0 && focusedSongId === sKey;
                return (
                  <div
                    key={`${item.song.titulo || item.song.ti}-${idx}`}
                    ref={idx === 0 ? topSongCardRef : undefined}
                    className={`p-3 rounded-xl border space-y-2.5 transition ${
                      isFocused
                        ? 'bg-amber-500/[0.14] border-amber-400/70 ring-1 ring-amber-400/40'
                        : 'bg-amber-500/[0.07] border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-100 truncate">
                        {item.song.titulo || item.song.ti}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 shrink-0">
                        {item.confidence}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onSelectSong && (
                        <button
                          type="button"
                          onClick={() => onSelectSong(item.song, false)}
                          className="flex-1 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition"
                        >
                          <ExternalLink size={11} /> Abrir y Seguir
                        </button>
                      )}
                      {onSelectSong && (
                        <button
                          type="button"
                          onClick={() => onSelectSong(item.song, true)}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                        >
                          <Play size={11} /> Proyectar
                        </button>
                      )}
                    </div>
                    {isFocused && activeSongStanzas.length > 1 && onSelectStanza && (
                      <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.08]">
                        <button
                          type="button"
                          disabled={activeStanzaIndex <= 0}
                          onClick={() => onSelectStanza(Math.max(0, activeStanzaIndex - 1))}
                          className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-zinc-200 disabled:opacity-40 inline-flex items-center gap-1"
                        >
                          <ChevronLeft size={11} /> Estrofa
                        </button>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {activeStanzaIndex >= 0 ? `${activeStanzaIndex + 1}/${activeSongStanzas.length}` : `${activeSongStanzas.length} bloques`}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectStanza(Math.min(activeSongStanzas.length - 1, Math.max(0, activeStanzaIndex + 1)))}
                          className="px-2 py-1 rounded bg-emerald-600/70 hover:bg-emerald-500 text-[10px] font-bold text-white inline-flex items-center gap-1"
                        >
                          Estrofa <ChevronRight size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Columna 2: Biblia con Auto-Enfoque y secuencia Anterior/Siguiente */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <BookOpen size={14} /> Biblia (Solo ES)
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{bibleSuggestions.length}</span>
          </div>
          <div
            onWheel={pauseFocusOnManualScroll}
            className="flex-1 overflow-y-auto custom-scrollbar space-y-2.5 pr-1"
          >
            {bibleSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                Esperando cita o lectura bíblica del pastor...
              </p>
            ) : (
              bibleSuggestions.map((v, idx) => {
                const isFocused = idx === 0 && focusedVerseRef === v.ref;
                return (
                  <div
                    key={v.ref}
                    ref={idx === 0 ? topBibleCardRef : undefined}
                    className={`p-3 rounded-xl border transition space-y-2 ${
                      isFocused
                        ? 'bg-emerald-950/35 border-emerald-400/75 ring-1 ring-emerald-400/40'
                        : 'bg-white/[0.035] border-white/[0.08] hover:border-emerald-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{v.ref}</span>
                      <span
                        className={`text-[9px] uppercase px-1.5 py-0.5 rounded font-bold ${
                          v.confidence === 'exacta'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : v.confidence === 'lectura'
                            ? 'bg-amber-500/20 text-amber-200'
                            : v.confidence === 'secuencia'
                            ? 'bg-sky-500/20 text-sky-200'
                            : 'bg-teal-500/15 text-teal-300'
                        }`}
                      >
                        {v.confidence === 'lectura' ? 'Lectura en vivo' : v.confidence}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 line-clamp-3 leading-relaxed">{v.text}</p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {onOpenBibleVerse && (
                        <button
                          type="button"
                          onClick={() => onOpenBibleVerse(v.book, v.chapter, v.verse)}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                          title="Ir a este versículo exacto en Biblia para seguir avanzando con flechas"
                        >
                          <ExternalLink size={10} /> Abrir
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectSuggestedVerse(v)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                      >
                        <Play size={10} /> Proyectar
                      </button>
                      {onAddToSetlist && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddToSetlist({
                              tipo: 'biblia',
                              titulo: v.ref,
                              subtitulo: v.text.slice(0, 60),
                              data: { libro: v.book, capitulo: v.chapter, versiculo: v.verse, texto: v.text },
                            })
                          }
                          className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/15 text-zinc-300 transition"
                          title="Agregar a lista de culto"
                        >
                          <ListPlus size={12} />
                        </button>
                      )}
                    </div>
                    {/* Controles de avance directo para seguir la lectura del capítulo */}
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => handleStepSuggestedVerse(v, -1)}
                        className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[10px] text-zinc-300 inline-flex items-center gap-1 transition"
                      >
                        <ChevronLeft size={11} /> Vers. ant.
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepSuggestedVerse(v, 1)}
                        className="px-2.5 py-1 rounded bg-emerald-600/75 hover:bg-emerald-500 text-[10px] font-bold text-white inline-flex items-center gap-1 transition"
                      >
                        Sig. vers. <ChevronRight size={11} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Columna 3: Folletos del Tema con apertura directa al párrafo */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-300">
              <FileText size={14} /> Folletos del Tema
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{messageSuggestions.length}</span>
          </div>
          <div
            onWheel={pauseFocusOnManualScroll}
            className="flex-1 overflow-y-auto custom-scrollbar space-y-2.5 pr-1"
          >
            {messageSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                Las citas más relevantes de los folletos aparecerán aquí según el tema predicado.
              </p>
            ) : (
              messageSuggestions.map((m, i) => {
                const mKey = `${m.mensaje_id || m.id}-${m.numero || 0}`;
                const isFocused = i === 0 && focusedMsgId === mKey;
                return (
                  <div
                    key={`${m.mensaje_id || m.id}-${m.numero || i}`}
                    ref={i === 0 ? topMessageCardRef : undefined}
                    className={`p-3 rounded-xl border transition space-y-2 ${
                      isFocused
                        ? 'bg-teal-950/35 border-teal-400/75 ring-1 ring-teal-400/40'
                        : 'bg-white/[0.035] border-white/[0.08] hover:border-teal-500/40'
                    }`}
                  >
                    <div className="text-xs font-bold text-white truncate">
                      {m.codigo ? `${m.codigo} · ` : ''}{m.titulo}
                      {m.numero ? ` (Párr. ${m.numero})` : ''}
                    </div>
                    {(m.snippet || m.texto_completo) && (
                      <p className="text-xs text-zinc-300 line-clamp-3 leading-relaxed">
                        {String(m.snippet || m.texto_completo).replace(/\[\[|\]\]/g, '')}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {onOpenMessage && (
                        <button
                          type="button"
                          onClick={() => onOpenMessage(m)}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                          title="Abrir este folleto directamente en el párrafo indicado para seguir con ↓"
                        >
                          <ExternalLink size={10} /> Abrir Párrafo
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMessageQuote(m)}
                        className="flex-1 py-1.5 rounded-lg bg-teal-600/85 hover:bg-teal-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                      >
                        <Play size={10} /> Proyectar
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Pie discreto: Analizador rápido + enlace al Resumen del Culto (donde se guarda la transcripción) */}
      <div className="px-5 py-3 border-t border-white/[0.07] bg-white/[0.015] flex flex-wrap items-center gap-3 shrink-0">
        <form onSubmit={handleManualSubmit} className="flex-1 min-w-[260px] flex items-center gap-2">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Probar o buscar frase/cita/tema (ej. 'Isaías 52 7' o 'fe en la promesa')..."
            className="flex-1 h-9 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500/60 outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-emerald-600/85 hover:bg-emerald-500 text-white text-xs font-bold transition shrink-0"
          >
            <Send size={12} /> Analizar
          </button>
        </form>

        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07]">
            <Mic size={11} className="inline mr-1 text-emerald-400" />
            {capturedCount} frases en Resumen
          </span>
          {onOpenSummary && (
            <button
              type="button"
              onClick={onOpenSummary}
              className="px-3 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/35 text-purple-200 font-semibold transition"
            >
              Ver Resumen y Puntos
            </button>
          )}
          {(transcript || interimText || thematicConnections.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setInterimText('');
                setTopics([]);
                setThematicConnections([]);
                setBibleSuggestions([]);
                setMessageSuggestions([]);
                setSongSuggestions([]);
                setFocusedVerseRef('');
                setFocusedSongId('');
                setFocusedMsgId('');
                lastQueryRef.current = '';
                lastThemeQueryRef.current = '';
              }}
              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 transition"
              title="Limpiar sugerencias actuales"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
