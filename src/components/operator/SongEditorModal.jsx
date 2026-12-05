import React, { useState, useRef, useMemo } from 'react';
import {
  X, Wand2, Music, Eye, MousePointerClick, FileText, Eraser, Plus, Sparkles,
  Link2, MessageCircle, Loader2,
} from 'lucide-react';
import {
  getDiatonicChordsForKey,
  convertTwoLineChordsToChordPro,
  parseChordLine,
  hasChords,
  stripChords,
} from '../../utils/chords';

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
  const [selectedChord, setSelectedChord] = useState(() => (songNote && songNote.trim()) || 'G');
  const [customChord, setCustomChord] = useState('');
  const [eraserMode, setEraserMode] = useState(false);
  const [notation, setNotation] = useState('en'); // 'en' | 'es'
  const [ytInput, setYtInput] = useState('');
  const [ytLoading, setYtLoading] = useState(false);
  const textareaRef = useRef(null);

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
    setYtLoading(true);
    try {
      const res = await window.electronAPI.fetchYoutubeLyrics(raw);
      if (res?.ok && res?.lyrics) {
        if (res.title && !songTitle.trim()) setSongTitle(res.title);
        if (res.author && !songAuthor.trim()) setSongAuthor(res.author);
        setSongLyrics(res.lyrics);
        setEditorMode('texto');
        onNotify?.(
          res.source === 'youtube-cc'
            ? 'Letra extraída de los subtítulos de YouTube. Revísala y guarda.'
            : 'Letra encontrada por título. Revísala y ajusta estrofas si hace falta.'
        );
      } else {
        if (res?.title && !songTitle.trim()) setSongTitle(res.title);
        if (res?.author && !songAuthor.trim()) setSongAuthor(res.author);
        onNotify?.(res?.error || 'No se encontraron subtítulos públicos en ese video.');
      }
    } catch (err) {
      onNotify?.('Error conectando con YouTube: ' + (err?.message || err));
    } finally {
      setYtLoading(false);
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
      onClick={onClose}
    >
      <div
        className="bg-[#0d121c] border border-white/[0.1] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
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

          {/* Importador rápido desde YouTube o WhatsApp */}
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-sky-500/[0.06] border border-sky-500/20">
            <div className="relative flex-1 min-w-[220px]">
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
                placeholder="Pega un link de YouTube o título para extraer la letra automáticamente..."
                className="w-full h-8 bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={ytLoading}
              onClick={handleImportYouTube}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition disabled:opacity-50"
              title="Extrae título y letra desde YouTube (subtítulos CC o buscador de letras)"
            >
              {ytLoading ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}
              {ytLoading ? 'Extrayendo...' : 'Extraer de YouTube'}
            </button>
            <button
              type="button"
              onClick={handleCleanWhatsApp}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-200 text-xs font-bold transition"
              title="Pega o limpia una letra enviada por WhatsApp (quita fechas, remitentes y emojis)"
            >
              <MessageCircle size={13} /> Limpiar WhatsApp
            </button>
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
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span>Guardar en himnario:</span>
            <select
              value={formDestination}
              onChange={(e) => setFormDestination(e.target.value)}
              className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="Local">Local</option>
              {(songbooks || []).map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
            </select>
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
