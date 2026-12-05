import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';

const ServiceRecorderContext = createContext(null);

export const SEGMENT_PRESETS = [
  'Culto Completo',
  'Alabanzas',
  'Predicación',
  'Oración y Cierre',
  'Testimonios',
];

export function formatRecDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (hh > 0) {
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatRecSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function pickSupportedAudioMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function ServiceRecorderProvider({ children, onNotify }) {
  const [sourceMode, setSourceMode] = useState('mic'); // 'mic' | 'system'
  const [recording, setRecording] = useState(false);
  const [currentPartName, setCurrentPartName] = useState('Alabanzas');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [partElapsedSec, setPartElapsedSec] = useState(0);
  const [clips, setClips] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');

  const streamRef = useRef(null);
  const fullRecorderRef = useRef(null);
  const fullChunksRef = useRef([]);
  const partRecorderRef = useRef(null);
  const partChunksRef = useRef([]);
  const partLabelRef = useRef('Alabanzas');
  const partStartedAtRef = useRef(0);
  const fullStartedAtRef = useRef(0);
  const timerRef = useRef(null);
  const clipsRef = useRef([]);

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      clipsRef.current.forEach((c) => {
        if (c.url) URL.revokeObjectURL(c.url);
      });
    };
  }, []);

  const finalizeBlobToClip = useCallback((chunks, label, durationSec, mimeType) => {
    if (!chunks || !chunks.length) return;
    const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
    if (blob.size < 512) return;
    const url = URL.createObjectURL(blob);
    const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
    const slug = String(label || 'audio')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const dateStr = new Date().toISOString().slice(0, 10);
    const clip = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      durationSec: Math.max(1, Math.round(durationSec)),
      sizeBytes: blob.size,
      blob,
      url,
      filename: `${dateStr}-${slug || 'culto'}.${ext}`,
      hora: new Date().toTimeString().slice(0, 5),
    };
    setClips((prev) => [clip, ...prev]);
  }, []);

  const startPartRecorder = useCallback((stream, label, mimeType) => {
    partChunksRef.current = [];
    partLabelRef.current = label;
    partStartedAtRef.current = Date.now();
    setPartElapsedSec(0);
    const opts = mimeType ? { mimeType, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 };
    const rec = new MediaRecorder(stream, opts);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) partChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const dur = (Date.now() - partStartedAtRef.current) / 1000;
      finalizeBlobToClip(partChunksRef.current, partLabelRef.current, dur, mimeType);
      partChunksRef.current = [];
    };
    rec.start(1000);
    partRecorderRef.current = rec;
  }, [finalizeBlobToClip]);

  const startRecording = useCallback(async () => {
    setErrorMsg('');
    try {
      let stream;
      if (sourceMode === 'system') {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const audioTracks = displayStream.getAudioTracks();
        displayStream.getVideoTracks().forEach((t) => t.stop());
        if (!audioTracks.length) {
          throw new Error('No se detectó audio del sistema/Zoom. Intenta con Micrófono o consola.');
        }
        stream = new MediaStream(audioTracks);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      }

      const mimeType = pickSupportedAudioMime();
      streamRef.current = stream;

      fullChunksRef.current = [];
      fullStartedAtRef.current = Date.now();
      const opts = mimeType ? { mimeType, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 };
      const fullRec = new MediaRecorder(stream, opts);
      fullRec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) fullChunksRef.current.push(ev.data);
      };
      fullRec.onstop = () => {
        const dur = (Date.now() - fullStartedAtRef.current) / 1000;
        finalizeBlobToClip(fullChunksRef.current, 'Culto Completo', dur, mimeType);
        fullChunksRef.current = [];
      };
      fullRec.start(1000);
      fullRecorderRef.current = fullRec;

      startPartRecorder(stream, currentPartName, mimeType);

      setRecording(true);
      setElapsedSec(0);
      setPartElapsedSec(0);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setElapsedSec((Date.now() - fullStartedAtRef.current) / 1000);
        setPartElapsedSec((Date.now() - partStartedAtRef.current) / 1000);
      }, 500);

      onNotify?.(`🎙️ Grabación global iniciada («${currentPartName}» + Culto Completo). Puedes cambiar de sección sin que se corte.`);
    } catch (err) {
      setErrorMsg(err?.message || 'No se pudo acceder al micrófono o audio del equipo.');
    }
  }, [sourceMode, currentPartName, finalizeBlobToClip, startPartRecorder, onNotify]);

  const splitToNextPart = useCallback((nextLabel) => {
    if (!recording || !streamRef.current) return;
    const label = String(nextLabel || 'Predicación').trim() || 'Segmento';
    const prevName = partLabelRef.current;
    const mimeType = pickSupportedAudioMime();

    if (partRecorderRef.current && partRecorderRef.current.state === 'recording') {
      partRecorderRef.current.stop();
    }
    setCurrentPartName(label);
    setTimeout(() => {
      if (streamRef.current && fullRecorderRef.current?.state === 'recording') {
        startPartRecorder(streamRef.current, label, mimeType);
      }
    }, 150);
    onNotify?.(`✂️ Parte «${prevName}» guardada. Grabando ahora «${label}» sin cortar el Culto Completo.`);
  }, [recording, startPartRecorder, onNotify]);

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (partRecorderRef.current && partRecorderRef.current.state !== 'inactive') {
      try { partRecorderRef.current.stop(); } catch {}
    }
    if (fullRecorderRef.current && fullRecorderRef.current.state !== 'inactive') {
      try { fullRecorderRef.current.stop(); } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setRecording(false);
    onNotify?.('⏹️ Grabación finalizada. Tus audios están listos para guardar y enviar por WhatsApp.');
  }, [onNotify]);

  const saveClipForWhatsApp = useCallback(async (clip) => {
    try {
      if (window.electronAPI?.saveAudioRecording) {
        const ab = await clip.blob.arrayBuffer();
        const bytes = Array.from(new Uint8Array(ab));
        const res = await window.electronAPI.saveAudioRecording({
          audioBytes: bytes,
          defaultFilename: clip.filename,
        });
        if (res?.ok) {
          onNotify?.(`Audio «${clip.label}» guardado y listo para enviar por WhatsApp.`);
        } else if (res?.error) {
          onNotify?.('No se pudo guardar el audio: ' + res.error);
        }
        return;
      }
      const a = document.createElement('a');
      a.href = clip.url;
      a.download = clip.filename;
      a.click();
    } catch (err) {
      onNotify?.('Error guardando audio: ' + (err?.message || err));
    }
  }, [onNotify]);

  const deleteClip = useCallback((id) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target?.url) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }, []);

  return (
    <ServiceRecorderContext.Provider
      value={{
        sourceMode,
        setSourceMode,
        recording,
        currentPartName,
        setCurrentPartName,
        elapsedSec,
        partElapsedSec,
        clips,
        errorMsg,
        startRecording,
        splitToNextPart,
        stopRecording,
        saveClipForWhatsApp,
        deleteClip,
      }}
    >
      {children}
    </ServiceRecorderContext.Provider>
  );
}

export function useServiceRecorder() {
  return useContext(ServiceRecorderContext);
}
