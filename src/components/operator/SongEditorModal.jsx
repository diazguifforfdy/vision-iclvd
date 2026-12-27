import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  X, Wand2, Music, Eye, MousePointerClick, FileText, Eraser, Plus, Sparkles,
  Link2, MessageCircle, Loader2, ExternalLink, AudioWaveform, Square, AlertCircle,
  Download, Upload, Copy,
} from 'lucide-react';
import {
  getDiatonicChordsForKey,
  getDiatonicScaleTable,
  convertTwoLineChordsToChordPro,
  parseChordLine,
  hasChords,
  stripChords,
} from '../../utils/chords';
import { downloadSongPackJson, parseSongPack } from '../../utils/songPack';
import { extractYouTubeId, buildYouTubeWatchUrl } from '../../utils/mediaUtils';

// Decodifica un archivo de audio/video a PCM mono 16 kHz con filtro opcional de enfoque vocal
async function decodeAudioTo16kPcm(file, { vocalSeparation = true } = {}) {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API no disponible en este equipo.');
  const decodeCtx = new AudioCtx();
  let decoded;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    decodeCtx.close().catch(() => {});
  }

  const targetRate = 16000;
  const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, targetLength, targetRate);

  // Si es estéreo y se activa separación vocal, extrae canal central (donde suele ir la voz) atenuando paneo lateral
  let sourceBuffer = decoded;
  if (vocalSeparation && decoded.numberOfChannels >= 2) {
    const len = decoded.length;
    const monoBuf = offline.createBuffer(1, len, decoded.sampleRate);
    const out = monoBuf.getChannelData(0);
    const left = decoded.getChannelData(0);
    const right = decoded.getChannelData(1);
    for (let i = 0; i < len; i += 1) {
      const mid = (left[i] + right[i]) * 0.5;
      const side = Math.abs(left[i] - right[i]) * 0.5;
      // Atenúa suavemente cuando el acompañamiento estéreo domina sobre el centro
      const weight = side > Math.abs(mid) * 1.35 ? 0.55 : 1.0;
      out[i] = mid * weight;
    }
    sourceBuffer = monoBuf;
  }

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  if (vocalSeparation) {
    // Filtro pasa-banda vocal (130 Hz – 4.2 kHz) + presencia suave en 2.2 kHz
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 130;
    hp.Q.value = 0.7;

    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200;
    lp.Q.value = 0.7;

    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2200;
    presence.Q.value = 1.0;
    presence.gain.value = 3.2;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(presence);
    presence.connect(offline.destination);
  } else {
    src.connect(offline.destination);
  }

  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

// Limpia letras pegadas desde WhatsApp: quita encabezados de hora/remitente, asteriscos y emojis sueltos
export function cleanWhatsAppLyrics(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        // Quita formato [19:32, 1/12/2026] Nombre: o 19:32 - Nombre:
        .replace(/^\[?\d{1,2}:\d{2}(?:[^\]]*)\]?\s*[-–]?\s*[^:\n]{1,40}:\s*/i, '')
        // Quita negritas/cursivas de WhatsApp (*texto* / _texto_)
        .replace(/[*_~`]/g, '')
        // Quita notas musicales y emojis decorativos al inicio/final
        .replace(/^[\u{1F300}-\u{1FAFF}\u2600-\u27BF♪♫•·\-–—]+\s*/gu, '')
        .replace(/\s*[\u{1F300}-\u{1FAFF}\u2600-\u27BF♪♫]+$/gu, '')
        .trim()
    );

  // Colapsa múltiples líneas vacías consecutivas en un solo separador de estrofa
  const out = [];
  let prevBlank = true;
  for (const l of lines) {
    if (!l) {
      if (!prevBlank) out.push('');
      prevBlank = true;
    } else {
      out.push(l);
      prevBlank = false;
    }
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join('\n');
}

const QUICK_KEYS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Am', 'Dm', 'Em', 'Bm', 'F#m'];
const SECTION_TEMPLATES = [
  { label: '+ Estrofa', text: '\n\nESTROFA:\n' },
  { label: '+ Coro', text: '\n\nCORO:\n' },
  { label: '+ Pre-Coro', text: '\n\nPRE-CORO:\n' },
  { label: '+ Puente', text: '\n\nPUENTE:\n' },
];

// Parsea una línea en palabras preservando cualquier acorde [G] anclado al inicio de cada palabra
function tokenizeWordsWithChords(line) {
  const tokens = [];
  const re = /(\s+)|(\S+)/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (m[1]) {
      tokens.push({ isSpace: true, raw: m[1] });
    } else {
      const raw = m[2];
      const cm = raw.match(/^\[([^\]]+)\](.*)$/);
      if (cm) {
        tokens.push({ isSpace: false, chord: cm[1], word: cm[2], raw });
      } else {
        tokens.push({ isSpace: false, chord: '', word: raw, raw });
      }
    }
  }
  return tokens;
}

export default function SongEditorModal({
  isEditing,
  songTitle,
  setSongTitle,
  songAuthor,
  setSongAuthor,
  songNote,
  setSongNote,
  selectedCategory,
  setSelectedCategory,
  categories,
  formDestination,
  setFormDestination,
  songbooks,
  songLyrics,
  setSongLyrics,
  onSave,
  onClose,
  onNotify,
}) {
  const [editorMode, setEditorMode] = useState('texto'); // 'texto' | 'visual'
  const [showPreview, setShowPreview] = useState(false);
  const [showScaleTable, setShowScaleTable] = useState(false);
  const [selectedChord, setSelectedChord] = useState(() => (songNote && songNote.trim()) || 'G');
  const [customChord, setCustomChord] = useState('');
  const [eraserMode, setEraserMode] = useState(false);
  const [notation, setNotation] = useState('en'); // 'en' | 'es'
  const [ytInput, setYtInput] = useState('');
  const [ytLoading, setYtLoading] = useState(false);
  const [ytNotice, setYtNotice] = useState(null); // { type, message, videoId, noLyricsFound }
  const [vocalSeparation, setVocalSeparation] = useState(true);
  const [audioTranscribing, setAudioTranscribing] = useState(false);
  const [audioProgress, setAudioProgress] = useState('');
  const textareaRef = useRef(null);
  const audioFileRef = useRef(null);
  const importSongInputRef = useRef(null);
  const scaleTable = useMemo(() => getDiatonicScaleTable(songNote || 'C'), [songNote]);

  const handleExportSong = () => {
    const ok = downloadSongPackJson({
      titulo: songTitle,
      autor: songAuthor,
      tono: songNote,
      categoria: selectedCategory,
      letra: songLyrics,
    });
    if (ok) {
      onNotify?.('Alabanza exportada (.vision-song.json) lista para respaldar o compartir.');
    } else {
      onNotify?.('Agrega al menos un título o letra antes de exportar.');
    }
  };

  const handleCopySongWhatsApp = async () => {
    const titulo = String(songTitle || '').trim();
    const letra = String(songLyrics || '').trim();
    if (!titulo && !letra) {
      onNotify?.('Agrega al menos un título o letra antes de copiar.');
      return;
    }
    const cleanBody = stripChords(letra).trim();
    const lines = [];
    if (titulo) lines.push(`*${titulo}*${songNote ? ` (${songNote})` : ''}`);
    if (songAuthor?.trim()) lines.push(`_${songAuthor.trim()}_`);
    lines.push('');
    lines.push(cleanBody);
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      onNotify?.('Letra limpia copiada para WhatsApp.');
    } catch {
      onNotify?.('No se pudo copiar al portapapeles.');
    }
  };

  const handleExportSongPdf = async () => {
    const titulo = String(songTitle || 'Alabanza').trim();
    const letra = String(songLyrics || '').trim();
    if (!letra) {
      onNotify?.('Agrega una letra antes de exportar PDF.');
      return;
    }
    const esc = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>${esc(titulo)}</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;padding:28px 34px;color:#0f172a;line-height:1.6}h1{margin:0 0 4px;font-size:22px}.meta{color:#475569;font-size:12px;margin-bottom:18px;border-bottom:2px solid #059669;padding-bottom:10px}pre{font-family:inherit;white-space:pre-wrap;font-size:13.5px;margin:0}</style></head>
<body><h1>${esc(titulo)}</h1><div class="meta">${songAuthor ? `Autor: ${esc(songAuthor)} · ` : ''}${songNote ? `Tono: <strong>${esc(songNote)}</strong> · ` : ''}Vision ICLVD</div><pre>${esc(letra)}</pre></body></html>`;
    try {
      if (window.electronAPI?.exportServicePdf) {
        const safeName = titulo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'alabanza';
        const res = await window.electronAPI.exportServicePdf({
          html,
          defaultFilename: `${safeName}.pdf`,
        });
        if (res && !res.canceled && res.ok !== false) {
          onNotify?.('PDF de la alabanza guardado correctamente.');
        } else if (res && !res.canceled) {
          onNotify?.(res?.error || 'No se pudo exportar el PDF.');
        }
      } else {
        const w = window.open('', '_blank');
        if (w) { w.document.write(html); w.document.close(); w.print(); }
        else { onNotify?.('El navegador bloqueó la ventana de impresión.'); }
      }
    } catch {
      onNotify?.('No se pudo exportar el PDF.');
    }
  };

  const handleImportSongFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSongPack(text);
      if (!parsed.ok) {
        onNotify?.(parsed.error || 'No se pudo importar el archivo.');
        return;
      }
      const first = parsed.songs[0];
      if (first.titulo) setSongTitle(first.titulo);
      if (first.autor !== undefined) setSongAuthor(first.autor);
      if (first.tono) setSongNote(first.tono);
      if (first.categoria && typeof setSelectedCategory === 'function') {
        setSelectedCategory(first.categoria);
      }
      if (first.letra) setSongLyrics(first.letra);
      onNotify?.(`Alabanza «${first.titulo || 'Sin título'}» importada con sus acordes.`);
    } catch {
      onNotify?.('Error leyendo el archivo seleccionado.');
    }
  };
  const transcribeWorkerRef = useRef(null);
  const transcribeCancelledRef = useRef(false);

  const stopAudioTranscription = () => {
    transcribeCancelledRef.current = true;
    if (transcribeWorkerRef.current) {
      try { transcribeWorkerRef.current.terminate(); } catch { /* ignore */ }
      transcribeWorkerRef.current = null;
    }
    setAudioTranscribing(false);
    setAudioProgress('');
  };

  useEffect(() => () => {
    transcribeCancelledRef.current = true;
    if (transcribeWorkerRef.current) {
      try { transcribeWorkerRef.current.terminate(); } catch { /* ignore */ }
      transcribeWorkerRef.current = null;
    }
  }, []);

  const handleImportYouTube = async () => {
    const raw = (ytInput || songTitle || '').trim();
    if (!raw) {
      onNotify?.('Pega un enlace de YouTube o escribe el nombre de la alabanza.');
      return;
    }
    if (!window.electronAPI?.fetchYoutubeLyrics) {
      onNotify?.('La extracción desde YouTube está disponible en la aplicación de escritorio.');
      return;
    }
    const normalizedId = extractYouTubeId(raw);
    setYtLoading(true);
    setYtNotice(null);
    try {
      const res = await window.electronAPI.fetchYoutubeLyrics(raw);
      if (res?.ok && res?.lyrics) {
        if (res.title && !songTitle.trim()) setSongTitle(res.title);
        if (res.author && !songAuthor.trim()) setSongAuthor(res.author);
        // Preserva texto previo si ya había contenido escrito en el editor
        setSongLyrics((prev) => {
          const existing = String(prev || '').trim();
          return existing ? `${existing}\n\n${res.lyrics}` : res.lyrics;
        });
        setEditorMode('texto');
        const sourceMsg =
          res.source === 'youtube-cc'
            ? 'Letra extraída desde subtítulos de YouTube. Revísala y guarda.'
            : res.source === 'youtube-description'
              ? 'Letra extraída y limpiada desde la descripción de YouTube. Revísala y ajusta estrofas.'
              : 'Letra encontrada por título. Revísala y ajusta estrofas si hace falta.';
        setYtNotice({ type: 'info', message: sourceMsg, videoId: res.videoId || normalizedId });
        onNotify?.(sourceMsg);
      } else {
        // Nunca borrar la letra previa cuando falla o no hay letra disponible
        if (res?.title && !songTitle.trim()) setSongTitle(res.title);
        if (res?.author && !songAuthor.trim()) setSongAuthor(res.author);
        const msg =
          res?.error ||
          'No se encontraron subtítulos ni letra en la descripción. Puedes transcribir un audio local, pegar la letra o usar "Limpiar WhatsApp".';
        setYtNotice({
          type: 'warning',
          message: msg,
          videoId: res?.videoId || normalizedId || '',
          noLyricsFound: true,
        });
        onNotify?.(msg);
      }
    } catch (err) {
      const msg = 'No se pudo conectar con YouTube (modo offline o sin acceso). Tu texto previo se mantiene intacto.';
      setYtNotice({
        type: 'warning',
        message: msg,
        videoId: normalizedId || '',
        noLyricsFound: true,
      });
      onNotify?.(msg + (err?.message ? ` (${err.message})` : ''));
    } finally {
      setYtLoading(false);
    }
  };

  // Transcripción de audio local en segundo plano (Web Worker) sin congelar la UI ni borrar texto previo
  const handleAudioFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopAudioTranscription();
    transcribeCancelledRef.current = false;
    setAudioTranscribing(true);
    setAudioProgress(
      vocalSeparation
        ? 'Preparando audio con separación vocal...'
        : 'Decodificando audio a 16 kHz...'
    );

    try {
      const pcm = await decodeAudioTo16kPcm(file, { vocalSeparation });
      if (transcribeCancelledRef.current) return;

      const sampleRate = 16000;
      const chunkSamples = sampleRate * 10; // segmentos ligeros de 10 s para no saturar PCs básicas
      const totalChunks = Math.max(1, Math.ceil(pcm.length / chunkSamples));

      const worker = new Worker(
        new URL('../../modules/asistente/localWhisperWorker.js', import.meta.url),
        { type: 'module' }
      );
      transcribeWorkerRef.current = worker;

      const transcribeChunk = (chunkPcm, idx) =>
        new Promise((resolve, reject) => {
          const reqId = `song-${Date.now()}-${idx}`;
          const onMsg = (ev) => {
            const data = ev.data || {};
            if (data.type === 'progress' && data.progress?.status === 'progress') {
              const pct = Math.round(data.progress.progress || 0);
              setAudioProgress(`Cargando modelo local de voz (${pct}%)...`);
              return;
            }
            if (data.id !== reqId) return;
            worker.removeEventListener('message', onMsg);
            worker.removeEventListener('error', onErr);
            if (data.type === 'result') resolve(data.text || '');
            else reject(new Error(data.error || 'Error transcribiendo audio'));
          };
          const onErr = (err) => {
            worker.removeEventListener('message', onMsg);
            worker.removeEventListener('error', onErr);
            reject(new Error(err?.message || 'Error en worker de audio'));
          };
          worker.addEventListener('message', onMsg);
          worker.addEventListener('error', onErr);
          const copy = new Float32Array(chunkPcm);
          worker.postMessage(
            { type: 'transcribe', id: reqId, audio: copy, language: 'es' },
            [copy.buffer]
          );
        });

      const collected = [];
      for (let i = 0; i < totalChunks; i += 1) {
        if (transcribeCancelledRef.current) break;
        setAudioProgress(`Transcribiendo segmento ${i + 1} de ${totalChunks}...`);
        const slice = pcm.subarray(i * chunkSamples, Math.min(pcm.length, (i + 1) * chunkSamples));
        const text = await transcribeChunk(slice, i);
        if (transcribeCancelledRef.current) break;
        if (text && text.trim()) {
          collected.push(text.trim());
        }
      }

      if (!transcribeCancelledRef.current) {
        if (collected.length > 0) {
          const block = collected.join('\n');
          setSongLyrics((prev) => {
            const existing = String(prev || '').trim();
            return existing ? `${existing}\n\n${block}` : block;
          });
          setEditorMode('texto');
          setYtNotice({
            type: 'info',
            message: `Audio transcrito (${collected.length} bloques agregados sin borrar texto previo).`,
          });
          onNotify?.('Transcripción de audio completada. Revisa y ajusta las estrofas.');
        } else {
          onNotify?.('No se detectó voz clara en el archivo de audio.');
        }
      }
    } catch (err) {
      if (!transcribeCancelledRef.current) {
        onNotify?.('No se pudo transcribir el audio: ' + (err?.message || err));
      }
    } finally {
      if (transcribeWorkerRef.current) {
        try { transcribeWorkerRef.current.terminate(); } catch { /* ignore */ }
        transcribeWorkerRef.current = null;
      }
      setAudioTranscribing(false);
      setAudioProgress('');
    }
  };

  const handleOpenExternalYouTube = (videoId) => {
    const url = buildYouTubeWatchUrl(videoId || ytInput);
    if (!url) return;
    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCleanWhatsApp = async () => {
    let source = songLyrics;
    if (!String(source || '').trim() && navigator.clipboard?.readText) {
      try {
        source = await navigator.clipboard.readText();
      } catch { /* ignore */ }
    }
    if (!String(source || '').trim()) {
      onNotify?.('Copia la letra desde WhatsApp o pégala en el cuadro de texto primero.');
      return;
    }
    const cleaned = cleanWhatsAppLyrics(source);
    if (!cleaned) {
      onNotify?.('No se detectó texto válido para limpiar.');
      return;
    }
    setSongLyrics(cleaned);
    setEditorMode('texto');
    onNotify?.('Letra de WhatsApp limpiada y organizada por estrofas.');
  };

  const paletteChords = useMemo(
    () => getDiatonicChordsForKey(songNote || 'C', notation),
    [songNote, notation]
  );

  // Inserta [Acorde] exactamente en la posición del cursor en el textarea
  const insertAtCursor = (snippet) => {
    const el = textareaRef.current;
    if (!el) {
      setSongLyrics((prev) => `${prev}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? songLyrics.length;
    const end = el.selectionEnd ?? start;
    const next = songLyrics.slice(0, start) + snippet + songLyrics.slice(end);
    setSongLyrics(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  // Clic en un acorde de la paleta
  const handlePaletteClick = (chord) => {
    setEraserMode(false);
    setSelectedChord(chord);
    if (editorMode === 'texto') {
      insertAtCursor(`[${chord}]`);
    }
  };

  // Clic sobre una palabra en el modo Visual ("Clic en Palabra")
  const handleVisualWordClick = (lineIdx, tokenIdx) => {
    const lines = String(songLyrics || '').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    const tokens = tokenizeWordsWithChords(lines[lineIdx]);
    const target = tokens[tokenIdx];
    if (!target || target.isSpace) return;

    if (eraserMode) {
      target.chord = '';
      target.raw = target.word;
    } else if (selectedChord) {
      // Si ya tenía el mismo acorde, lo quita (toggle rápido)
      if (target.chord === selectedChord) {
        target.chord = '';
        target.raw = target.word;
      } else {
        target.chord = selectedChord;
        target.raw = `[${selectedChord}]${target.word}`;
      }
    }

    lines[lineIdx] = tokens.map((t) => t.raw).join('');
    setSongLyrics(lines.join('\n'));
  };

  // Auto-combina acordes pegados en 2 líneas (LaCuerda / CifraClub) a ChordPro
  const handleAutoCombine = () => {
    const converted = convertTwoLineChordsToChordPro(songLyrics);
    if (converted === songLyrics) {
      onNotify?.('No se detectaron líneas separadas de acordes para combinar.');
      return;
    }
    setSongLyrics(converted);
    onNotify?.('Acordes combinados automáticamente sobre la letra.');
  };

  const handleClearAllChords = () => {
    if (!hasChords(songLyrics)) return;
    setSongLyrics(stripChords(songLyrics));
    onNotify?.('Se limpiaron todos los acordes de la letra.');
  };

  const handleAddCustomChord = () => {
    const clean = customChord.trim().replace(/^\[|\]$/g, '');
    if (!clean) return;
    setEraserMode(false);
    setSelectedChord(clean);
    setCustomChord('');
    if (editorMode === 'texto') {
      insertAtCursor(`[${clean}]`);
    }
  };

  const lyricsLines = useMemo(() => String(songLyrics || '').split('\n'), [songLyrics]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'Editar Alabanza y Acordes' : 'Nueva Alabanza'}
        className="bg-[#0d121c] border border-white/[0.1] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
              <Music size={16} />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-100">
                {isEditing ? 'Editar Alabanza & Acordes' : 'Nueva Alabanza'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                Coloca acordes con 1 clic sobre cualquier palabra — el proyector principal proyecta solo letra limpia.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Cuerpo scrollable */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
          {/* Metadatos básicos */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <input
              value={songTitle}
              onChange={(e) => setSongTitle(e.target.value)}
              autoFocus
              className="md:col-span-5 bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              placeholder="Título de la alabanza..."
            />
            <input
              value={songAuthor}
              onChange={(e) => setSongAuthor(e.target.value)}
              className="md:col-span-3 bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              placeholder="Autor / Ministerio..."
            />
            <div className="md:col-span-2 flex items-center gap-1">
              <input
                value={songNote}
                onChange={(e) => {
                  setSongNote(e.target.value);
                  if (e.target.value.trim()) setSelectedChord(e.target.value.trim());
                }}
                list="iclvd-quick-keys"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-amber-200 font-semibold focus:border-amber-500 focus:outline-none"
                placeholder="Tono (G, Am)"
              />
              <datalist id="iclvd-quick-keys">
                {QUICK_KEYS.map((k) => <option key={k} value={k} />)}
              </datalist>
            </div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="md:col-span-2 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {/* Importador rápido desde YouTube, Audio local o WhatsApp */}
          <div className="space-y-2 p-2.5 rounded-xl bg-sky-500/[0.06] border border-sky-500/20">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-sky-400" />
                <input
                  value={ytInput}
                  onChange={(e) => setYtInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleImportYouTube();
                    }
                  }}
                  placeholder="Link de YouTube o título (cascada: subtítulos → descripción → título)..."
                  className="w-full h-8 bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={ytLoading || audioTranscribing}
                onClick={handleImportYouTube}
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition disabled:opacity-50"
                title="Extrae título y letra desde YouTube (1. subtítulos CC, 2. descripción limpia, 3. búsqueda por título)"
              >
                {ytLoading ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}
                {ytLoading ? 'Extrayendo...' : 'Extraer de YouTube'}
              </button>
              <input
                ref={audioFileRef}
                type="file"
                accept="audio/*,video/*"
                onChange={handleAudioFileSelected}
                className="hidden"
              />
              {audioTranscribing ? (
                <button
                  type="button"
                  onClick={stopAudioTranscription}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-red-600/25 hover:bg-red-600/35 border border-red-500/40 text-red-200 text-xs font-bold transition"
                  title="Cancelar transcripción de audio"
                >
                  <Square size={11} /> Cancelar
                </button>
              ) : (
                <button
                  type="button"
                  disabled={ytLoading}
                  onClick={() => audioFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/35 text-violet-200 text-xs font-bold transition disabled:opacity-50"
                  title="Transcribir letra desde un archivo MP3/WAV/M4A/video en segundo plano sin congelar la app"
                >
                  <AudioWaveform size={13} /> Transcribir audio
                </button>
              )}
              <button
                type="button"
                onClick={handleCleanWhatsApp}
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-200 text-xs font-bold transition"
                title="Pega o limpia una letra enviada por WhatsApp (quita fechas, remitentes y emojis)"
              >
                <MessageCircle size={13} /> Limpiar WhatsApp
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={vocalSeparation}
                  onChange={(e) => setVocalSeparation(e.target.checked)}
                  disabled={audioTranscribing}
                  className="accent-violet-500 rounded"
                />
                <span>Separación / enfoque vocal al transcribir audio</span>
              </label>
              {audioTranscribing && (
                <span className="inline-flex items-center gap-1.5 text-violet-300 font-semibold">
                  <Loader2 size={12} className="animate-spin" />
                  {audioProgress || 'Transcribiendo en segundo plano...'}
                </span>
              )}
            </div>

            {ytNotice && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                  ytNotice.type === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span className="leading-snug">{ytNotice.message}</span>
                </div>
                {ytNotice.noLyricsFound && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!audioTranscribing && (
                      <button
                        type="button"
                        onClick={() => audioFileRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-600/30 hover:bg-violet-600/45 border border-violet-400/40 text-violet-100 text-[11px] font-bold transition"
                      >
                        <AudioWaveform size={12} /> Transcribir audio
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCleanWhatsApp}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/35 text-emerald-100 text-[11px] font-bold transition"
                    >
                      <MessageCircle size={12} /> Pegar / WhatsApp
                    </button>
                    {ytNotice.videoId && (
                      <button
                        type="button"
                        onClick={() => handleOpenExternalYouTube(ytNotice.videoId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 text-[11px] font-semibold transition"
                      >
                        <ExternalLink size={11} /> Abrir video
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Barra de modos y herramientas de acordes */}
          <div className="bg-zinc-950/70 border border-white/[0.08] rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Switcher Modo Texto (predeterminado) vs Modo Visual */}
              <div className="inline-flex rounded-xl bg-zinc-900 border border-zinc-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setEditorMode('texto')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    editorMode === 'texto'
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <FileText size={13} /> Editar Letra / Texto
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('visual')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    editorMode === 'visual'
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <MousePointerClick size={13} /> Clic en Palabra (Acordes)
                </button>
              </div>

              {/* Acciones inteligentes */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNotation((n) => (n === 'en' ? 'es' : 'en'))}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-[11px] font-semibold text-zinc-300 transition"
                  title="Alternar cifrado americano (C D E) o latino (Do Re Mi)"
                >
                  {notation === 'en' ? 'C · D · E' : 'Do · Re · Mi'}
                </button>
                <button
                  type="button"
                  onClick={handleAutoCombine}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-200 text-xs font-bold transition"
                  title="Si pegaste acordes en una línea arriba de la letra, los fusiona automáticamente"
                >
                  <Wand2 size={13} /> Auto-combinar 2 líneas
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreview((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                    showPreview
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Eye size={13} /> Vista Atril
                </button>
                <button
                  type="button"
                  onClick={() => setShowScaleTable((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                    showScaleTable
                      ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                  title="Mostrar escala diatónica, grados romanos y equivalencia americana/latina"
                >
                  <Music size={13} /> Escala & Grados
                </button>
                {hasChords(songLyrics) && (
                  <button
                    type="button"
                    onClick={handleClearAllChords}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-[11px] font-semibold transition"
                    title="Quitar todos los acordes de esta canción"
                  >
                    Limpiar notas
                  </button>
                )}
              </div>
            </div>

            {/* Tabla de Escala Diatónica & Grados (I-VII · Americano / Latino) */}
            {showScaleTable && (
              <div className="rounded-xl bg-zinc-950/70 border border-sky-500/25 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-sky-300">
                    Escala {scaleTable.keyName} ({scaleTable.keyNameEs})
                  </span>
                  <span className="text-zinc-500">Clic en un acorde para usarlo en la letra</span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {scaleTable.degrees.map((d) => {
                    const labelChord = notation === 'es' ? d.es : d.en;
                    return (
                      <button
                        key={d.roman}
                        type="button"
                        onClick={() => handlePaletteClick(labelChord)}
                        className="rounded-lg bg-zinc-900 hover:bg-sky-500/20 border border-white/[0.08] hover:border-sky-400/50 p-1.5 text-center transition"
                        title={`${d.roman}: ${d.en} / ${d.es} (${d.type})`}
                      >
                        <div className="text-[9px] font-bold text-zinc-500">{d.roman}</div>
                        <div className="text-xs font-bold font-mono text-sky-200">{d.en}</div>
                        <div className="text-[9px] text-zinc-400">{d.es}</div>
                        <div
                          className={`mt-0.5 text-[8px] font-semibold uppercase ${
                            d.type === 'Mayor'
                              ? 'text-emerald-400'
                              : d.type === 'Menor'
                              ? 'text-amber-400'
                              : 'text-purple-400'
                          }`}
                        >
                          {d.type}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Paleta rápida de acordes (adaptada al Tono de la canción) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mr-1">
                Notas ({songNote || 'C'}):
              </span>
              {paletteChords.map((ch) => {
                const active = !eraserMode && selectedChord === ch && editorMode === 'visual';
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => handlePaletteClick(ch)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono border transition ${
                      active
                        ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-lg shadow-amber-500/25'
                        : 'bg-zinc-900 hover:bg-amber-500/20 text-amber-200 border-zinc-800 hover:border-amber-500/40'
                    }`}
                    title={editorMode === 'visual' ? `Seleccionar ${ch} y hacer clic en una palabra` : `Insertar [${ch}] en el cursor`}
                  >
                    {ch}
                  </button>
                );
              })}

              {/* Acorde personalizado */}
              <div className="inline-flex items-center gap-1 ml-1">
                <input
                  value={customChord}
                  onChange={(e) => setCustomChord(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomChord(); } }}
                  placeholder="Otro (ej. F#m7)"
                  className="w-28 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-white font-mono outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomChord}
                  className="p-1.5 rounded-lg bg-zinc-800 hover:bg-amber-600 text-zinc-200 hover:text-white transition"
                  title="Usar acorde personalizado"
                >
                  <Plus size={12} />
                </button>
              </div>

              {editorMode === 'visual' && (
                <button
                  type="button"
                  onClick={() => setEraserMode((v) => !v)}
                  className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                    eraserMode
                      ? 'bg-red-500/25 border-red-400 text-red-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                  title="Haz clic en una palabra para quitar su acorde"
                >
                  <Eraser size={12} /> Borrar nota
                </button>
              )}
            </div>
          </div>

          {/* Área de edición principal (+ Vista previa opcional lado a lado) */}
          <div className={`grid gap-4 ${showPreview ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
            {editorMode === 'visual' ? (
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 min-h-[260px] max-h-[380px] overflow-y-auto custom-scrollbar space-y-2">
                {!songLyrics.trim() ? (
                  <div className="text-center py-12 space-y-3">
                    <p className="text-xs text-zinc-400">
                      Primero escribe o pega la letra en el modo <strong className="text-emerald-300">Editar Letra / Texto</strong>,
                      y luego vuelve aquí para colocar acordes con un solo clic sobre cada palabra.
                    </p>
                    <button
                      type="button"
                      onClick={() => setEditorMode('texto')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                    >
                      <FileText size={13} /> Escribir o pegar letra
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5 flex items-center gap-2">
                      <Sparkles size={13} className="shrink-0" />
                      {eraserMode ? (
                        <span>Modo borrador activo: haz clic sobre cualquier palabra para quitar su acorde.</span>
                      ) : (
                        <span>
                          Acorde activo: <strong className="font-mono text-amber-200">{selectedChord || 'Ninguno'}</strong> — haz clic encima de cualquier palabra para colocarlo o quitarlo.
                        </span>
                      )}
                    </div>
                    <div className="space-y-3 pt-1">
                      {lyricsLines.map((line, li) => {
                        if (!line.trim()) {
                          return <div key={li} className="h-3 border-b border-dashed border-zinc-800/60" />;
                        }
                        const isHeader = /^(coro|estrofa|verso|puente|pre-?coro|intro|final|outro)\b/i.test(line.trim());
                        if (isHeader) {
                          return (
                            <div key={li} className="text-[11px] font-bold uppercase tracking-widest text-emerald-400 pt-1">
                              {line}
                            </div>
                          );
                        }
                        const tokens = tokenizeWordsWithChords(line);
                        return (
                          <div key={li} className="flex flex-wrap items-end gap-y-2 leading-snug">
                            {tokens.map((tok, ti) => {
                              if (tok.isSpace) {
                                return <span key={ti} className="inline-block w-1.5" />;
                              }
                              return (
                                <button
                                  key={ti}
                                  type="button"
                                  onClick={() => handleVisualWordClick(li, ti)}
                                  className="group inline-flex flex-col items-start px-1 py-0.5 rounded-md hover:bg-amber-500/15 transition text-left"
                                  title={eraserMode ? 'Quitar acorde' : `Colocar [${selectedChord}] sobre "${tok.word}"`}
                                >
                                  <span
                                    className={`text-[11px] font-mono font-extrabold min-h-[15px] leading-none px-1 rounded ${
                                      tok.chord
                                        ? 'text-amber-300 bg-amber-500/15 border border-amber-500/30'
                                        : 'text-transparent group-hover:text-amber-400/70'
                                    }`}
                                  >
                                    {tok.chord || (eraserMode ? '×' : selectedChord || '+')}
                                  </span>
                                  <span className="text-sm text-zinc-100 mt-0.5">{tok.word || '\u00A0'}</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {SECTION_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => insertAtCursor(tpl.text)}
                      className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-emerald-300 font-semibold transition"
                    >
                      {tpl.label}
                    </button>
                  ))}
                  <span className="text-[11px] text-zinc-500 ml-auto">
                    Doble salto de línea = nueva diapositiva
                  </span>
                </div>
                <textarea
                  ref={textareaRef}
                  value={songLyrics}
                  onChange={(e) => setSongLyrics(e.target.value)}
                  rows={12}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-zinc-100 focus:border-emerald-500 focus:outline-none resize-y font-mono text-sm leading-relaxed"
                  placeholder={'Pega la letra aquí (incluso con acordes en la línea de arriba y luego pulsa "Auto-combinar 2 líneas").\n\nEjemplo:\n[G]Santo, [C]Santo, [D]Santo\nSeñor [Em]Omnipotente'}
                />
              </div>
            )}

            {/* Vista Previa de Atril en vivo */}
            {showPreview && (
              <div className="bg-[#070a0f] border border-amber-500/25 rounded-xl p-4 max-h-[380px] overflow-y-auto custom-scrollbar space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300 mb-2">
                  Vista previa en Atril de Músicos ({songNote || 'Sin tono'})
                </div>
                {lyricsLines.map((line, idx) => {
                  if (!line.trim()) return <div key={idx} className="h-2.5" />;
                  const segs = parseChordLine(line, 0, notation);
                  return (
                    <div key={idx} className="flex flex-wrap items-end leading-tight">
                      {segs.map((seg, si) => (
                        <span key={si} className="inline-flex flex-col">
                          <span className="text-xs font-mono font-extrabold text-amber-400 min-h-[16px] pr-1.5">
                            {seg.chord || '\u00A0'}
                          </span>
                          <span className="text-sm text-zinc-100 whitespace-pre-wrap">{seg.lyric || '\u00A0'}</span>
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Guardar en himnario:</span>
            <select
              value={formDestination}
              onChange={(e) => setFormDestination(e.target.value)}
              className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="Local">Local</option>
              {(songbooks || []).map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
            </select>
            <input
              ref={importSongInputRef}
              type="file"
              accept=".json,.vision-song.json"
              className="hidden"
              onChange={handleImportSongFile}
            />
            <button
              type="button"
              onClick={() => importSongInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-semibold transition"
              title="Importar alabanza con acordes (.vision-song.json)"
            >
              <Upload size={12} /> Importar
            </button>
            <button
              type="button"
              onClick={handleExportSong}
              disabled={!songTitle.trim() && !songLyrics.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-emerald-500/20 border border-zinc-700 hover:border-emerald-500/40 text-emerald-300 text-[11px] font-semibold transition disabled:opacity-40"
              title="Exportar respaldo con acordes (.vision-song.json)"
            >
              <Download size={12} /> JSON
            </button>
            <button
              type="button"
              onClick={handleExportSongPdf}
              disabled={!songLyrics.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-sky-500/20 border border-zinc-700 hover:border-sky-500/40 text-sky-300 text-[11px] font-semibold transition disabled:opacity-40"
              title="Exportar alabanza en PDF para imprimir"
            >
              <FileText size={12} /> PDF
            </button>
            <button
              type="button"
              onClick={handleCopySongWhatsApp}
              disabled={!songTitle.trim() && !songLyrics.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-green-500/20 border border-zinc-700 hover:border-green-500/40 text-green-300 text-[11px] font-semibold transition disabled:opacity-40"
              title="Copiar letra limpia para enviar por WhatsApp"
            >
              <Copy size={12} /> WhatsApp
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={!songTitle.trim() || !songLyrics.trim()}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/20 disabled:opacity-50"
            >
              {isEditing ? 'Guardar cambios' : 'Guardar Alabanza'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
