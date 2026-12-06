import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic, MonitorSpeaker, Sparkles, BookOpen, FileText, Play, ListPlus,
  Settings2, Trash2, Send, Volume2, Radio, Music, Zap, ExternalLink,
  AlertCircle, Cpu,
} from 'lucide-react';
import {
  detectBibleReferences,
  extractSermonTopics,
  correctChurchSpeech,
  detectPrayerSpeech,
} from './sermonDetector';
import { detectSungSong, detectActiveStanzaIndex } from './autoFollowEngine';
import { getEnglishBookName, getEnglishVerseAsync } from '../biblia/bilingualBible';
import { suggestBible, matchLiveBibleReading } from '../../searchBible';

const AUDIO_CFG_KEY = 'iclvd_live_audio_cfg_v1';

const LOCAL_IA_MODELS = {
  tiny: {
    id: 'Xenova/whisper-tiny',
    label: 'Ligero · Rápido (~39 MB)',
  },
  base: {
    id: 'Xenova/whisper-base',
    label: 'Preciso · Equilibrado (~75 MB)',
  },
  small: {
    id: 'Xenova/whisper-small',
    label: 'Pro · Alta Precisión Español (~240 MB)',
  },
};

const WHISPER_PRESETS = {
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
  modoBilingue = false,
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

  // Fuente de audio y motor de transcripción
  const [sourceMode, setSourceMode] = useState(savedCfg.sourceMode || 'mic'); // 'system' | 'mic'
  const [sttMode, setSttMode] = useState(savedCfg.sttMode === 'whisper' ? 'whisper' : 'local-ia');
  const [localModelTier, setLocalModelTier] = useState(
    LOCAL_IA_MODELS[savedCfg.localModelTier] ? savedCfg.localModelTier : 'base'
  );
  const [localModelProgress, setLocalModelProgress] = useState(null);
  const [localModelReady, setLocalModelReady] = useState(false);

  const [whisperPreset, setWhisperPreset] = useState(savedCfg.whisperPreset || 'groq');
  const [whisperEndpoint, setWhisperEndpoint] = useState(
    savedCfg.whisperEndpoint || WHISPER_PRESETS.groq.endpoint
  );
  const [whisperApiKey, setWhisperApiKey] = useState(savedCfg.whisperApiKey || '');
  const [whisperModel, setWhisperModel] = useState(
    savedCfg.whisperModel || WHISPER_PRESETS.groq.model
  );
  const [language, setLanguage] = useState(savedCfg.language || 'es');
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(savedCfg.selectedDeviceId || '');

  // Estado de escucha en vivo
  const [listening, setListening] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [statusText, setStatusText] = useState('En espera');
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [capturedCount, setCapturedCount] = useState(0);
  const [manualInput, setManualInput] = useState('');

  // Sugerencias en 3 columnas
  const [topics, setTopics] = useState([]);
  const [bibleSuggestions, setBibleSuggestions] = useState([]);
  const [messageSuggestions, setMessageSuggestions] = useState([]);
  const [songSuggestions, setSongSuggestions] = useState([]);
  const [prayerDetected, setPrayerDetected] = useState(false);

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const rafRef = useRef(null);
  const speechRef = useRef(null);
  const recorderCheckRef = useRef(null);
  const activeRecorderRef = useRef(null);
  const localWorkerRef = useRef(null);
  const localPendingRef = useRef(new Map());
  const localBusyRef = useRef(false);
  const currentEnergyRef = useRef(0);
  const peakEnergyRef = useRef(0);
  const listeningRef = useRef(false);
  const lastQueryRef = useRef('');
  const lastAutoVerseRef = useRef('');
  const lastAutoStanzaTsRef = useRef(0);

  // Persistir configuración de audio
  useEffect(() => {
    saveAudioConfig({
      autoMode,
      servicePhase,
      sourceMode,
      sttMode,
      localModelTier,
      whisperPreset,
      whisperEndpoint,
      whisperApiKey,
      whisperModel,
      language,
      selectedDeviceId,
    });
  }, [
    autoMode,
    servicePhase,
    sourceMode,
    sttMode,
    localModelTier,
    whisperPreset,
    whisperEndpoint,
    whisperApiKey,
    whisperModel,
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
      totalSuggestions: bibleSuggestions.length + messageSuggestions.length + songSuggestions.length,
    });
  }, [
    listening,
    audioLevel,
    statusText,
    capturedCount,
    servicePhase,
    bibleSuggestions.length,
    messageSuggestions.length,
    songSuggestions.length,
    onStatusChange,
  ]);

  // Analiza el texto recién transcrito y actualiza las 3 columnas según la etapa del culto
  const analyzeTranscript = useCallback(async (fullText) => {
    const corrected = correctChurchSpeech(String(fullText || '').slice(-650));
    if (!corrected) return;

    const isPrayerNow =
      servicePhase === 'oracion' || (servicePhase === 'todo' && detectPrayerSpeech(corrected));
    setPrayerDetected(isPrayerNow);

    // 1) Referencias bíblicas explícitas (siempre activas salvo pausa manual total si no hay cita)
    const explicitRefs = detectBibleReferences(corrected, bibliaData);
    const liveReadingRefs =
      servicePhase === 'alabanza' || isPrayerNow ? [] : matchLiveBibleReading(corrected, 3);

    const combinedVerses = [...explicitRefs];
    for (const r of liveReadingRefs) {
      if (!combinedVerses.some((e) => e.ref === r.ref)) {
        combinedVerses.push(r);
      }
    }

    // 2) Auto Biblia (cita explícita o lectura textual de muy alta confianza)
    const autoCandidate =
      explicitRefs[explicitRefs.length - 1] ||
      (liveReadingRefs[0] && liveReadingRefs[0].confidence === 'lectura' && liveReadingRefs[0].score >= 0.74
        ? liveReadingRefs[0]
        : null);

    if ((autoMode === 'auto-biblia' || autoMode === 'auto-culto') && autoCandidate && onProjectVerse && !isPrayerNow) {
      if (autoCandidate.ref && autoCandidate.ref !== lastAutoVerseRef.current) {
        lastAutoVerseRef.current = autoCandidate.ref;
        let enText = '';
        let enRef = '';
        if (modoBilingue) {
          try {
            enText = await getEnglishVerseAsync(autoCandidate.book, autoCandidate.chapter, autoCandidate.verse);
            enRef = `${getEnglishBookName(autoCandidate.book)} ${autoCandidate.chapter}:${autoCandidate.verse}`;
          } catch { /* ignore */ }
        }
        onProjectVerse(autoCandidate.text, autoCandidate.ref, enText, enRef);
        onNotify?.(`⚡ Auto Biblia proyectó: ${autoCandidate.ref}`);
      }
    }

    // 3) Detección de Alabanza cantada (solo si no estamos en etapa Predicación ni Oración)
    if (servicePhase !== 'predicacion' && !isPrayerNow && Array.isArray(allSongs) && allSongs.length > 0) {
      const detectedSongs = detectSungSong(corrected, allSongs, 4);
      setSongSuggestions(detectedSongs);
    } else if (servicePhase === 'predicacion' || isPrayerNow) {
      setSongSuggestions([]);
    }

    // 3b) Auto-Follow de estrofas en la canción activa (solo en modo 'auto-culto')
    if (
      autoMode === 'auto-culto' &&
      servicePhase !== 'predicacion' &&
      !isPrayerNow &&
      Array.isArray(activeSongStanzas) &&
      activeSongStanzas.length > 1 &&
      onSelectStanza
    ) {
      const now = Date.now();
      if (now - lastAutoStanzaTsRef.current >= 2400) {
        const match = detectActiveStanzaIndex(corrected, activeSongStanzas, activeStanzaIndex);
        if (match && match.index !== activeStanzaIndex) {
          lastAutoStanzaTsRef.current = now;
          onSelectStanza(match.index);
          onNotify?.(`🎵 Auto-Estrofa avanzó a la diapositiva ${match.index + 1}`);
        }
      }
    }

    // 4) Extracción de temas y respaldo temático (desactivado durante Oración para evitar falsos positivos)
    if (isPrayerNow || servicePhase === 'alabanza') {
      setTopics([]);
      setBibleSuggestions(combinedVerses.slice(0, 5));
      if (isPrayerNow) setMessageSuggestions([]);
      return;
    }

    const { keywords, query } = extractSermonTopics(corrected, 5);
    setTopics(keywords);

    if (query && combinedVerses.length < 4 && keywords.length >= 2) {
      try {
        const semantic = suggestBible(query, 4) || [];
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
    setBibleSuggestions(combinedVerses.slice(0, 5));

    // 5) Consulta a mensajes.db (FTS5 ordenado por BM25)
    if (query && query !== lastQueryRef.current && window.electronAPI?.mensajes?.buscar) {
      lastQueryRef.current = query;
      try {
        const res = await window.electronAPI.mensajes.buscar(query);
        if (Array.isArray(res)) {
          const parrafos = res.filter((r) => r.tipo === 'parrafo' || r.texto_completo || r.snippet);
          setMessageSuggestions((parrafos.length ? parrafos : res).slice(0, 4));
        }
      } catch { /* ignore */ }
    }
  }, [
    bibliaData,
    allSongs,
    activeSongStanzas,
    activeStanzaIndex,
    autoMode,
    servicePhase,
    modoBilingue,
    onProjectVerse,
    onSelectStanza,
    onNotify,
  ]);

  useEffect(() => {
    const combined = `${transcript} ${interimText}`.trim();
    if (!combined) return;
    const t = setTimeout(() => analyzeTranscript(combined), 280);
    return () => clearTimeout(t);
  }, [transcript, interimText, analyzeTranscript]);

  const stopListening = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    setAudioLevel(0);
    currentEnergyRef.current = 0;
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
        if (listeningRef.current) setStatusText('Escuchando con Whisper IA Local');
      } else if (msg.type === 'result' && msg.id) {
        const resolver = localPendingRef.current.get(msg.id);
        if (resolver) {
          localPendingRef.current.delete(msg.id);
          resolver.resolve(msg.text || '');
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
  }, []);

  const transcribeBlobLocally = useCallback(async (blob, lang, modelId) => {
    const arrayBuf = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const tempCtx = new AudioCtx();
    let pcm;
    try {
      const decoded = await tempCtx.decodeAudioData(arrayBuf.slice(0));
      const targetRate = 16000;
      const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
      const offlineCtx = new OfflineAudioContext(1, length, targetRate);
      const src = offlineCtx.createBufferSource();
      src.buffer = decoded;
      src.connect(offlineCtx.destination);
      src.start(0);
      const rendered = await offlineCtx.startRendering();
      pcm = rendered.getChannelData(0).slice();
    } finally {
      try { await tempCtx.close(); } catch { /* ignore */ }
    }

    const worker = ensureLocalWorker();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve, reject) => {
      localPendingRef.current.set(id, { resolve, reject });
      worker.postMessage(
        { type: 'transcribe', id, audio: pcm, language: lang, model: modelId },
        [pcm.buffer]
      );
    });
  }, [ensureLocalWorker]);

  // Ciclo inteligente por pausas naturales de voz (VAD entre 2.6s y 5.5s) para no partir palabras
  const startWhisperLoop = useCallback((audioStream, activeSttMode = sttMode) => {
    if (!window.MediaRecorder) {
      setStatusText('MediaRecorder no soportado');
      return;
    }
    const modelMeta = LOCAL_IA_MODELS[localModelTier] || LOCAL_IA_MODELS.base;
    if (activeSttMode === 'local-ia') {
      const worker = ensureLocalWorker();
      setLocalModelReady(false);
      setStatusText(`Preparando ${modelMeta.label}...`);
      worker.postMessage({ type: 'warmup', model: modelMeta.id });
    }

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    const launchSegment = () => {
      if (!listeningRef.current || !audioStream.active) return;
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
        const hadVoice = peakEnergyRef.current >= 3;
        peakEnergyRef.current = 0;

        if (listeningRef.current && audioStream.active) {
          // Arranca inmediatamente el siguiente segmento para no perder palabras entre cortes
          launchSegment();
        }

        if (!hadVoice || chunks.length === 0) return;

        try {
          const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });

          if (activeSttMode === 'local-ia') {
            if (localBusyRef.current) return;
            localBusyRef.current = true;
            try {
              const rawChunk = await transcribeBlobLocally(blob, language, modelMeta.id);
              const chunk = correctChurchSpeech(rawChunk);
              if (chunk) {
                setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-2200));
                setCapturedCount((c) => c + 1);
                if (onTranscriptChunk) onTranscriptChunk(chunk);
              }
              setStatusText(`Escuchando (${modelMeta.label.split('·')[0].trim()})`);
            } finally {
              localBusyRef.current = false;
            }
            return;
          }

          const ab = await blob.arrayBuffer();
          const audioBytes = new Uint8Array(ab);

          if (window.electronAPI?.transcribeAudio) {
            const res = await window.electronAPI.transcribeAudio({
              audioBytes,
              mimeType: blob.type,
              endpoint: whisperEndpoint,
              apiKey: whisperApiKey,
              model: whisperModel,
              language,
            });
            if (res && res.ok && res.text) {
              const chunk = correctChurchSpeech(res.text);
              if (chunk) {
                setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-2200));
                setCapturedCount((c) => c + 1);
                if (onTranscriptChunk) onTranscriptChunk(chunk);
              }
              setStatusText('Escuchando y analizando (Cloud)');
            } else if (res && res.error) {
              setStatusText(res.error);
            }
          }
        } catch (err) {
          setStatusText(err?.message || 'Error al procesar audio');
        }
      };

      mr.start();

      recorderCheckRef.current = setInterval(() => {
        if (mr.state !== 'recording') return;
        const elapsed = Date.now() - startedAt;
        if (currentEnergyRef.current < 4) silenceTicks += 1;
        else silenceTicks = 0;

        // Corta limpio si hubo una pausa natural después de 2.6s, o al llegar a 5.4s máximo
        if ((elapsed >= 2600 && silenceTicks >= 2) || elapsed >= 5400) {
          try { mr.stop(); } catch { /* ignore */ }
        }
      }, 250);
    };

    launchSegment();
  }, [
    sttMode,
    localModelTier,
    ensureLocalWorker,
    transcribeBlobLocally,
    whisperEndpoint,
    whisperApiKey,
    whisperModel,
    language,
    onTranscriptChunk,
  ]);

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
        const cleanFinal = correctChurchSpeech(finals);
        setInterimText('');
        setTranscript((prev) => `${prev} ${cleanFinal}`.trim().slice(-2200));
        setCapturedCount((c) => c + 1);
        if (onTranscriptChunk && cleanFinal) onTranscriptChunk(cleanFinal);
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

  const startListening = useCallback(async () => {
    try {
      setStatusText('Conectando audio...');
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
        const audioConstraint = selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true;
        rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      }

      streamRef.current = rawStream;
      listeningRef.current = true;
      setListening(true);
      refreshDevices();

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(rawStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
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

      if (sttMode === 'local-ia') {
        startWhisperLoop(rawStream, 'local-ia');
      } else if (sttMode === 'whisper') {
        setStatusText(sourceMode === 'system' ? 'Escuchando PC / Zoom (Cloud)' : 'Escuchando consola/mic (Cloud)');
        startWhisperLoop(rawStream, 'whisper');
      } else {
        setStatusText('Escuchando (Web Speech)');
        startWebSpeech();
      }
    } catch (err) {
      stopListening();
      const msg = err?.message || 'No se pudo iniciar la captura de audio.';
      setStatusText(msg);
      onNotify?.(msg);
    }
  }, [sourceMode, selectedDeviceId, sttMode, refreshDevices, startWhisperLoop, startWebSpeech, stopListening, onNotify]);

  // Expone toggle rápido para la barra superior de App.jsx
  useEffect(() => {
    if (controlRef) {
      controlRef.current = {
        toggle: () => (listeningRef.current ? stopListening() : startListening()),
        start: startListening,
        stop: stopListening,
      };
    }
  }, [controlRef, startListening, stopListening]);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const val = manualInput.trim();
    if (!val) return;
    const clean = correctChurchSpeech(val);
    setTranscript((prev) => `${prev} ${clean}`.trim().slice(-2200));
    setCapturedCount((c) => c + 1);
    onTranscriptChunk?.(clean);
    setManualInput('');
  };

  const handleProjectSuggestedVerse = async (v) => {
    let enText = '';
    let enRef = '';
    if (modoBilingue) {
      enText = await getEnglishVerseAsync(v.book, v.chapter, v.verse);
      enRef = `${getEnglishBookName(v.book)} ${v.chapter}:${v.verse}`;
    }
    onProjectVerse?.(v.text, v.ref, enText, enRef);
  };

  const handleProjectMessageQuote = (m) => {
    const fullText = String(m.texto_completo || m.snippet || m.titulo || '').replace(/\[\[|\]\]/g, '').trim();
    const title = `${m.codigo || ''} ${m.titulo || ''}${m.numero ? ` (Párr. ${m.numero})` : ''}`.trim();
    onProjectQuote?.(fullText, title);
  };

  const usingCustomUsbOrSystemWithWebSpeech =
    sttMode === 'webspeech' && (sourceMode === 'system' || Boolean(selectedDeviceId));

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080c12]">
      {/* Barra de control superior de la sección Copiloto IA */}
      <div className="px-5 py-3 border-b border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center gap-3 text-xs shrink-0">
        <button
          type="button"
          onClick={listening ? stopListening : startListening}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold transition border ${
            listening
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
              : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/30 text-white'
          }`}
        >
          {listening ? <Radio size={14} className="animate-pulse text-emerald-300" /> : <MonitorSpeaker size={14} />}
          <span>{listening ? 'Detener Escucha' : 'Iniciar Copiloto IA'}</span>
        </button>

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

        {/* Selector de Etapa del Culto (evita falsos positivos en oración) */}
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
              onClick={() => setServicePhase(phaseId)}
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

        {/* Nivel de señal (VU meter) */}
        <div className="flex items-center gap-2 min-w-[110px]">
          <Volume2 size={14} className={listening ? 'text-emerald-400' : 'text-zinc-500'} />
          <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400 transition-all duration-75"
              style={{ width: `${audioLevel}%` }}
            />
          </div>
        </div>

        {/* Estado + Temas detectados */}
        <div className="flex-1 min-w-[160px] flex items-center gap-2 overflow-hidden">
          {prayerDetected && (
            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-200 text-[10px] font-bold shrink-0">
              🙏 Oración detectada (sugerencias pausadas)
            </span>
          )}
          {topics.length > 0 ? (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <Sparkles size={12} className="text-emerald-400 shrink-0" />
              {topics.map((kw) => (
                <span
                  key={kw}
                  className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-medium capitalize shrink-0"
                >
                  {kw}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-zinc-400 truncate text-[11px]">{statusText}</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition ${
            showConfig
              ? 'bg-white/[0.1] border-white/[0.2] text-white'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]'
          }`}
        >
          <Settings2 size={13} /> Ajustes IA
        </button>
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
                      {d.label || `Entrada de audio ${i + 1}`}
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
                <option value="local-ia">Whisper IA Integrado (Offline · Sin claves)</option>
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

            <label className="flex items-center gap-2 text-zinc-400">
              <span>Idioma:</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={listening}
                className="bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-zinc-200"
              >
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>

          {sttMode === 'local-ia' && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-200">
              <span>
                <strong>IA Local ({LOCAL_IA_MODELS[localModelTier]?.label}):</strong> Lee directo tu consola USB o Zoom con corte inteligente por pausas de voz.
                {localModelReady ? ' Modelo cargado y listo.' : ' Se descarga una sola vez y queda guardado offline.'}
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

      {/* Área principal: 3 Columnas limpias a altura completa */}
      <div className="flex-1 min-h-0 p-5 overflow-hidden grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Columna 1: Alabanzas Detectadas */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Music size={14} /> Alabanza Detectada
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{songSuggestions.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2 pr-1">
            {songSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                {servicePhase === 'predicacion' || prayerDetected
                  ? 'Detección de alabanzas pausada durante predicación u oración.'
                  : 'Cuando canten una alabanza aparecerá aquí para abrir o proyectar al instante.'}
              </p>
            ) : (
              songSuggestions.map((item, idx) => (
                <div
                  key={`${item.song.titulo || item.song.ti}-${idx}`}
                  className="p-3 rounded-xl bg-amber-500/[0.08] border border-amber-500/30 space-y-2.5"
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
                        <ExternalLink size={11} /> Abrir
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
                </div>
              ))
            )}
          </div>
        </div>

        {/* Columna 2: Biblia */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <BookOpen size={14} /> Biblia {modoBilingue ? '(ES + EN)' : ''}
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{bibleSuggestions.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2.5 pr-1">
            {bibleSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                Esperando cita o lectura bíblica del pastor...
              </p>
            ) : (
              bibleSuggestions.map((v) => (
                <div
                  key={v.ref}
                  className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] hover:border-emerald-500/40 transition space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{v.ref}</span>
                    <span
                      className={`text-[9px] uppercase px-1.5 py-0.5 rounded font-bold ${
                        v.confidence === 'exacta'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : v.confidence === 'lectura'
                          ? 'bg-amber-500/20 text-amber-200'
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
                </div>
              ))
            )}
          </div>
        </div>

        {/* Columna 3: Folletos del Tema */}
        <div className="flex flex-col min-h-0 bg-white/[0.02] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-300">
              <FileText size={14} /> Folletos del Tema
            </div>
            <span className="text-[10px] font-mono text-zinc-500">{messageSuggestions.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2.5 pr-1">
            {messageSuggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 leading-relaxed">
                Las citas más relevantes de los folletos aparecerán aquí según el tema predicado.
              </p>
            ) : (
              messageSuggestions.map((m, i) => (
                <div
                  key={`${m.mensaje_id || m.id}-${m.numero || i}`}
                  className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] hover:border-teal-500/40 transition space-y-2"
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
                      >
                        <ExternalLink size={10} /> Abrir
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
              ))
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
            placeholder="Probar o buscar frase/cita manual (ej. 'Isaías 52 7' o 'Cuán hermosos son')..."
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
            {capturedCount} frases enviadas al Resumen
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
          {(transcript || interimText) && (
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setInterimText('');
                setTopics([]);
                setBibleSuggestions([]);
                setMessageSuggestions([]);
                setSongSuggestions([]);
                lastQueryRef.current = '';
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
