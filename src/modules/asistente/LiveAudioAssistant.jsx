import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic, MonitorSpeaker, Sparkles, ChevronDown, ChevronUp,
  BookOpen, FileText, Play, ListPlus, Settings2, Trash2, Send, Volume2, Radio,
  Music, Zap, ExternalLink, AlertCircle,
} from 'lucide-react';
import { detectBibleReferences, extractSermonTopics } from './sermonDetector';
import { detectSungSong, detectActiveStanzaIndex } from './autoFollowEngine';
import { getEnglishBookName, getEnglishVerseAsync } from '../biblia/bilingualBible';
import { suggestBible, matchLiveBibleReading } from '../../searchBible';

const AUDIO_CFG_KEY = 'iclvd_live_audio_cfg_v1';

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
    endpoint: 'https://api.openai.com/v1/audio/transcriptions',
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
}) {
  const savedCfg = loadAudioConfig() || {};
  const [expanded, setExpanded] = useState(false);
  const [showConfig, setShowConfig] = useState(false);

  // Modo del asistente: 'sugerir' (Copiloto seguro) | 'auto-biblia' | 'auto-culto'
  const [autoMode, setAutoMode] = useState(savedCfg.autoMode || 'sugerir');

  // Fuente de audio y motor de transcripción
  const [sourceMode, setSourceMode] = useState(savedCfg.sourceMode || 'mic'); // 'system' | 'mic'
  const [sttMode, setSttMode] = useState(savedCfg.sttMode === 'whisper' ? 'whisper' : 'local-ia'); // 'local-ia' | 'whisper' | 'webspeech'
  const [localModelProgress, setLocalModelProgress] = useState(null); // { pct, file } | null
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
  const [manualInput, setManualInput] = useState('');

  // Sugerencias discretas
  const [topics, setTopics] = useState([]);
  const [bibleSuggestions, setBibleSuggestions] = useState([]);
  const [messageSuggestions, setMessageSuggestions] = useState([]);
  const [songSuggestions, setSongSuggestions] = useState([]);

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const rafRef = useRef(null);
  const speechRef = useRef(null);
  const recorderTimerRef = useRef(null);
  const activeRecorderRef = useRef(null);
  const localWorkerRef = useRef(null);
  const localPendingRef = useRef(new Map());
  const localBusyRef = useRef(false);
  const peakEnergyRef = useRef(0);
  const listeningRef = useRef(false);
  const lastQueryRef = useRef('');
  const lastAutoVerseRef = useRef('');
  const lastAutoStanzaTsRef = useRef(0);

  useEffect(() => {
    saveAudioConfig({
      autoMode,
      sourceMode,
      sttMode,
      whisperPreset,
      whisperEndpoint,
      whisperApiKey,
      whisperModel,
      language,
      selectedDeviceId,
    });
  }, [autoMode, sourceMode, sttMode, whisperPreset, whisperEndpoint, whisperApiKey, whisperModel, language, selectedDeviceId]);

  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(list.filter((d) => d.kind === 'audioinput'));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  const applyWhisperPreset = (presetKey) => {
    setWhisperPreset(presetKey);
    const meta = WHISPER_PRESETS[presetKey];
    if (meta) {
      setWhisperEndpoint(meta.endpoint);
      setWhisperModel(meta.model);
    }
  };

  // Analiza la transcripción acumulada (final + parcial en vivo) para detectar citas, lectura bíblica, alabanzas, estrofas y tema
  const analyzeTranscript = useCallback(async (fullText) => {
    const recent = String(fullText || '').slice(-550);
    if (!recent.trim()) return;

    // 1) Referencias bíblicas explícitas (100% offline, instantáneo)
    const explicitRefs = detectBibleReferences(recent, bibliaData);

    // 2) Detección de lectura bíblica en vivo aunque no diga el número (ej. "Cuán hermosos son sobre los montes...")
    const liveReadingRefs = matchLiveBibleReading(recent, 3);

    // Combinar explícitas + lectura en vivo con prioridad a exactas
    const combinedVerses = [...explicitRefs];
    for (const r of liveReadingRefs) {
      if (!combinedVerses.some((e) => e.ref === r.ref)) {
        combinedVerses.push(r);
      }
    }

    // 2b) Modo Automático Bíblico: proyecta cita explícita o lectura bíblica de muy alta confianza
    const autoCandidate =
      explicitRefs[explicitRefs.length - 1] ||
      (liveReadingRefs[0] && liveReadingRefs[0].confidence === 'lectura' && liveReadingRefs[0].score >= 0.72
        ? liveReadingRefs[0]
        : null);

    if ((autoMode === 'auto-biblia' || autoMode === 'auto-culto') && autoCandidate && onProjectVerse) {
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

    // 3) Detección de Alabanza cantada en vivo ("¿Qué está cantando el director?")
    if (Array.isArray(allSongs) && allSongs.length > 0) {
      const detectedSongs = detectSungSong(recent, allSongs, 4);
      setSongSuggestions(detectedSongs);
    }

    // 3b) Auto-Follow de estrofas en la canción activa (solo en modo 'auto-culto')
    if (
      autoMode === 'auto-culto' &&
      Array.isArray(activeSongStanzas) &&
      activeSongStanzas.length > 1 &&
      onSelectStanza
    ) {
      const now = Date.now();
      if (now - lastAutoStanzaTsRef.current >= 2400) {
        const match = detectActiveStanzaIndex(recent, activeSongStanzas, activeStanzaIndex);
        if (match && match.index !== activeStanzaIndex) {
          lastAutoStanzaTsRef.current = now;
          onSelectStanza(match.index);
          onNotify?.(`🎵 Auto-Estrofa avanzó a la diapositiva ${match.index + 1}`);
        }
      }
    }

    // 4) Extracción de temas/palabras clave del sermón
    const { keywords, query } = extractSermonTopics(recent, 5);
    setTopics(keywords);

    // 5) Respaldo temático en la Biblia si aún hay espacio
    if (query && combinedVerses.length < 4) {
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

    // 6) Consulta a mensajes.db (FTS5 ordenado por BM25) cuando cambia el tema
    if (query && query !== lastQueryRef.current && window.electronAPI?.mensajes?.buscar) {
      lastQueryRef.current = query;
      try {
        const res = await window.electronAPI.mensajes.buscar(query);
        if (Array.isArray(res)) {
          // Prioriza párrafos reales del tema sobre títulos sueltos
          const parrafos = res.filter((r) => r.tipo === 'parrafo' || r.texto_completo || r.snippet);
          setMessageSuggestions((parrafos.length ? parrafos : res).slice(0, 4));
        }
      } catch { /* ignore */ }
    }
  }, [bibliaData, allSongs, activeSongStanzas, activeStanzaIndex, autoMode, modoBilingue, onProjectVerse, onSelectStanza, onNotify]);

  // Dispara análisis tanto al llegar texto final como en vivo mientras habla (interimText)
  useEffect(() => {
    const combined = `${transcript} ${interimText}`.trim();
    if (!combined) return;
    const t = setTimeout(() => analyzeTranscript(combined), 320);
    return () => clearTimeout(t);
  }, [transcript, interimText, analyzeTranscript]);

  const stopListening = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    setAudioLevel(0);
    setInterimText('');
    setStatusText('En espera');

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderTimerRef.current) {
      clearInterval(recorderTimerRef.current);
      recorderTimerRef.current = null;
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

  const transcribeBlobLocally = useCallback(async (blob, lang) => {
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
      worker.postMessage({ type: 'transcribe', id, audio: pcm, language: lang }, [pcm.buffer]);
    });
  }, [ensureLocalWorker]);

  // Inicia el ciclo de chunks para Whisper (IA Local Offline o Groq/OpenAI leyendo directo USB Audio CODEC / Zoom)
  const startWhisperLoop = useCallback((audioStream, activeSttMode = sttMode) => {
    if (!window.MediaRecorder) {
      setStatusText('MediaRecorder no soportado');
      return;
    }
    if (activeSttMode === 'local-ia') {
      const worker = ensureLocalWorker();
      if (!localModelReady) {
        setStatusText('Preparando Whisper IA local (primera vez ~39 MB)...');
        worker.postMessage({ type: 'warmup' });
      }
    }

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    const recordChunk = () => {
      if (!listeningRef.current || !audioStream.active) return;
      const chunks = [];
      let mr;
      try {
        mr = new MediaRecorder(audioStream, { mimeType });
      } catch {
        mr = new MediaRecorder(audioStream);
      }
      activeRecorderRef.current = mr;

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      mr.onstop = async () => {
        if (peakEnergyRef.current < 3 || chunks.length === 0) return;
        peakEnergyRef.current = 0;

        try {
          const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });

          if (activeSttMode === 'local-ia') {
            if (localBusyRef.current) return;
            localBusyRef.current = true;
            try {
              const chunk = String(await transcribeBlobLocally(blob, language) || '').trim();
              if (chunk) {
                setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-1800));
                if (onTranscriptChunk) onTranscriptChunk(chunk);
              }
              setStatusText('Escuchando y analizando (IA Local)');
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
              const chunk = String(res.text).trim();
              setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-1800));
              if (onTranscriptChunk && chunk) onTranscriptChunk(chunk);
              setStatusText('Escuchando y analizando');
            } else if (res && res.error) {
              setStatusText(res.error);
            }
          }
        } catch (err) {
          setStatusText(err?.message || 'Error al procesar audio');
        }
      };

      mr.start();
      setTimeout(() => {
        if (mr.state === 'recording') {
          try { mr.stop(); } catch { /* ignore */ }
        }
      }, 3600);
    };

    recordChunk();
    recorderTimerRef.current = setInterval(recordChunk, 4000);
  }, [whisperEndpoint, whisperApiKey, whisperModel, language, onTranscriptChunk]);

  // Inicia Web Speech API (reconocimiento continuo en vivo con resultados parciales instantáneos)
  const startWebSpeech = useCallback(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatusText('Web Speech no disponible: cambia a Whisper');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = language === 'en' ? 'en-US' : 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let finalChunk = '';
      let currentInterim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalChunk += ' ' + piece;
        } else {
          currentInterim += ' ' + piece;
        }
      }
      if (finalChunk.trim()) {
        const chunk = finalChunk.trim();
        setTranscript((prev) => `${prev} ${chunk}`.trim().slice(-1800));
        setInterimText('');
        if (onTranscriptChunk) onTranscriptChunk(chunk);
      } else {
        setInterimText(currentInterim.trim().slice(-260));
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'network') {
        setStatusText('Web Speech requiere internet (cambia a Whisper para modo USB/Offline)');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        setStatusText(`Audio activo (${e.error})`);
      }
    };
    rec.onend = () => {
      if (listeningRef.current) {
        setTimeout(() => {
          if (listeningRef.current) {
            try { rec.start(); } catch { /* ignore */ }
          }
        }, 180);
      }
    };
    speechRef.current = rec;
    try {
      rec.start();
    } catch { /* ignore */ }
  }, [language, onTranscriptChunk]);

  const startListening = async () => {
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
          throw new Error('No se recibió pista de audio del sistema. Verifica que Zoom o el PC esté reproduciendo audio.');
        }
      } else {
        const audioConstraint = selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true;
        rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
      }

      streamRef.current = rawStream;
      listeningRef.current = true;
      setListening(true);
      refreshDevices();

      // Analizador de nivel de señal (VU meter discreto)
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
        if (avg > peakEnergyRef.current) peakEnergyRef.current = avg;
        setAudioLevel(avg);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      if (sttMode === 'local-ia') {
        setStatusText(sourceMode === 'system' ? 'Escuchando PC / Zoom (IA Local)' : 'Escuchando consola/mic (IA Local)');
        startWhisperLoop(rawStream, 'local-ia');
      } else if (sttMode === 'whisper') {
        setStatusText(sourceMode === 'system' ? 'Escuchando PC / Zoom (Whisper Cloud)' : 'Escuchando consola/mic (Whisper Cloud)');
        startWhisperLoop(rawStream, 'whisper');
      } else {
        setStatusText(sourceMode === 'system' ? 'Audio conectado (Web Speech)' : 'Escuchando Micrófono (Web Speech)');
        startWebSpeech();
      }
      setExpanded(true);
    } catch (err) {
      stopListening();
      const msg = err?.message || 'No se pudo iniciar la captura de audio.';
      setStatusText(msg);
      if (onNotify) onNotify(msg);
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const val = manualInput.trim();
    if (!val) return;
    setTranscript((prev) => `${prev} ${val}`.trim().slice(-1800));
    setManualInput('');
  };

  const handleProjectSuggestedVerse = async (v) => {
    let enText = '';
    let enRef = '';
    if (modoBilingue) {
      enText = await getEnglishVerseAsync(v.book, v.chapter, v.verse);
      enRef = `${getEnglishBookName(v.book)} ${v.chapter}:${v.verse}`;
    }
    if (onProjectVerse) {
      onProjectVerse(v.text, v.ref, enText, enRef);
    }
  };

  const handleProjectMessageQuote = (m) => {
    const fullText = String(m.texto_completo || m.snippet || m.titulo || '').replace(/\[\[|\]\]/g, '').trim();
    const title = `${m.codigo || ''} ${m.titulo || ''}${m.numero ? ` (Párr. ${m.numero})` : ''}`.trim();
    if (onProjectQuote) onProjectQuote(fullText, title);
  };

  const totalSuggestions = bibleSuggestions.length + messageSuggestions.length + songSuggestions.length;
  const liveDisplayText = `${transcript} ${interimText}`.trim().slice(-280);
  const usingCustomUsbOrSystemWithWebSpeech =
    sttMode === 'webspeech' && (sourceMode === 'system' || Boolean(selectedDeviceId));

  return (
    <div className="border-t border-white/[0.08] bg-[#090d14]/95 backdrop-blur-xl transition-all">
      {/* Barra discreta compacta */}
      <div className="px-5 py-2 flex items-center gap-3 text-xs">
        <button
          onClick={listening ? stopListening : startListening}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg font-semibold transition border ${
            listening
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
          }`}
          title="Conectar al audio de la consola USB, PC/Zoom o micrófono para sugerencias y modo automático"
        >
          {listening ? <Radio size={14} className="animate-pulse text-emerald-400" /> : <MonitorSpeaker size={14} className="text-emerald-400" />}
          <span>{listening ? 'Escuchando Culto' : 'Asistente Audio (Consola / Zoom)'}</span>
        </button>

        {/* Selector de Modo: Copiloto | Auto Biblia | Auto Culto */}
        <div
          className="inline-flex items-center rounded-lg bg-white/[0.04] border border-white/[0.08] p-0.5 shrink-0"
          title="Elige si el asistente solo sugiere, proyecta citas bíblicas automáticamente o también sigue estrofas"
        >
          {[
            ['sugerir', 'Copiloto'],
            ['auto-biblia', 'Auto Biblia'],
            ['auto-culto', 'Auto Culto'],
          ].map(([modeId, label]) => (
            <button
              key={modeId}
              type="button"
              onClick={() => {
                setAutoMode(modeId);
                onNotify?.(
                  modeId === 'sugerir'
                    ? 'Modo Copiloto: sugiere alabanzas, versículos y folletos para proyectar con 1 clic.'
                    : modeId === 'auto-biblia'
                    ? '⚡ Auto Biblia activo: proyectará citas bíblicas o lecturas exactas al escucharlas.'
                    : '⚡ Auto Culto activo: proyecta citas bíblicas y avanza estrofas de la alabanza activa.'
                );
              }}
              className={`px-2 py-1 rounded-md text-[10px] font-bold transition inline-flex items-center gap-1 ${
                autoMode === modeId
                  ? modeId === 'sugerir'
                    ? 'bg-zinc-700 text-white'
                    : 'bg-amber-500/25 text-amber-200 border border-amber-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {modeId !== 'sugerir' && <Zap size={10} />}
              {label}
            </button>
          ))}
        </div>

        {/* VU meter discreto */}
        {listening && (
          <div className="flex items-center gap-1.5" title={`Nivel de señal: ${audioLevel}%`}>
            <Volume2 size={13} className="text-emerald-400/80" />
            <div className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-75"
                style={{ width: `${audioLevel}%` }}
              />
            </div>
          </div>
        )}

        {/* Temas detectados en vivo */}
        <div className="flex-1 flex items-center gap-2 min-w-0 overflow-hidden">
          {topics.length > 0 ? (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <Sparkles size={13} className="text-teal-400 shrink-0" />
              <span className="text-[11px] text-zinc-500 shrink-0">Tema:</span>
              {topics.map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-full bg-teal-500/10 border border-teal-500/25 text-teal-300 text-[11px] capitalize shrink-0">
                  {t}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-zinc-500 truncate">{statusText}</span>
          )}
        </div>

        {/* Badge de sugerencias listas */}
        {totalSuggestions > 0 && !expanded && (
          <button
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold hover:bg-emerald-500/25 transition shrink-0"
          >
            <Sparkles size={12} /> {totalSuggestions} sugerencias
          </button>
        )}

        <button
          onClick={() => setShowConfig((v) => !v)}
          className={`p-1.5 rounded-lg border transition ${showConfig ? 'bg-white/10 border-white/20 text-white' : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/5'}`}
          title="Configurar fuente de audio (Consola USB / Zoom / Whisper)"
        >
          <Settings2 size={14} />
        </button>

        <button
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition"
          title={expanded ? 'Contraer asistente' : 'Expandir sugerencias'}
        >
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>

      {/* Panel de configuración de Audio / Consola USB / Whisper */}
      {showConfig && (
        <div className="px-5 py-3 border-t border-white/[0.06] bg-black/40 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-zinc-400">
              <span>Fuente:</span>
              <select
                value={sourceMode}
                onChange={(e) => setSourceMode(e.target.value)}
                disabled={listening}
                className="bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-zinc-200"
              >
                <option value="mic">Micrófono / Consola USB (USB Audio CODEC)</option>
                <option value="system">Audio del PC / Zoom (Loopback)</option>
              </select>
            </label>

            {sourceMode === 'mic' && (
              <label className="flex items-center gap-2 text-zinc-400">
                <span>Dispositivo:</span>
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={listening}
                  className="bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-zinc-200 max-w-[210px]"
                >
                  <option value="">Predeterminado del sistema</option>
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Entrada de audio ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="flex items-center gap-2 text-zinc-400">
              <span>Motor voz:</span>
              <select
                value={sttMode}
                onChange={(e) => setSttMode(e.target.value)}
                disabled={listening}
                className="bg-zinc-900 border border-emerald-500/30 rounded-lg px-2 py-1 text-emerald-200 font-semibold"
              >
                <option value="local-ia">Whisper IA Integrado (Offline · USB / Zoom · Sin claves)</option>
                <option value="whisper">Whisper Cloud (Groq / OpenAI con API Key)</option>
                <option value="webspeech">Web Speech (Navegador · Solo Mic predeterminado)</option>
              </select>
            </label>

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
                <strong>IA Local Integrada:</strong> Lee directamente tu consola <strong>USB Audio CODEC</strong> o <strong>Zoom</strong> sin claves ni suscripciones.
                {localModelReady ? ' Modelo cargado y listo.' : ' La primera vez descarga ~39 MB y queda guardado para uso offline.'}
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
                <strong>Nota:</strong> Web Speech en Electron suele fallar sin clave de Google Speech e ignora tu consola USB o Zoom. Usa <strong>Whisper IA Integrado</strong>.
              </span>
              <button
                type="button"
                disabled={listening}
                onClick={() => setSttMode('local-ia')}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition disabled:opacity-40"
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

      {/* Drawer expandido: Cinta en vivo legible + 3 columnas de sugerencias */}
      {expanded && (
        <div className="px-5 py-3 border-t border-white/[0.06] space-y-3 max-h-80 overflow-y-auto custom-scrollbar">
          {/* Cinta de transcripción en vivo + entrada manual */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
            <div className="lg:col-span-7 flex items-center gap-2 bg-zinc-950/90 border border-white/[0.09] rounded-xl px-3.5 py-2 min-h-[38px]">
              <span className={`w-2 h-2 rounded-full shrink-0 ${listening ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'}`} />
              <p className="text-xs text-zinc-100 leading-snug line-clamp-2 flex-1">
                {liveDisplayText ? `“${liveDisplayText}”` : <span className="text-zinc-500 italic">Esperando voz del pastor o alabanza...</span>}
              </p>
              {(transcript || interimText) && (
                <button
                  onClick={() => {
                    setTranscript('');
                    setInterimText('');
                    setTopics([]);
                    setBibleSuggestions([]);
                    setMessageSuggestions([]);
                    setSongSuggestions([]);
                    lastQueryRef.current = '';
                  }}
                  className="p-1 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 transition shrink-0"
                  title="Limpiar texto escuchado"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>

            <form onSubmit={handleManualSubmit} className="lg:col-span-5 flex items-center gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Escribe frase o cita (ej. 'Isaías 52 7' o 'Cuán hermosos son')..."
                className="flex-1 h-9 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500/60 outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 h-9 rounded-xl bg-emerald-600/85 hover:bg-emerald-500 text-white text-xs font-bold transition shrink-0"
              >
                <Send size={12} /> Analizar
              </button>
            </form>
          </div>

          {/* 3 Columnas claras y legibles: Alabanzas | Biblia | Folletos */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Columna 1: Alabanzas detectadas */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                <Music size={13} /> Alabanza Detectada
              </div>
              {songSuggestions.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  Cuando canten una alabanza aparecerá aquí para abrir o proyectar.
                </p>
              ) : (
                songSuggestions.map((item, idx) => (
                  <div
                    key={`${item.song.titulo || item.song.ti}-${idx}`}
                    className="p-2.5 rounded-xl bg-amber-500/[0.08] border border-amber-500/30 space-y-2"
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
                          className="flex-1 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition"
                        >
                          <ExternalLink size={11} /> Abrir
                        </button>
                      )}
                      {onSelectSong && (
                        <button
                          type="button"
                          onClick={() => onSelectSong(item.song, true)}
                          className="flex-1 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                        >
                          <Play size={11} /> Proyectar
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Columna 2: Versículos sugeridos */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                <BookOpen size={13} /> Biblia {modoBilingue ? '(ES + EN)' : ''}
              </div>
              {bibleSuggestions.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  Esperando cita o lectura bíblica del pastor...
                </p>
              ) : (
                bibleSuggestions.map((v) => (
                  <div
                    key={v.ref}
                    className="p-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08] hover:border-emerald-500/40 transition space-y-1.5"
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
                    <p className="text-xs text-zinc-300 line-clamp-2 leading-snug">{v.text}</p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {onOpenBibleVerse && (
                        <button
                          type="button"
                          onClick={() => onOpenBibleVerse(v.book, v.chapter, v.verse)}
                          className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                        >
                          <ExternalLink size={10} /> Abrir
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectSuggestedVerse(v)}
                        className="flex-1 py-1 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                      >
                        <Play size={10} /> Proyectar
                      </button>
                      {onAddToSetlist && (
                        <button
                          type="button"
                          onClick={() => onAddToSetlist({ tipo: 'biblia', titulo: v.ref, subtitulo: v.text.slice(0, 60), data: { libro: v.book, capitulo: v.chapter, versiculo: v.verse, texto: v.text } })}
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

            {/* Columna 3: Citas de los Folletos / Mensajes */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-300">
                <FileText size={13} /> Folletos del Tema
              </div>
              {messageSuggestions.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  Las citas más relevantes del tema predicado aparecerán aquí.
                </p>
              ) : (
                messageSuggestions.map((m, i) => (
                  <div
                    key={`${m.mensaje_id || m.id}-${m.numero || i}`}
                    className="p-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08] hover:border-teal-500/40 transition space-y-1.5"
                  >
                    <div className="text-xs font-bold text-white truncate">
                      {m.codigo ? `${m.codigo} · ` : ''}{m.titulo}
                      {m.numero ? ` (Párr. ${m.numero})` : ''}
                    </div>
                    {(m.snippet || m.texto_completo) && (
                      <p className="text-xs text-zinc-300 line-clamp-2 leading-snug">
                        {String(m.snippet || m.texto_completo).replace(/\[\[|\]\]/g, '')}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {onOpenMessage && (
                        <button
                          type="button"
                          onClick={() => onOpenMessage(m)}
                          className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                        >
                          <ExternalLink size={10} /> Abrir
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMessageQuote(m)}
                        className="flex-1 py-1 rounded-lg bg-teal-600/85 hover:bg-teal-500 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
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
      )}
    </div>
  );
}
