import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, Clock, Plus, Trash2, ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
  Play, Pause, RotateCcw, Music, Users, Wifi, FileText, GripVertical, Copy, Download, Save, X, Check,
} from 'lucide-react';
import { useStore } from '../../store';
import WorshipSyncPanel from './WorshipSyncPanel';
import { tipoLabelLista, tipoBadgeClassLista, extraerEstrofasDetalladas, normalizarBusqueda } from '../../utils/songUtils';
import { parseChordLine, transposeKey, shortSectionCode, hasChords } from '../../utils/chords';
import {
  WEEKDAY_SHORT_MONDAY_FIRST,
  formatLocalDateISO,
  formatLongDateEs,
  buildMonthGrid,
  loadServiceCalendar,
  upsertCalendarDay,
  deleteCalendarDay,
  buildDayFromActiveService,
  cloneCalendarDay,
  convertDayToServiceItems,
  normalizeCalendarDay,
} from '../../utils/serviceCalendar';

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
  allSongs = [],
  onNotify,
}) {
  const {
    listaCulto, planServicio, setPlanServicio, bitacoraCulto,
    agregarAListaCulto, actualizarItemListaCulto, quitarDeListaCulto, moverItemListaCulto,
    reordenarListaCulto, reemplazarListaCulto,
    stageTimer, setStageTimer, textoConAcordes, texto, titulo, tonoActual, enviarTexto,
  } = useStore();

  const [nuevoSegmento, setNuevoSegmento] = useState('');
  const [nuevaDuracion, setNuevaDuracion] = useState(10);
  const [nuevoResponsable, setNuevoResponsable] = useState('');
  const [transpose, setTranspose] = useState(0);
  const [notation, setNotation] = useState('en');
  const [displayRemaining, setDisplayRemaining] = useState(stageTimer.remainingSec);
  const [dragIndex, setDragIndex] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);

  // Estado del Calendario Visual de Cultos (colapsado por defecto para no saturar la pantalla)
  const todayISO = useMemo(() => formatLocalDateISO(), []);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showSyncPanel, setShowSyncPanel] = useState(false);
  const [calendarMap, setCalendarMap] = useState(() => loadServiceCalendar());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedDayModal, setSelectedDayModal] = useState(null); // borrador editable del día abierto
  const [newDayActTitle, setNewDayActTitle] = useState('');
  const [newDayActDur, setNewDayActDur] = useState(10);
  const [newDayActResp, setNewDayActResp] = useState('');
  const [newDaySongQuery, setNewDaySongQuery] = useState('');
  const [newDaySongTone, setNewDaySongTone] = useState('');
  const [cloneTargetDate, setCloneTargetDate] = useState('');
  const [calFeedback, setCalFeedback] = useState('');

  const flashCalFeedback = (msg) => {
    setCalFeedback(msg);
    onNotify?.(msg);
    setTimeout(() => setCalFeedback(''), 2600);
  };

  // Sincroniza discretamente las alabanzas proyectadas hoy hacia la entrada del día actual
  const todayProjectedSongsCount = useMemo(
    () => (bitacoraCulto?.eventos || []).filter((e) => e?.categoria === 'alabanza').length,
    [bitacoraCulto?.eventos]
  );

  useEffect(() => {
    if (todayProjectedSongsCount === 0 && listaCulto.length === 0) return;
    setCalendarMap((prev) => {
      const synced = buildDayFromActiveService({
        dateISO: todayISO,
        planServicio,
        listaCulto,
        bitacoraCulto,
        existingDay: prev[todayISO] || null,
      });
      return upsertCalendarDay(prev, todayISO, synced);
    });
  }, [todayProjectedSongsCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthGrid = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, todayISO),
    [viewYear, viewMonth, todayISO]
  );

  const monthServicesCount = useMemo(
    () =>
      monthGrid.cells.filter(
        (c) =>
          c.inCurrentMonth &&
          calendarMap[c.dateISO] &&
          ((calendarMap[c.dateISO].alabanzas?.length || 0) > 0 ||
            (calendarMap[c.dateISO].actividades?.length || 0) > 0 ||
            calendarMap[c.dateISO].predicador ||
            calendarMap[c.dateISO].notas)
      ).length,
    [monthGrid.cells, calendarMap]
  );

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goTodayMonth = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
  };

  const openCalendarDay = (dateISO) => {
    const existing = calendarMap[dateISO];
    let draft;
    if (existing) {
      draft = normalizeCalendarDay(dateISO, existing);
    } else if (dateISO === todayISO && (listaCulto.length > 0 || todayProjectedSongsCount > 0)) {
      draft = buildDayFromActiveService({
        dateISO,
        planServicio,
        listaCulto,
        bitacoraCulto,
      });
    } else {
      draft = normalizeCalendarDay(dateISO, {
        horaInicio: planServicio?.horaInicio || '19:00',
        tipoCulto: 'Culto General',
      });
    }
    setSelectedDayModal(draft);
    setNewDayActTitle('');
    setNewDayActResp('');
    setNewDaySongQuery('');
    setNewDaySongTone('');
    setCloneTargetDate('');
  };

  const guardarServicioActualEnHoy = () => {
    const built = buildDayFromActiveService({
      dateISO: todayISO,
      planServicio,
      listaCulto,
      bitacoraCulto,
      existingDay: calendarMap[todayISO] || null,
    });
    const nextMap = upsertCalendarDay(calendarMap, todayISO, built);
    setCalendarMap(nextMap);
    flashCalFeedback(`📅 Culto de hoy guardado en el calendario (${built.alabanzas.length} alabanzas)`);
  };

  const matchingCatalogSongs = useMemo(() => {
    const q = normalizarBusqueda(newDaySongQuery);
    if (!q || q.length < 2) return [];
    return (allSongs || [])
      .filter((s) => normalizarBusqueda(s.titulo || s.ti || '').includes(q))
      .slice(0, 6);
  }, [allSongs, newDaySongQuery]);

  const addActivityToDraftDay = () => {
    if (!selectedDayModal) return;
    const t = newDayActTitle.trim();
    if (!t) return;
    setSelectedDayModal((prev) => ({
      ...prev,
      actividades: [
        ...(prev.actividades || []),
        {
          id: `act-${Date.now()}`,
          tipo: 'evento',
          titulo: t,
          subtitulo: newDayActResp.trim() || 'Segmento del servicio',
          duracionMin: Math.max(1, Number(newDayActDur) || 10),
          responsable: newDayActResp.trim(),
          notas: '',
        },
      ],
    }));
    setNewDayActTitle('');
    setNewDayActResp('');
  };

  const addSongToDraftDay = (catalogSong = null) => {
    if (!selectedDayModal) return;
    const title = catalogSong ? (catalogSong.titulo || catalogSong.ti || '').trim() : newDaySongQuery.trim();
    if (!title) return;
    setSelectedDayModal((prev) => ({
      ...prev,
      alabanzas: [
        ...(prev.alabanzas || []),
        {
          id: `sng-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          songId: catalogSong?.id ?? null,
          titulo: title,
          autor: catalogSong?.autor || '',
          tono: catalogSong?.tono || newDaySongTone.trim() || '',
          notas: '',
          cantadaEnVivo: false,
        },
      ],
    }));
    setNewDaySongQuery('');
    setNewDaySongTone('');
  };

  const saveDraftDay = () => {
    if (!selectedDayModal) return;
    const nextMap = upsertCalendarDay(calendarMap, selectedDayModal.fecha, selectedDayModal);
    setCalendarMap(nextMap);
    flashCalFeedback(`✓ Guardado culto del ${selectedDayModal.fecha}`);
  };

  const removeSelectedDay = () => {
    if (!selectedDayModal) return;
    const nextMap = deleteCalendarDay(calendarMap, selectedDayModal.fecha);
    setCalendarMap(nextMap);
    setSelectedDayModal(null);
    flashCalFeedback('Registro de fecha eliminado del calendario');
  };

  const syncActiveServiceIntoDraftDay = () => {
    if (!selectedDayModal) return;
    const merged = buildDayFromActiveService({
      dateISO: selectedDayModal.fecha,
      planServicio,
      listaCulto,
      bitacoraCulto: selectedDayModal.fecha === todayISO ? bitacoraCulto : null,
      existingDay: selectedDayModal,
    });
    setSelectedDayModal(merged);
    const nextMap = upsertCalendarDay(calendarMap, merged.fecha, merged);
    setCalendarMap(nextMap);
    flashCalFeedback('✓ Sincronizado con el Plan y Lista de Culto actual');
  };

  const loadDraftDayIntoCurrentService = ({ songsOnly = false } = {}) => {
    if (!selectedDayModal) return;
    const nextMap = upsertCalendarDay(calendarMap, selectedDayModal.fecha, selectedDayModal);
    setCalendarMap(nextMap);
    const { planPatch, items } = convertDayToServiceItems(selectedDayModal, allSongs, { songsOnly });
    if (songsOnly) {
      if (items.length === 0) {
        flashCalFeedback('Esta fecha aún no tiene alabanzas asignadas.');
        return;
      }
      items.forEach((it) => agregarAListaCulto(it));
      flashCalFeedback(`🎵 ${items.length} alabanzas cargadas en la Lista de Culto actual`);
    } else {
      setPlanServicio(planPatch);
      reemplazarListaCulto(items);
      flashCalFeedback(`📋 Plan y ${selectedDayModal.alabanzas.length} alabanzas cargados en el servicio actual`);
    }
    setSelectedDayModal(null);
  };

  const handleCloneDraftToTargetDate = (mode = 'todo') => {
    if (!selectedDayModal || !cloneTargetDate) return;
    const savedSource = upsertCalendarDay(calendarMap, selectedDayModal.fecha, selectedDayModal);
    const nextMap = cloneCalendarDay(savedSource, selectedDayModal.fecha, cloneTargetDate, { mode });
    setCalendarMap(nextMap);
    const targetParts = cloneTargetDate.split('-');
    if (targetParts.length === 3) {
      setViewYear(Number(targetParts[0]));
      setViewMonth(Number(targetParts[1]) - 1);
    }
    flashCalFeedback(
      mode === 'alabanzas'
        ? `🎵 Alabanzas clonadas a ${cloneTargetDate}`
        : `📅 Plan y alabanzas clonados a ${cloneTargetDate}`
    );
  };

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
    <div className="flex-1 flex overflow-hidden min-w-0 relative">
      {/* COLUMNA IZQUIERDA: PLAN DE SERVICIO / CRONOGRAMA + CALENDARIO MENSUAL */}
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
            <button
              type="button"
              onClick={() => setShowCalendar((v) => !v)}
              title="Abrir o cerrar el Calendario Mensual de Cultos y Alabanzas"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                showCalendar
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                  : 'bg-zinc-900/90 hover:bg-zinc-800 border-white/10 text-zinc-200'
              }`}
            >
              <Calendar size={14} className="text-sky-400" />
              <span>Calendario de Cultos</span>
              {monthServicesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-sky-500/25 text-sky-200 text-[10px] font-mono">
                  {monthServicesCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowSyncPanel((v) => !v)}
              title="Especiales, confirmación de músicos y convocatoria por WhatsApp"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                showSyncPanel
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-zinc-900/90 hover:bg-zinc-800 border-white/10 text-zinc-200'
              }`}
            >
              <Users size={14} className="text-emerald-400" />
              <span>Especiales & Equipo</span>
            </button>
            <button
              type="button"
              onClick={guardarServicioActualEnHoy}
              title="Guardar el plan actual y las alabanzas proyectadas hoy en el calendario"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border bg-zinc-900/80 hover:bg-zinc-800 border-white/10 text-emerald-300 transition"
            >
              <Save size={13} /> Guardar Hoy
            </button>
            {onOpenSummary && (
              <button
                type="button"
                onClick={onOpenSummary}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/40 text-emerald-200 transition"
              >
                <FileText size={14} /> Resumen (PDF)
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
              {remoteActive ? 'Sincronizado WiFi' : 'Compartir (QR)'}
            </button>
          </div>
        </div>

        {/* VISTA DESPLEGABLE: ESPECIALES, EQUIPO Y CONVOCATORIA WHATSAPP */}
        {showSyncPanel && (
          <WorshipSyncPanel
            planServicio={planServicio}
            listaCulto={listaCulto}
            onNotify={onNotify}
          />
        )}

        {/* VISTA DESPLEGABLE LIMPIA: CALENDARIO VISUAL MENSUAL DE CULTOS */}
        {showCalendar && (
          <div className="bg-[#0b111a]/95 border border-sky-500/25 rounded-2xl p-4 space-y-3 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-300">
                  📅 {monthGrid.monthLabel}
                </span>
                <span className="text-[11px] text-zinc-400">
                  · Clic en cualquier día para ver, editar o reutilizar cultos y alabanzas
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {calFeedback && (
                  <span className="text-[11px] text-emerald-300 font-semibold mr-2">{calFeedback}</span>
                )}
                <button
                  type="button"
                  onClick={goPrevMonth}
                  className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-white/10 text-zinc-200 transition"
                  title="Mes anterior"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  onClick={goTodayMonth}
                  className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-bold transition"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={goNextMonth}
                  className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-white/10 text-zinc-200 transition"
                  title="Mes siguiente"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAY_SHORT_MONDAY_FIRST.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[10px] font-extrabold uppercase tracking-widest text-zinc-500 py-1"
                >
                  {wd}
                </div>
              ))}

              {monthGrid.cells.map((cell) => {
                const entry = calendarMap[cell.dateISO];
                const songsCount = entry?.alabanzas?.length || 0;
                const actsCount = entry?.actividades?.length || 0;
                const hasContent = Boolean(
                  entry && (songsCount > 0 || actsCount > 0 || entry.predicador || entry.notas)
                );
                return (
                  <button
                    key={cell.dateISO}
                    type="button"
                    onClick={() => openCalendarDay(cell.dateISO)}
                    className={`min-h-[68px] p-2 rounded-xl border text-left flex flex-col justify-between transition ${
                      cell.isToday
                        ? 'bg-emerald-500/12 border-emerald-400/50 hover:border-emerald-300'
                        : hasContent
                        ? 'bg-sky-500/10 border-sky-500/30 hover:border-sky-400/60'
                        : cell.inCurrentMonth
                        ? 'bg-zinc-900/65 border-white/[0.06] hover:bg-zinc-800/70 hover:border-white/15'
                        : 'bg-zinc-950/40 border-white/[0.03] opacity-45 hover:opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold ${
                          cell.isToday
                            ? 'text-emerald-300'
                            : cell.inCurrentMonth
                            ? 'text-zinc-200'
                            : 'text-zinc-500'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      {cell.isToday && (
                        <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300">
                          Hoy
                        </span>
                      )}
                    </div>

                    {hasContent ? (
                      <div className="mt-1 space-y-0.5 min-w-0">
                        <div className="text-[10px] font-semibold text-zinc-100 truncate">
                          {entry.horaInicio ? `${entry.horaInicio} · ` : ''}
                          {entry.tipoCulto || 'Culto'}
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          {songsCount > 0 && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-200">
                              🎵 {songsCount}
                            </span>
                          )}
                          {actsCount > 0 && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-200">
                              📋 {actsCount}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[9px] text-zinc-600 mt-1">+ Programar</div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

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

      {/* VENTANA / PANEL DE DETALLE DEL DÍA EN EL CALENDARIO DE CULTOS */}
      {selectedDayModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedDayModal(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] bg-[#0b1018] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del día */}
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-zinc-950/70">
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-sky-400">
                  Programación e Historial del Culto · {selectedDayModal.fecha}
                </div>
                <h2 className="text-lg font-bold text-white capitalize truncate">
                  {formatLongDateEs(selectedDayModal.fecha)}
                </h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={syncActiveServiceIntoDraftDay}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs font-bold text-emerald-300 transition"
                  title="Traer los datos, actividades y alabanzas del servicio actual de cabina a esta fecha"
                >
                  <RotateCcw size={13} /> Traer servicio actual
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDayModal(null)}
                  className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition"
                  title="Cerrar ventana"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Cuerpo scrollable */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 custom-scrollbar">
              {/* Fila 1: Hora, Tipo de Culto, Predicador y Notas */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-white/[0.025] border border-white/[0.08] rounded-xl p-3.5">
                <label className="md:col-span-2 flex flex-col gap-1 text-xs text-zinc-400">
                  <span className="font-bold text-zinc-300">Hora</span>
                  <input
                    type="time"
                    value={selectedDayModal.horaInicio || '19:00'}
                    onChange={(e) => setSelectedDayModal((p) => ({ ...p, horaInicio: e.target.value }))}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-500"
                  />
                </label>

                <div className="md:col-span-5 flex flex-col gap-1 text-xs text-zinc-400">
                  <span className="font-bold text-zinc-300">Tipo de Culto / Servicio</span>
                  <input
                    value={selectedDayModal.tipoCulto || ''}
                    onChange={(e) => setSelectedDayModal((p) => ({ ...p, tipoCulto: e.target.value }))}
                    placeholder="Ej. Culto Dominical, Servicio de Oración..."
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-500"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {['Culto Dominical', 'Culto de Oración', 'Culto de Jóvenes', 'Servicio Especial'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSelectedDayModal((p) => ({ ...p, tipoCulto: preset }))}
                        className="px-2 py-0.5 rounded-full bg-zinc-800/80 hover:bg-zinc-700 text-[10px] text-zinc-300 transition"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="md:col-span-5 flex flex-col gap-1 text-xs text-zinc-400">
                  <span className="font-bold text-zinc-300">Predicador / Notas del Servicio</span>
                  <input
                    value={selectedDayModal.predicador || ''}
                    onChange={(e) => setSelectedDayModal((p) => ({ ...p, predicador: e.target.value }))}
                    placeholder="Predicador o responsable principal..."
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-500"
                  />
                  <input
                    value={selectedDayModal.notas || ''}
                    onChange={(e) => setSelectedDayModal((p) => ({ ...p, notas: e.target.value }))}
                    placeholder="Tema o notas adicionales..."
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 outline-none focus:border-sky-500"
                  />
                </label>
              </div>

              {/* Fila 2: 2 Columnas -> Alabanzas Cantadas / Asignadas + Actividades / Segmentos */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Columna Alabanzas */}
                <div className="bg-white/[0.025] border border-amber-500/20 rounded-xl p-3.5 space-y-3 flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Music size={14} /> Alabanzas Cantadas o Asignadas ({selectedDayModal.alabanzas?.length || 0})
                    </span>
                  </div>

                  {/* Buscador / alta manual de alabanza */}
                  <div className="space-y-1.5 relative">
                    <div className="flex gap-1.5">
                      <input
                        value={newDaySongQuery}
                        onChange={(e) => setNewDaySongQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addSongToDraftDay(matchingCatalogSongs[0] || null);
                          }
                        }}
                        placeholder="Buscar en himnario o escribir título..."
                        className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-500"
                      />
                      <input
                        value={newDaySongTone}
                        onChange={(e) => setNewDaySongTone(e.target.value)}
                        placeholder="Tono"
                        className="w-14 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-amber-200 outline-none focus:border-amber-500 text-center"
                      />
                      <button
                        type="button"
                        onClick={() => addSongToDraftDay(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shrink-0"
                        title="Añadir alabanza a esta fecha"
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    {matchingCatalogSongs.length > 0 && (
                      <div className="bg-zinc-950 border border-amber-500/35 rounded-xl p-1.5 space-y-1 max-h-40 overflow-y-auto shadow-xl">
                        {matchingCatalogSongs.map((s) => (
                          <button
                            key={s.id || s.titulo}
                            type="button"
                            onClick={() => addSongToDraftDay(s)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-500/15 flex items-center justify-between gap-2 text-xs transition"
                          >
                            <span className="font-semibold text-zinc-100 truncate">{s.titulo || s.ti}</span>
                            <span className="text-[10px] text-amber-300 shrink-0">
                              {s.tono ? `Tono ${s.tono}` : '+ Asignar'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Listado editable de alabanzas */}
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                    {(selectedDayModal.alabanzas || []).length === 0 ? (
                      <div className="text-xs text-zinc-500 italic py-6 text-center">
                        Sin alabanzas registradas para este día.
                      </div>
                    ) : (
                      selectedDayModal.alabanzas.map((songItem, idx) => (
                        <div
                          key={songItem.id || idx}
                          className="flex items-center gap-2 p-2 rounded-lg bg-zinc-950/80 border border-white/[0.06]"
                        >
                          <span className="text-[11px] font-mono text-amber-400 w-5 text-center shrink-0">
                            {idx + 1}.
                          </span>
                          <div className="flex-1 min-w-0">
                            <input
                              value={songItem.titulo}
                              onChange={(e) =>
                                setSelectedDayModal((p) => ({
                                  ...p,
                                  alabanzas: p.alabanzas.map((it, i) =>
                                    i === idx ? { ...it, titulo: e.target.value } : it
                                  ),
                                }))
                              }
                              className="w-full bg-transparent text-xs font-semibold text-white outline-none focus:border-b focus:border-amber-500"
                            />
                            <div className="flex items-center gap-2 mt-0.5">
                              <input
                                value={songItem.tono || ''}
                                onChange={(e) =>
                                  setSelectedDayModal((p) => ({
                                    ...p,
                                    alabanzas: p.alabanzas.map((it, i) =>
                                      i === idx ? { ...it, tono: e.target.value } : it
                                    ),
                                  }))
                                }
                                placeholder="Tono..."
                                className="w-16 bg-zinc-900/90 border border-zinc-800 rounded px-1.5 py-0.2 text-[10px] text-amber-200 outline-none"
                              />
                              {songItem.cantadaEnVivo && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300">
                                  Cantada
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDayModal((p) => ({
                                ...p,
                                alabanzas: p.alabanzas.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 rounded text-zinc-500 hover:text-red-400 transition shrink-0"
                            title="Quitar alabanza"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Columna Actividades / Segmentos */}
                <div className="bg-white/[0.025] border border-sky-500/20 rounded-xl p-3.5 space-y-3 flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                      <Clock size={14} /> Actividades / Segmentos ({selectedDayModal.actividades?.length || 0})
                    </span>
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      value={newDayActTitle}
                      onChange={(e) => setNewDayActTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addActivityToDraftDay();
                        }
                      }}
                      placeholder="Ej. Oración, Lectura, Predicación..."
                      className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-500"
                    />
                    <input
                      value={newDayActResp}
                      onChange={(e) => setNewDayActResp(e.target.value)}
                      placeholder="Resp."
                      className="w-24 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200 outline-none focus:border-sky-500"
                    />
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={newDayActDur}
                      onChange={(e) => setNewDayActDur(Number(e.target.value))}
                      className="w-14 bg-zinc-950 border border-zinc-800 rounded-lg px-1.5 py-1.5 text-xs text-zinc-200 text-center outline-none"
                      title="Duración en minutos"
                    />
                    <button
                      type="button"
                      onClick={addActivityToDraftDay}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shrink-0"
                      title="Añadir actividad"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                    {(selectedDayModal.actividades || []).length === 0 ? (
                      <div className="text-xs text-zinc-500 italic py-6 text-center">
                        Sin segmentos programados para este día.
                      </div>
                    ) : (
                      selectedDayModal.actividades.map((act, idx) => (
                        <div
                          key={act.id || idx}
                          className="flex items-center gap-2 p-2 rounded-lg bg-zinc-950/80 border border-white/[0.06]"
                        >
                          <div className="flex-1 min-w-0">
                            <input
                              value={act.titulo}
                              onChange={(e) =>
                                setSelectedDayModal((p) => ({
                                  ...p,
                                  actividades: p.actividades.map((it, i) =>
                                    i === idx ? { ...it, titulo: e.target.value } : it
                                  ),
                                }))
                              }
                              className="w-full bg-transparent text-xs font-semibold text-white outline-none focus:border-b focus:border-sky-500"
                            />
                            <div className="flex items-center gap-2 mt-0.5 text-[10px] text-zinc-400">
                              <input
                                type="number"
                                min={1}
                                max={180}
                                value={act.duracionMin || 10}
                                onChange={(e) =>
                                  setSelectedDayModal((p) => ({
                                    ...p,
                                    actividades: p.actividades.map((it, i) =>
                                      i === idx ? { ...it, duracionMin: Math.max(1, Number(e.target.value) || 1) } : it
                                    ),
                                  }))
                                }
                                className="w-12 bg-zinc-900 border border-zinc-800 rounded px-1 py-0.2 text-zinc-200"
                              />
                              <span>min</span>
                              <input
                                value={act.responsable || ''}
                                onChange={(e) =>
                                  setSelectedDayModal((p) => ({
                                    ...p,
                                    actividades: p.actividades.map((it, i) =>
                                      i === idx ? { ...it, responsable: e.target.value } : it
                                    ),
                                  }))
                                }
                                placeholder="Responsable..."
                                className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.2 text-emerald-200 outline-none"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDayModal((p) => ({
                                ...p,
                                actividades: p.actividades.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 rounded text-zinc-500 hover:text-red-400 transition shrink-0"
                            title="Quitar actividad"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Fila 3: Reutilizar / Clonar a otra fecha */}
              <div className="bg-zinc-950/90 border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-zinc-300 flex items-center gap-1.5">
                    <Copy size={13} className="text-sky-400" /> Clonar a otra fecha:
                  </span>
                  <input
                    type="date"
                    value={cloneTargetDate}
                    onChange={(e) => setCloneTargetDate(e.target.value)}
                    className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    disabled={!cloneTargetDate}
                    onClick={() => handleCloneDraftToTargetDate('todo')}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 disabled:opacity-40 border border-sky-500/40 text-sky-200 font-bold transition"
                  >
                    Clonar Plan + Alabanzas
                  </button>
                  <button
                    type="button"
                    disabled={!cloneTargetDate}
                    onClick={() => handleCloneDraftToTargetDate('alabanzas')}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 disabled:opacity-40 border border-amber-500/40 text-amber-200 font-bold transition"
                  >
                    Clonar solo Alabanzas
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadDraftDayIntoCurrentService({ songsOnly: true })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-bold transition"
                    title="Agregar únicamente las alabanzas de esta fecha a la Lista de Culto actual"
                  >
                    <Download size={13} /> Usar Alabanzas Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => loadDraftDayIntoCurrentService({ songsOnly: false })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/45 text-emerald-200 font-bold transition"
                    title="Cargar este plan completo y sus alabanzas en el servicio activo de cabina"
                  >
                    <Download size={13} /> Cargar Plan Completo Hoy
                  </button>
                </div>
              </div>
            </div>

            {/* Pie de modal: Eliminar / Guardar */}
            <div className="px-5 py-3.5 border-t border-white/10 bg-zinc-950/80 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={removeSelectedDay}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-200 text-xs font-bold transition"
              >
                <Trash2 size={13} /> Limpiar fecha
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDayModal(null)}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    saveDraftDay();
                    setSelectedDayModal(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg"
                >
                  <Check size={14} /> Guardar en Calendario
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
