import React, { useState } from 'react';
import {
  Megaphone, Type, Trash2, MessageSquare, Clock, Play, Pause, RotateCcw,
  Wifi, HeartHandshake, Radio, Copy, Check, Tv, Sparkles,
} from 'lucide-react';
import { useStore } from '../../store';
import PeticionesOracionView from './PeticionesOracionView';
import WorshipPadPlayer from './WorshipPadPlayer';
import ServiceAudioRecorder from '../../modules/asistente/ServiceAudioRecorder';

const TABERNACLE_NOTICES = [
  'Reunión de Síndicos al terminar el servicio',
  'Reunión de Directiva al terminar el servicio',
  'Reunión de Iglesia al terminar el servicio',
  'Ofrenda de apoyo a la transmisión internacional',
];

const LIMPIEZA_PREFIX = 'La limpieza semanal del Tabernáculo corresponde a: ';

// Consola Unificada de Servicio:
// Sub-pestaña 1: Avisos Broadcast Glass, Limpieza Semanal, Títulos/Notas, Cronómetro e Intercom WiFi
// Sub-pestaña 2: Peticiones de Oración (WhatsApp, Zoom, WiFi Diáconos y PDF A4 en 4 tarjetas recortables)
// Sub-pestaña 3: Cuenta Regresiva Pre-Culto, Grabadora del Culto por Partes y Lower Thirds Transparente (/stream-overlay)
export default function ConsolaAlertas({
  remoteActive = false,
  remoteStatus = null,
  onOpenRemoteSettings,
  onOpenChat,
  unreadChatCount = 0,
  onNotify,
}) {
  const {
    alertaEmergencia, setAlertaEmergencia, enviarTexto, velocidadCintillo,
    stageTimer, setStageTimer, setEstado, preCulto, setPreCulto,
  } = useStore();

  const [subTab, setSubTab] = useState('avisos'); // 'avisos' | 'peticiones' | 'produccion'

  const alerta = alertaEmergencia || { visible: false, texto: '' };
  const [cintilloTexto, setCintilloTexto] = useState('');
  const [limpiezaNombre, setLimpiezaNombre] = useState('');
  const [tituloSermon, setTituloSermon] = useState('');
  const [subtituloSermon, setSubtituloSermon] = useState('');
  const [notas, setNotas] = useState([]);
  const [nuevaNota, setNuevaNota] = useState('');

  // Pre-culto countdown
  const [preTitulo, setPreTitulo] = useState(preCulto?.titulo || 'El servicio comenzará en breve');
  const [preSubtitulo, setPreSubtitulo] = useState(preCulto?.subtitulo || 'Bienvenidos al Tabernáculo');
  const [preMinutos, setPreMinutos] = useState(Math.max(1, Math.round((preCulto?.durationSec || 300) / 60)));
  const [copiedOverlay, setCopiedOverlay] = useState(false);

  const agregarNota = () => {
    const n = nuevaNota.trim();
    if (!n) return;
    setNotas((prev) => [...prev, n]);
    setNuevaNota('');
  };

  const proyectarLimpieza = () => {
    const resp = limpiezaNombre.trim();
    const textoFinal = resp ? `${LIMPIEZA_PREFIX}${resp}` : LIMPIEZA_PREFIX;
    setCintilloTexto(textoFinal);
    if (resp) {
      setAlertaEmergencia({ visible: true, texto: textoFinal });
      onNotify?.('Aviso de limpieza semanal proyectado.');
    }
  };

  // Cronómetro de púlpito rápido
  const timerSec = stageTimer?.remainingSec ?? stageTimer?.durationSec ?? 1800;
  const mins = Math.floor(timerSec / 60);
  const secs = timerSec % 60;
  const setTimerPreset = (minutes) => {
    setStageTimer({
      running: false,
      durationSec: minutes * 60,
      remainingSec: minutes * 60,
      endsAt: null,
      label: 'Predicación',
    });
  };
  const toggleTimer = () => {
    if (stageTimer?.running) {
      const rem = stageTimer.endsAt
        ? Math.max(0, Math.round((stageTimer.endsAt - Date.now()) / 1000))
        : timerSec;
      setStageTimer({ running: false, remainingSec: rem, endsAt: null });
    } else {
      const rem = timerSec > 0 ? timerSec : (stageTimer?.durationSec || 1800);
      setStageTimer({ running: true, remainingSec: rem, endsAt: Date.now() + rem * 1000 });
    }
  };

  // Pre-Culto Countdown helpers
  const iniciarPreCulto = (minutosOverride) => {
    const m = Math.max(1, Number(minutosOverride ?? preMinutos) || 5);
    setPreMinutos(m);
    const durSec = m * 60;
    setPreCulto({
      active: true,
      titulo: preTitulo.trim() || 'El servicio comenzará en breve',
      subtitulo: preSubtitulo.trim(),
      durationSec: durSec,
      endsAt: Date.now() + durSec * 1000,
    });
    setEstado({ isBlackout: false });
    onNotify?.(`⏱️ Cuenta regresiva Pre-Culto iniciada (${m} min) en el proyector.`);
  };

  const detenerPreCulto = () => {
    setPreCulto({ active: false, endsAt: null });
    onNotify?.('Cuenta regresiva Pre-Culto ocultada.');
  };

  const streamOverlayUrl =
    remoteStatus?.streamOverlayUrl ||
    (remoteStatus?.primaryIp ? `http://${remoteStatus.primaryIp}:${remoteStatus.port || 3550}/stream-overlay` : '');

  const copyOverlayUrl = () => {
    if (!streamOverlayUrl) return;
    navigator.clipboard?.writeText(streamOverlayUrl).catch(() => {});
    setCopiedOverlay(true);
    setTimeout(() => setCopiedOverlay(false), 1800);
    onNotify?.('Enlace /stream-overlay copiado para OBS Studio / Zoom / ManyCam.');
  };

  return (
    <div className="space-y-4">
      {/* Navegación interna de 3 sub-pestañas limpias */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-zinc-900/75 border border-white/[0.08]">
        <button
          type="button"
          onClick={() => setSubTab('avisos')}
          className={`flex-1 min-w-[155px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
            subTab === 'avisos'
              ? 'bg-amber-600 text-white shadow-lg shadow-amber-600/20'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <Megaphone size={14} /> Avisos & Intercom
        </button>
        <button
          type="button"
          onClick={() => setSubTab('peticiones')}
          className={`flex-1 min-w-[175px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
            subTab === 'peticiones'
              ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <HeartHandshake size={14} /> Peticiones de Oración
        </button>
        <button
          type="button"
          onClick={() => setSubTab('produccion')}
          className={`flex-1 min-w-[195px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
            subTab === 'produccion'
              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <Radio size={14} /> Pre-Culto, Grabación & OBS
        </button>
      </div>

      {/* ==================== SUB-PESTAÑA 1: AVISOS & INTERCOM ==================== */}
      {subTab === 'avisos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* COLUMNA IZQUIERDA (7 cols): CINTILLO + TÍTULOS/NOTAS + CRONÓMETRO */}
          <div className="lg:col-span-7 space-y-4">
            {/* Cintillo rápido en vivo (Broadcast Glass) */}
            <div className="bg-zinc-900/50 border border-white/[0.08] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-100 flex items-center gap-2">
                  <Megaphone size={14} className="text-amber-400" /> Aviso Discreto en Pantalla (Broadcast Glass)
                </h3>
                {alerta.visible && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" /> EN VIVO
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  value={cintilloTexto}
                  onChange={(e) => setCintilloTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && cintilloTexto.trim()) {
                      setAlertaEmergencia({ visible: true, texto: cintilloTexto });
                    }
                  }}
                  placeholder="Escribe un aviso o elige una sugerencia del Tabernáculo..."
                  className="flex-1 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  onClick={() => cintilloTexto.trim() && setAlertaEmergencia({ visible: true, texto: cintilloTexto })}
                  className="px-3.5 h-9 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition shrink-0"
                >
                  Proyectar
                </button>
                {alerta.visible && (
                  <button
                    onClick={() => setAlertaEmergencia({ visible: false, texto: '' })}
                    className="px-3 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition shrink-0"
                  >
                    Ocultar
                  </button>
                )}
              </div>

              {/* Sugerencias oficiales del Tabernáculo */}
              <div className="flex flex-wrap items-center gap-1.5">
                {TABERNACLE_NOTICES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setCintilloTexto(c);
                      setAlertaEmergencia({ visible: true, texto: c });
                    }}
                    className="px-2.5 py-1 rounded-full bg-zinc-800/80 border border-zinc-700/80 text-[11px] text-zinc-200 hover:bg-amber-500/20 hover:border-amber-500/40 hover:text-amber-100 transition"
                    title="Clic para cargar y proyectar este aviso"
                  >
                    {c}
                  </button>
                ))}
              </div>

              {/* Campo rápido: Limpieza semanal del Tabernáculo */}
              <div className="p-2.5 rounded-xl bg-zinc-950/75 border border-white/[0.06] flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-amber-200/90 shrink-0">
                  🧹 {LIMPIEZA_PREFIX}
                </span>
                <input
                  type="text"
                  value={limpiezaNombre}
                  onChange={(e) => setLimpiezaNombre(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') proyectarLimpieza(); }}
                  placeholder="Ej. Familia Pérez / Grupo de Jóvenes..."
                  className="flex-1 min-w-[160px] h-8 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 text-xs text-white outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={proyectarLimpieza}
                  className="h-8 px-3 rounded-lg bg-amber-600/85 hover:bg-amber-500 text-white text-[11px] font-bold transition shrink-0"
                >
                  Proyectar
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1">
                <span>Diseño Broadcast Glass oscuro (elegante y discreto sobre cualquier fondo)</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span>Velocidad: {velocidadCintillo ?? 25}s</span>
                  <input
                    type="range"
                    min={10}
                    max={60}
                    step={5}
                    value={velocidadCintillo ?? 25}
                    onChange={(e) => setEstado({ velocidadCintillo: Number(e.target.value) })}
                    className="w-20 accent-amber-500"
                    title="Duración del recorrido si el aviso es largo"
                  />
                </div>
              </div>
            </div>

            {/* Títulos y notas de predicación */}
            <div className="bg-zinc-900/50 border border-white/[0.08] rounded-2xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-100 flex items-center gap-2">
                <Type size={14} className="text-sky-400" /> Títulos, Temas y Puntos del Sermón
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  value={tituloSermon}
                  onChange={(e) => setTituloSermon(e.target.value)}
                  placeholder="Título del sermón (ej. FE PERFECTA)"
                  className="sm:col-span-6 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                />
                <input
                  value={subtituloSermon}
                  onChange={(e) => setSubtituloSermon(e.target.value)}
                  placeholder="Subtítulo / Predicador"
                  className="sm:col-span-4 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                />
                <button
                  onClick={() => enviarTexto(tituloSermon, subtituloSermon, { etiquetaSeccion: 'SERMÓN' })}
                  className="sm:col-span-2 h-9 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition"
                >
                  Proyectar
                </button>
              </div>

              <div className="border-t border-white/[0.06] pt-3 space-y-2">
                <div className="flex gap-2">
                  <input
                    value={nuevaNota}
                    onChange={(e) => setNuevaNota(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') agregarNota(); }}
                    placeholder="Añadir punto o nota rápida del mensaje..."
                    className="flex-1 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    onClick={agregarNota}
                    className="px-3.5 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition"
                  >
                    + Añadir
                  </button>
                </div>
                {notas.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 italic">Sin puntos aún. Añade frases clave para proyectarlas con 1 clic.</p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar">
                    {notas.map((n, i) => (
                      <div key={i} className="flex items-center gap-2 bg-zinc-950/70 border border-white/[0.06] rounded-lg px-2.5 py-1.5">
                        <span className="text-[11px] text-sky-400 font-mono font-bold w-4 shrink-0">{i + 1}</span>
                        <span className="flex-1 min-w-0 text-xs text-zinc-200 truncate">{n}</span>
                        <button
                          onClick={() => enviarTexto(n, tituloSermon || 'Nota', { etiquetaSeccion: `Punto ${i + 1}` })}
                          className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-sky-600 text-[11px] font-semibold text-zinc-200 hover:text-white transition shrink-0"
                        >
                          Proyectar
                        </button>
                        <button
                          onClick={() => setNotas(notas.filter((_, j) => j !== i))}
                          className="text-zinc-500 hover:text-red-400 shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Cronómetro de Púlpito (solo visible en Atril y Portal Pastor) */}
            <div className="bg-zinc-900/50 border border-white/[0.08] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
                  <Clock size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-zinc-100">Cronómetro de Púlpito / Atril</div>
                  <div className="text-[11px] text-zinc-400">Visible solo en tablets de músicos y Portal del Pastor</div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-lg font-bold text-emerald-300 tabular-nums px-2">
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </span>
                {[15, 30, 45].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTimerPreset(m)}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-300 transition"
                  >
                    {m}m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={toggleTimer}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    stageTimer?.running
                      ? 'bg-amber-600 hover:bg-amber-500 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {stageTimer?.running ? <><Pause size={12} /> Pausar</> : <><Play size={12} /> Iniciar</>}
                </button>
                <button
                  type="button"
                  onClick={() => setTimerPreset(Math.max(5, Math.round((stageTimer?.durationSec || 1800) / 60)))}
                  className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition"
                  title="Reiniciar"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
            </div>
          </div>

          {/* COLUMNA DERECHA (5 cols): ACCESO A MENSAJERÍA + PADS DE ADORACIÓN */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="bg-zinc-900/60 border border-emerald-500/20 rounded-2xl p-5 flex flex-col items-center justify-center text-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 flex items-center justify-center relative">
                <MessageSquare size={20} />
                {unreadChatCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-zinc-900">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </div>
              <div className="space-y-1 max-w-xs">
                <h3 className="text-sm font-bold text-emerald-200">
                  Mensajería Interna WiFi
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  El chat en vivo con Músicos, Atril y Pastor tiene su propia sección en la barra izquierda con notificaciones flotantes.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenChat}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 transition shadow-lg shadow-emerald-900/30"
              >
                <MessageSquare size={14} />
                <span>Abrir Mensajería Interna</span>
              </button>
              {!remoteActive && onOpenRemoteSettings && (
                <button
                  type="button"
                  onClick={onOpenRemoteSettings}
                  className="text-[11px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-1.5 transition"
                >
                  <Wifi size={12} /> Activar servidor WiFi primero
                </button>
              )}
            </div>

            <WorshipPadPlayer />
          </div>
        </div>
      )}

      {/* ==================== SUB-PESTAÑA 2: PETICIONES DE ORACIÓN ==================== */}
      {subTab === 'peticiones' && (
        <PeticionesOracionView remoteActive={remoteActive} onNotify={onNotify} />
      )}

      {/* ==================== SUB-PESTAÑA 3: PRE-CULTO, GRABADORA & TRANSMISIÓN ==================== */}
      {subTab === 'produccion' && (
        <div className="space-y-4">
          {/* 1) Cuenta Regresiva Pre-Culto */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-950/35 to-zinc-900/70 border border-indigo-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center text-indigo-300">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Cuenta Regresiva Pre-Culto en Pantalla</h3>
                  <p className="text-[11px] text-zinc-400">
                    Muestra un reloj elegante a pantalla completa antes de iniciar el servicio, sobre tu fondo o ambiente activo.
                  </p>
                </div>
              </div>
              {preCulto?.active && (
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> EN PROYECTOR
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <input
                type="text"
                value={preTitulo}
                onChange={(e) => setPreTitulo(e.target.value)}
                placeholder="Mensaje principal (ej. El servicio comenzará en breve)"
                className="md:col-span-5 h-9 bg-zinc-950/80 border border-zinc-700 rounded-xl px-3 text-xs text-white outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                value={preSubtitulo}
                onChange={(e) => setPreSubtitulo(e.target.value)}
                placeholder="Subtítulo (ej. Bienvenidos al Tabernáculo)"
                className="md:col-span-4 h-9 bg-zinc-950/80 border border-zinc-700 rounded-xl px-3 text-xs text-white outline-none focus:border-indigo-500"
              />
              <div className="md:col-span-3 flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={preMinutos}
                  onChange={(e) => setPreMinutos(Math.max(1, Number(e.target.value) || 5))}
                  className="w-16 h-9 bg-zinc-950/80 border border-zinc-700 rounded-xl px-2 text-xs text-white text-center font-mono outline-none focus:border-indigo-500"
                />
                <span className="text-xs text-zinc-400">min</span>
                {preCulto?.active ? (
                  <button
                    type="button"
                    onClick={detenerPreCulto}
                    className="flex-1 h-9 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition"
                  >
                    Ocultar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => iniciarPreCulto()}
                    className="flex-1 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
                  >
                    Lanzar
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mr-1">Lanzamiento rápido:</span>
              {[3, 5, 10, 15].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => iniciarPreCulto(m)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-indigo-600 text-zinc-200 hover:text-white text-[11px] font-bold transition"
                >
                  ⏱️ {m} minutos
                </button>
              ))}
            </div>
          </div>

          {/* 2) Grabadora del Culto por Partes (WhatsApp) */}
          <ServiceAudioRecorder onNotify={onNotify} />

          {/* 3) Salida Transparente de Transmisión para OBS Studio / ManyCam / vMix / Zoom */}
          <div className="p-4 rounded-2xl bg-zinc-900/65 border border-sky-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-300">
                  <Tv size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Salida Transparente para Transmisión (Lower Thirds · OBS / ManyCam / Zoom)</h3>
                  <p className="text-[11px] text-zinc-400">
                    Envía tus letras, versículos y avisos con fondo 100% transparente directo sobre tus cámaras sin cargar el proyector.
                  </p>
                </div>
              </div>
            </div>

            {remoteActive && streamOverlayUrl ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 bg-zinc-950 border border-sky-500/30 rounded-xl px-3 py-2">
                  <span className="text-xs font-mono text-sky-200 truncate flex-1">{streamOverlayUrl}</span>
                  <button
                    type="button"
                    onClick={copyOverlayUrl}
                    className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
                  >
                    {copiedOverlay ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar URL</>}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const localUrl = `http://127.0.0.1:${remoteStatus?.port || 3550}/stream-overlay`;
                      navigator.clipboard?.writeText(localUrl).catch(() => {});
                      onNotify?.('URL local (127.0.0.1) copiada para ManyCam/OBS en esta misma PC.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Copy size={12} /> URL local (127.0.0.1)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const css = 'body { background-color: rgba(0, 0, 0, 0) !important; margin: 0px auto; overflow: hidden; }';
                      navigator.clipboard?.writeText(css).catch(() => {});
                      onNotify?.('CSS transparente para ManyCam copiado. Pégalo en "Código CSS".');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Copy size={12} /> CSS transparente (ManyCam)
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  <strong className="text-zinc-200">Cómo usar en OBS Studio / ManyCam / vMix:</strong> agrega una fuente de tipo <strong className="text-sky-300">Navegador (Browser Source)</strong>, pega la URL de arriba en resolución <code className="text-zinc-200">1920×1080</code>. En <strong className="text-sky-300">ManyCam</strong>, reemplaza el campo <em>Código CSS</em> usando el botón de arriba para quitar el fondo blanco.
                </p>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-amber-200">
                  Activa el Servidor WiFi local para habilitar la URL <code className="font-mono">/stream-overlay</code> para OBS, ManyCam o Zoom.
                </span>
                {onOpenRemoteSettings && (
                  <button
                    type="button"
                    onClick={onOpenRemoteSettings}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition"
                  >
                    Activar Servidor WiFi
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
