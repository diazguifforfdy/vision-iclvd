// Sección dedicada "Atril / Músicos": usa EXACTAMENTE la misma biblioteca de alabanzas
// que la pestaña Alabanzas (cero duplicación). Cualquier edición de acordes/tono aquí
// se sincroniza al instante con la proyección principal.

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Music, Edit3, Search, Play, Square, Guitar, Radio,
} from 'lucide-react';
import WorshipPadPlayer from './WorshipPadPlayer';
import {
  getDiatonicScaleTable,
  transposeText,
  hasChords,
  stripChords,
} from '../../utils/chords';

function MetronomePanel() {
  const [bpm, setBpm] = useState(72);
  const [beatsPerBar, setBeatsPerBar] = useState(4);
  const [running, setRunning] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);

  const ctxRef = useRef(null);
  const timerRef = useRef(null);
  const beatRef = useRef(0);
  const tapTimesRef = useRef([]);

  const playClick = useCallback((isAccent) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctxRef.current) ctxRef.current = new AudioCtx();
      const ctx = ctxRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isAccent ? 1050 : 720, ctx.currentTime);
      gain.gain.setValueAtTime(isAccent ? 0.25 : 0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.07);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!running) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setCurrentBeat(0);
      beatRef.current = 0;
      return undefined;
    }
    const intervalMs = Math.max(250, Math.round(60000 / Math.max(40, Math.min(220, bpm))));
    const tick = () => {
      const b = beatRef.current % beatsPerBar;
      playClick(b === 0);
      setCurrentBeat(b + 1);
      beatRef.current = (b + 1) % beatsPerBar;
    };
    tick();
    timerRef.current = setInterval(tick, intervalMs);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, bpm, beatsPerBar, playClick]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (ctxRef.current) {
        const ctx = ctxRef.current;
        ctxRef.current = null;
        try { ctx.close().catch(() => {}); } catch { /* ignore */ }
      }
    };
  }, []);

  const handleTapTempo = () => {
    const now = Date.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent.slice(-5);
    if (recent.length >= 2) {
      const diffs = [];
      for (let i = 1; i < recent.length; i += 1) {
        diffs.push(recent[i] - recent[i - 1]);
      }
      const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const calc = Math.round(60000 / avgMs);
      if (calc >= 40 && calc <= 220) setBpm(calc);
    }
  };

  return (
    <div className="bg-zinc-900/60 border border-amber-500/25 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200 flex items-center gap-2">
            <Radio size={14} className="text-amber-400" />
            Metrónomo &amp; Tap Tempo
          </h3>
          <p className="text-[10px] text-zinc-400 mt-0.5">
            100% offline · ideal para ensayos y dirigir entradas
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRunning((r) => !r)}
          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition ${
            running
              ? 'bg-red-600/80 hover:bg-red-500 text-white'
              : 'bg-amber-600 hover:bg-amber-500 text-white'
          }`}
        >
          {running ? <><Square size={11} /> Parar</> : <><Play size={11} /> {bpm} BPM</>}
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setBpm((b) => Math.max(40, b - 2))}
          className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold"
        >
          −
        </button>
        <input
          type="range"
          min={40}
          max={220}
          value={bpm}
          onChange={(e) => setBpm(Number(e.target.value))}
          aria-label="Tempo BPM"
          className="flex-1 accent-amber-500"
        />
        <button
          type="button"
          onClick={() => setBpm((b) => Math.min(220, b + 2))}
          className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold"
        >
          +
        </button>
        <button
          type="button"
          onClick={handleTapTempo}
          className="px-3 h-8 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold transition"
        >
          Tap
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {[3, 4, 6].map((sig) => (
            <button
              key={sig}
              type="button"
              onClick={() => setBeatsPerBar(sig)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition ${
                beatsPerBar === sig
                  ? 'bg-amber-500/25 border border-amber-400/50 text-amber-200'
                  : 'bg-zinc-950 border border-white/[0.06] text-zinc-400 hover:text-white'
              }`}
            >
              {sig === 6 ? '6/8' : `${sig}/4`}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: beatsPerBar }).map((_, idx) => {
            const active = running && currentBeat === idx + 1;
            return (
              <span
                key={idx}
                className={`w-3 h-3 rounded-full transition-all ${
                  active
                    ? idx === 0
                      ? 'bg-amber-300 scale-125 shadow-[0_0_8px_rgba(252,211,77,0.8)]'
                      : 'bg-emerald-400 scale-110'
                    : 'bg-zinc-800 border border-white/10'
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function AtrilView({
  allSongs = [],
  selectedSong = null,
  onSelectSong,
  onEditSong,
  onProjectSong,
}) {
  const [search, setSearch] = useState('');
  const [transpose, setTranspose] = useState(0);
  const [showChords, setShowChords] = useState(true);
  const [notation, setNotation] = useState('en');

  const activeSong = selectedSong || allSongs[0] || null;

  useEffect(() => {
    setTranspose(0);
  }, [activeSong?.id, activeSong?.titulo]);

  const filteredSongs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = Array.isArray(allSongs) ? allSongs : [];
    if (!q) return list.slice(0, 60);
    return list
      .filter((s) =>
        `${s.titulo || ''} ${s.autor || ''} ${s.tono || ''}`.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [allSongs, search]);

  const scaleTable = useMemo(
    () => getDiatonicScaleTable(activeSong?.tono || 'C'),
    [activeSong?.tono]
  );

  const stanzas = useMemo(() => {
    if (!activeSong) return [];
    const list = Array.isArray(activeSong.estrofas) && activeSong.estrofas.length > 0
      ? activeSong.estrofas
      : String(activeSong.letra || activeSong.le || '')
          .split(/\n\s*\n+/)
          .filter((b) => b.trim());
    return list.map((e) => {
      const raw = typeof e === 'string' ? e : (e?.texto || '');
      return showChords
        ? transposeText(raw, transpose, notation)
        : stripChords(raw);
    });
  }, [activeSong, showChords, transpose, notation]);

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0 overflow-y-auto lg:overflow-hidden">
      {/* COLUMNA IZQUIERDA (4 cols): Biblioteca sincronizada + Pads + Metrónomo */}
      <div className="lg:col-span-4 flex flex-col gap-3 min-h-0 lg:overflow-y-auto custom-scrollbar pr-0.5">
        <div className="bg-zinc-900/60 border border-white/[0.08] rounded-2xl p-3 flex flex-col gap-2.5 flex-1 min-h-[220px]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
              <Guitar size={14} /> Cancionero (Sincronizado)
            </h3>
            <span className="text-[10px] text-zinc-500 font-mono">{filteredSongs.length}</span>
          </div>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar alabanza o tono..."
              className="w-full h-8 bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 custom-scrollbar pr-1">
            {filteredSongs.map((s, idx) => {
              const isAct = Boolean(
                activeSong &&
                ((activeSong.id && s.id && activeSong.id === s.id) ||
                  (!activeSong.id && !s.id && activeSong.titulo && activeSong.titulo === s.titulo))
              );
              const rawText = (s.estrofas || []).map((x) => (typeof x === 'string' ? x : x?.texto || '')).join(' ');
              const conAcordes = hasChords(rawText);
              return (
                <button
                  key={s.id || `${s.titulo}-${idx}`}
                  type="button"
                  onClick={() => onSelectSong?.(s)}
                  className={`w-full text-left px-2.5 py-2 rounded-xl border text-xs transition flex items-center justify-between gap-2 ${
                    isAct
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
                      : 'bg-zinc-950/50 border-transparent hover:bg-zinc-800/70 text-zinc-200'
                  }`}
                >
                  <span className="truncate font-semibold">{s.titulo}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {conAcordes && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px] font-bold">
                        ACORDES
                      </span>
                    )}
                    {s.tono && (
                      <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-zinc-200 text-[10px] font-mono">
                        {s.tono}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <WorshipPadPlayer />
        <MetronomePanel />
      </div>

      {/* COLUMNA DERECHA (8 cols): Hoja de Atril en vivo + Escala Diatónica + Editar Acordes */}
      <div className="lg:col-span-8 flex flex-col bg-zinc-900/60 border border-white/[0.08] rounded-2xl overflow-hidden min-h-0">
        {!activeSong ? (
          <div className="flex-1 flex flex-col items-center justify-center text-zinc-500 p-8 text-center">
            <Music size={34} className="opacity-25 mb-2" />
            <p className="text-sm font-semibold text-zinc-300">Selecciona una alabanza</p>
            <p className="text-xs text-zinc-500 mt-1">
              Los acordes que edites aquí se sincronizan automáticamente con la proyección principal.
            </p>
          </div>
        ) : (
          <>
            <div className="px-5 py-3.5 border-b border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-white truncate">{activeSong.titulo}</h2>
                <div className="text-[11px] text-zinc-400 flex items-center gap-2">
                  <span>{activeSong.autor || 'Anónimo'}</span>
                  {activeSong.tono && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono font-bold">
                      Tono base: {activeSong.tono}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTranspose((t) => Math.max(-11, t - 1))}
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200"
                >
                  −1
                </button>
                <button
                  type="button"
                  onClick={() => setTranspose(0)}
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-mono text-emerald-300"
                >
                  {transpose === 0 ? '0' : transpose > 0 ? `+${transpose}` : transpose}
                </button>
                <button
                  type="button"
                  onClick={() => setTranspose((t) => Math.min(11, t + 1))}
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200"
                >
                  +1
                </button>
                <button
                  type="button"
                  onClick={() => setNotation((n) => (n === 'en' ? 'es' : 'en'))}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-zinc-200"
                >
                  {notation === 'en' ? 'C D E' : 'Do Re'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowChords((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    showChords
                      ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {showChords ? 'Acordes ON' : 'Solo Letra'}
                </button>
                <button
                  type="button"
                  onClick={() => onEditSong?.(activeSong)}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <Edit3 size={13} /> Editar Notas
                </button>
                {onProjectSong && (
                  <button
                    type="button"
                    onClick={() => onProjectSong(activeSong)}
                    className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-100 text-xs font-bold transition"
                  >
                    Proyectar
                  </button>
                )}
              </div>
            </div>

            {/* Escala diatónica compacta (getDiatonicScaleTable retorna { keyLabel, degrees: [{ roman, en, es, type }] }) */}
            {Array.isArray(scaleTable?.degrees) && scaleTable.degrees.length > 0 && (
              <div className="px-5 py-2 border-b border-white/[0.06] bg-zinc-950/50 flex flex-wrap items-center gap-1.5 shrink-0">
                <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold mr-1">
                  Escala ({scaleTable.keyLabel || activeSong.tono || 'C'}):
                </span>
                {scaleTable.degrees.map((d) => (
                  <span
                    key={d.roman}
                    className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[10px] text-zinc-200 font-mono"
                    title={d.type || ''}
                  >
                    <strong className="text-emerald-300">{d.roman}</strong> {notation === 'es' ? d.es : d.en}
                  </span>
                ))}
              </div>
            )}

            {/* Hoja de letra y acordes */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
              {stanzas.map((txt, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl bg-zinc-950/70 border border-white/[0.06] whitespace-pre-wrap overflow-x-auto font-mono text-sm leading-relaxed text-zinc-100"
                >
                  <div className="text-[10px] font-sans uppercase tracking-wider text-zinc-500 font-bold mb-1.5">
                    Bloque {idx + 1}
                  </div>
                  {txt}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
