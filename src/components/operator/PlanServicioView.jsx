import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, Clock, Plus, Trash2, ChevronUp, ChevronDown, Play, Pause, RotateCcw,
  Music, Users, Wifi, FileText, GripVertical,
} from 'lucide-react';
import { useStore } from '../../store';
import { tipoLabelLista, tipoBadgeClassLista, extraerEstrofasDetalladas } from '../../utils/songUtils';
import { parseChordLine, transposeKey, shortSectionCode, hasChords } from '../../utils/chords';

function addMinutes(hhmm, deltaMin) {
  const [hStr, mStr] = String(hhmm || '19:00').split(':');
  const total = ((parseInt(hStr, 10) || 19) * 60 + (parseInt(mStr, 10) || 0) + deltaMin) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatMMSS(sec) {
  const safe = Math.max(0, Math.round(sec || 0));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export default function PlanServicioView({
  cancionSeleccionada,
  onActivarItem,
  onOpenRemoteSettings,
  onOpenSummary,
  remoteActive = false,
}) {
  const {
    listaCulto, planServicio, setPlanServicio,
    agregarAListaCulto, actualizarItemListaCulto, quitarDeListaCulto, moverItemListaCulto,
    reordenarListaCulto, stageTimer, setStageTimer, textoConAcordes, texto, titulo, tonoActual, enviarTexto,
  } = useStore();

  const [nuevoSegmento, setNuevoSegmento] = useState('');
  const [nuevaDuracion, setNuevaDuracion] = useState(10);
  const [nuevoResponsable, setNuevoResponsable] = useState('');
  const [transpose, setTranspose] = useState(0);
  const [notation, setNotation] = useState('en');
  const [displayRemaining, setDisplayRemaining] = useState(stageTimer.remainingSec);
  const [dragIndex, setDragIndex] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);

  // Actualiza visualización del temporizador cada segundo cuando corre
  useEffect(() => {
    const sync = () => {
      if (stageTimer.running && stageTimer.endsAt) {
        const rem = Math.max(0, Math.round((stageTimer.endsAt - Date.now()) / 1000));
        setDisplayRemaining(rem);
        if (rem === 0) {
          setStageTimer({ running: false, remainingSec: 0, endsAt: null });
        }
      } else {
        setDisplayRemaining(stageTimer.remainingSec);
      }
    };
    sync();
    if (!stageTimer.running) return;
    const id = setInterval(sync, 500);
    return () => clearInterval(id);
  }, [stageTimer, setStageTimer]);

  const startTimer = () => {
    const base = displayRemaining > 0 ? displayRemaining : stageTimer.durationSec;
    setStageTimer({
      running: true,
      remainingSec: base,
      endsAt: Date.now() + base * 1000,
    });
  };

  const pauseTimer = () => {
    const rem = stageTimer.endsAt ? Math.max(0, Math.round((stageTimer.endsAt - Date.now()) / 1000)) : displayRemaining;
    setStageTimer({ running: false, remainingSec: rem, endsAt: null });
  };

  const resetTimer = (mins) => {
    const sec = (mins || Math.round(stageTimer.durationSec / 60) || 30) * 60;
    setStageTimer({ running: false, durationSec: sec, remainingSec: sec, endsAt: null });
  };

  const agregarSegmentoPersonalizado = () => {
    const title = nuevoSegmento.trim();
    if (!title) return;
    agregarAListaCulto({
      tipo: 'evento',
      titulo: title,
      subtitulo: nuevoResponsable.trim() || 'Segmento del servicio',
      duracionMin: Math.max(1, Number(nuevaDuracion) || 5),
      responsable: nuevoResponsable.trim(),
      notas: '',
    });
    setNuevoSegmento('');
    setNuevoResponsable('');
  };

  // Cronograma con horarios calculados
  const cronograma = useMemo(() => {
    let acc = 0;
    const start = planServicio?.horaInicio || '19:00';
    const items = listaCulto.map((it) => {
      const inicio = addMinutes(start, acc);
      const dur = Number(it.duracionMin) || 5;
      acc += dur;
      return { ...it, _inicio: inicio, _dur: dur };
    });
    return { items, totalMin: acc, horaFin: addMinutes(start, acc) };
  }, [listaCulto, planServicio?.horaInicio]);

  // Estrofas detalladas de la canción seleccionada para vista rápida del Atril
  const estrofasAtril = useMemo(
    () => (cancionSeleccionada ? extraerEstrofasDetalladas(cancionSeleccionada) : []),
    [cancionSeleccionada]
  );

  const activeChordText = textoConAcordes || texto || '';
  const shownKey = tonoActual || cancionSeleccionada?.tono || '';

  return (
    <div className="flex-1 flex overflow-hidden min-w-0">
      {/* COLUMNA IZQUIERDA: PLAN DE SERVICIO / CRONOGRAMA */}
      <div className="flex-1 min-w-0 overflow-y-auto p-6 custom-scrollbar space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white/[0.025] border border-white/[0.08] rounded-2xl p-4">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <Calendar size={20} />
            </div>
            <div>
              <input
                value={planServicio?.nombreServicio || ''}
                onChange={(e) => setPlanServicio({ nombreServicio: e.target.value })}
                placeholder="Nombre del servicio (ej. Culto Dominical)"
                className="bg-transparent text-base font-bold text-white outline-none border-b border-transparent focus:border-emerald-500/60"
              />
              <div className="flex items-center gap-3 text-xs text-zinc-400 mt-1">
                <label className="inline-flex items-center gap-1.5">
                  Inicio:
                  <input
                    type="time"
                    value={planServicio?.horaInicio || '19:00'}
                    onChange={(e) => setPlanServicio({ horaInicio: e.target.value })}
                    className="bg-zinc-900 border border-zinc-700 rounded-md px-1.5 py-0.5 text-xs text-zinc-200"
                  />
                </label>
                <span>·</span>
                <span className="text-emerald-300 font-semibold">
                  Fin estimado: {cronograma.horaFin} ({cronograma.totalMin} min)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenSummary && (
              <button
                type="button"
                onClick={onOpenSummary}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/40 text-emerald-200 transition"
              >
                <FileText size={14} /> Resumen del Culto (PDF)
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRemoteSettings}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                remoteActive
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              <Wifi size={14} />
              {remoteActive ? 'Sincronizado con Móviles / Pastor' : 'Compartir al Equipo / Pastor (QR)'}
            </button>
          </div>
        </div>

        {/* Añadir segmento al cronograma (Bienvenida, Oración, Ofrenda, Predicación...) */}
        <div className="bg-white/[0.025] border border-white/[0.08] rounded-2xl p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Añadir segmento al cronograma
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={nuevoSegmento}
              onChange={(e) => setNuevoSegmento(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') agregarSegmentoPersonalizado(); }}
              placeholder="Ej. Bienvenida, Oración, Ofrenda, Predicación..."
              className="flex-1 min-w-[200px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-white focus:border-amber-500 outline-none"
            />
            <input
              value={nuevoResponsable}
              onChange={(e) => setNuevoResponsable(e.target.value)}
              placeholder="Responsable / Equipo"
              className="w-44 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-500 outline-none"
            />
            <label className="inline-flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-300">
              <input
                type="number"
                min={1}
                max={180}
                value={nuevaDuracion}
                onChange={(e) => setNuevaDuracion(Number(e.target.value))}
                className="w-12 bg-transparent text-white outline-none text-center"
              />
              min
            </label>
            <button
              type="button"
              onClick={agregarSegmentoPersonalizado}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition"
            >
              <Plus size={14} /> Añadir
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['Bienvenida y Oración', 'Tiempo de Alabanza', 'Lectura Bíblica', 'Ofrendas y Anuncios', 'Predicación', 'Ministración / Cierre'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setNuevoSegmento(preset)}
                className="px-2.5 py-1 rounded-full bg-zinc-800/70 hover:bg-zinc-700 border border-zinc-700/80 text-[11px] text-zinc-300 transition"
              >
                + {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Lista cronológica editable */}
        <div className="space-y-2.5">
          {cronograma.items.length === 0 ? (
            <div className="text-center py-12 bg-white/[0.02] border border-dashed border-white/[0.08] rounded-2xl text-zinc-500 text-sm">
              Agrega canciones, versículos o segmentos para armar el orden del servicio.
            </div>
          ) : (
            cronograma.items.map((item, i) => (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  setDragIndex(i);
                  setDropIndex(i);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dropIndex !== i) setDropIndex(i);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== i) {
                    reordenarListaCulto(dragIndex, i);
                  }
                  setDragIndex(null);
                  setDropIndex(null);
                }}
                onDragEnd={() => { setDragIndex(null); setDropIndex(null); }}
                className={`border rounded-2xl p-3.5 flex items-center gap-3 transition ${
                  dragIndex === i
                    ? 'opacity-45 border-dashed border-emerald-400 bg-emerald-950/20'
                    : dropIndex === i && dragIndex !== null && dragIndex !== i
                    ? 'border-t-2 border-t-emerald-400 bg-emerald-950/25 border-emerald-500/40'
                    : 'bg-zinc-900/70 border-white/[0.08] hover:border-amber-500/35'
                }`}
              >
                <span className="cursor-grab active:cursor-grabbing text-zinc-600 hover:text-zinc-300 shrink-0" title="Arrastrar para reordenar">
                  <GripVertical size={16} />
                </span>
                <div className="w-14 shrink-0 text-center py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 font-mono text-xs font-bold">
                  {item._inicio}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onActivarItem?.(item)}
                      className="text-sm font-bold text-white hover:text-emerald-300 truncate transition text-left"
                      title="Cargar y proyectar este elemento"
                    >
                      {item.titulo}
                    </button>
                    <span className={`text-[9px] font-bold uppercase tracking-wide rounded px-1.5 py-0.5 ${tipoBadgeClassLista(item.tipo)}`}>
                      {tipoLabelLista(item.tipo)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="inline-flex items-center gap-1 text-zinc-400">
                      <Clock size={11} />
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={item._dur}
                        onChange={(e) => actualizarItemListaCulto(item.id, { duracionMin: Math.max(1, Number(e.target.value) || 1) })}
                        className="w-12 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-zinc-200 text-[11px]"
                      />
                      min
                    </label>
                    <label className="inline-flex items-center gap-1 text-zinc-400">
                      <Users size={11} />
                      <input
                        value={item.responsable || ''}
                        onChange={(e) => actualizarItemListaCulto(item.id, { responsable: e.target.value })}
                        placeholder="Responsable..."
                        className="w-32 bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5 text-emerald-200 text-[11px] outline-none focus:border-emerald-500"
                      />
                    </label>
                    <input
                      value={item.notas || ''}
                      onChange={(e) => actualizarItemListaCulto(item.id, { notas: e.target.value })}
                      placeholder="Nota de producción..."
                      className="flex-1 min-w-[140px] bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5 text-zinc-300 text-[11px] outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button onClick={() => moverItemListaCulto(item.id, -1)} disabled={i === 0} className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30"><ChevronUp size={15} /></button>
                  <button onClick={() => moverItemListaCulto(item.id, 1)} disabled={i === cronograma.items.length - 1} className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30"><ChevronDown size={15} /></button>
                  <button onClick={() => quitarDeListaCulto(item.id)} className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400"><Trash2 size={15} /></button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* COLUMNA DERECHA: TEMPORIZADOR DE ESCENARIO + VISTA ATRIL CON ACORDES */}
      <aside className="w-[410px] shrink-0 border-l border-white/[0.06] bg-zinc-950/60 overflow-y-auto p-5 custom-scrollbar space-y-5">
        {/* Temporizador de Escenario / Predicador */}
        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Clock size={14} /> Temporizador de Escenario
            </span>
            <span className="text-[10px] text-zinc-500">Visible en Atril WiFi</span>
          </div>
          <div className={`text-4xl font-mono font-extrabold text-center py-2 tracking-wider ${
            displayRemaining <= 180 && stageTimer.running ? 'text-red-400 animate-pulse' : 'text-white'
          }`}>
            {formatMMSS(displayRemaining)}
          </div>
          <div className="flex items-center justify-center gap-2">
            {stageTimer.running ? (
              <button onClick={pauseTimer} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition">
                <Pause size={14} /> Pausar
              </button>
            ) : (
              <button onClick={startTimer} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition">
                <Play size={14} /> Iniciar
              </button>
            )}
            <button onClick={() => resetTimer()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition">
              <RotateCcw size={13} /> Reiniciar
            </button>
          </div>
          <div className="flex items-center justify-center gap-1.5 pt-1">
            {[10, 15, 30, 45, 60].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => resetTimer(m)}
                className="px-2.5 py-1 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-300 transition"
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        {/* Vista previa del Atril de Músicos (Acordes + Transpositor) */}
        <div className="bg-white/[0.03] border border-amber-500/25 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Music size={14} /> Atril de Músicos (Acordes)
            </span>
            {shownKey && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px] font-bold">
                Tono: {transposeKey(shownKey, transpose, notation)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <button onClick={() => setTranspose((t) => Math.max(-11, t - 1))} className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold">−1</button>
              <button onClick={() => setTranspose(0)} className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono text-amber-300">
                {transpose === 0 ? 'Orig' : (transpose > 0 ? `+${transpose}` : transpose)}
              </button>
              <button onClick={() => setTranspose((t) => Math.min(11, t + 1))} className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold">+1</button>
            </div>
            <button
              type="button"
              onClick={() => setNotation((n) => (n === 'en' ? 'es' : 'en'))}
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200"
            >
              {notation === 'en' ? 'C D E' : 'Do Re Mi'}
            </button>
          </div>

          {/* Chips rápidos de sección (V1, C, V2, B) */}
          {estrofasAtril.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {estrofasAtril.map((st, idx) => {
                const isAct = activeChordText === st.texto;
                const nextSt = estrofasAtril[idx + 1];
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => enviarTexto(st.texto, cancionSeleccionada?.titulo || '', {
                      etiquetaSeccion: st.tipo,
                      textoConAcordes: st.texto,
                      tonoActual: cancionSeleccionada?.tono || '',
                      siguienteTexto: nextSt ? nextSt.texto : '',
                      siguienteEtiqueta: nextSt ? nextSt.tipo : '',
                    })}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold transition ${
                      isAct
                        ? 'bg-amber-500 text-white shadow'
                        : 'bg-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {shortSectionCode(st.tipo, idx)}
                  </button>
                );
              })}
            </div>
          )}

          {/* Renderizado de letra con acordes alineados sobre cada sílaba */}
          <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-4 space-y-2.5">
            {titulo && <div className="text-[11px] uppercase tracking-widest text-emerald-400 font-bold">{titulo}</div>}
            {activeChordText.split('\n').map((line, li) => {
              const segs = parseChordLine(line, transpose, notation);
              const lineHasChords = segs.some((g) => g.chord);
              return (
                <div key={li} className="flex flex-wrap items-end leading-tight">
                  {lineHasChords ? (
                    segs.map((g, si) => (
                      <span key={si} className="inline-flex flex-col">
                        <span className="text-[12px] font-extrabold text-amber-400 min-h-[16px] pr-1.5">
                          {g.chord || '\u00A0'}
                        </span>
                        <span className="text-sm font-medium text-zinc-100 whitespace-pre-wrap">{g.lyric}</span>
                      </span>
                    ))
                  ) : (
                    <span className="text-sm font-medium text-zinc-100 whitespace-pre-wrap">{line || '\u00A0'}</span>
                  )}
                </div>
              );
            })}
            {!hasChords(activeChordText) && (
              <p className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-800/80">
                Tip: Agrega acordes en formato ChordPro al editar una alabanza, ej. <code className="text-amber-300">[G]Dejé atrás lo que [C]fui</code>. El proyector oculta los acordes al público automáticamente.
              </p>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
