import React from 'react';
import {
  Mic,
  Square,
  Scissors,
  Download,
  Trash2,
  Radio,
  Monitor,
  Disc,
} from 'lucide-react';
import {
  useServiceRecorder,
  SEGMENT_PRESETS,
  formatRecDuration,
  formatRecSize,
} from './ServiceRecorderContext';

export default function ServiceAudioRecorder() {
  const recorder = useServiceRecorder();
  if (!recorder) return null;

  const {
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
  } = recorder;

  return (
    <div className="p-4 rounded-2xl bg-zinc-900/65 border border-white/[0.08] space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              recording
                ? 'bg-red-500/20 border-red-500/45 text-red-400 animate-pulse'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
            }`}
          >
            <Disc size={18} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Grabadora del Culto por Partes (Continua sin cortes)</h3>
            <p className="text-[11px] text-zinc-400">
              Sigue grabando aunque cambies a Alabanzas, Biblia o Mensajes · Separa partes en audio ligero listo para WhatsApp.
            </p>
          </div>
        </div>

        {recording && (
          <div className="flex items-center gap-3 px-3 py-1.5 rounded-xl bg-red-950/50 border border-red-500/40">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
            <span className="text-xs font-mono font-bold text-red-200">
              Total {formatRecDuration(elapsedSec)}
            </span>
            <span className="text-[11px] font-mono text-zinc-400">
              · Parte «{currentPartName}»: {formatRecDuration(partElapsedSec)}
            </span>
          </div>
        )}
      </div>

      {/* Controles de fuente y botones de grabación */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5">
          <button
            type="button"
            disabled={recording}
            onClick={() => setSourceMode('mic')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              sourceMode === 'mic' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            } disabled:opacity-50`}
          >
            <Mic size={12} /> Micrófono / Consola
          </button>
          <button
            type="button"
            disabled={recording}
            onClick={() => setSourceMode('system')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              sourceMode === 'system' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            } disabled:opacity-50`}
          >
            <Monitor size={12} /> Audio PC / Zoom
          </button>
        </div>

        {!recording ? (
          <>
            <select
              value={currentPartName}
              onChange={(e) => setCurrentPartName(e.target.value)}
              className="h-9 bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 text-xs text-zinc-200 outline-none focus:border-rose-500"
              title="Nombre del primer segmento a grabar"
            >
              {SEGMENT_PRESETS.filter((s) => s !== 'Culto Completo').map((s) => (
                <option key={s} value={s} className="bg-zinc-900">Iniciar con: {s}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={startRecording}
              className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-lg shadow-rose-600/20"
            >
              <Radio size={14} /> Iniciar Grabación
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {['Alabanzas', 'Predicación', 'Oración y Cierre'].map((seg) => (
                <button
                  key={seg}
                  type="button"
                  disabled={seg === currentPartName}
                  onClick={() => splitToNextPart(seg)}
                  className="h-9 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-35"
                  title={`Cerrar «${currentPartName}» y comenzar nuevo archivo para «${seg}»`}
                >
                  <Scissors size={12} /> Cortar → {seg}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={stopRecording}
              className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition ml-auto"
            >
              <Square size={13} /> Detener Todo
            </button>
          </>
        )}
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-red-950/40 border border-red-500/35 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Lista de grabaciones listas para escuchar y guardar para WhatsApp */}
      {clips.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-white/[0.06]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Audios grabados en esta sesión ({clips.length})
          </div>
          <div className="space-y-2">
            {clips.map((c) => (
              <div
                key={c.id}
                className="p-2.5 rounded-xl bg-zinc-950/75 border border-white/[0.07] flex flex-wrap items-center gap-3"
              >
                <div className="min-w-[150px] flex-1">
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span>{c.label}</span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {formatRecDuration(c.durationSec)} · {formatRecSize(c.sizeBytes)}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-500 font-mono truncate">{c.filename}</div>
                </div>

                <audio controls src={c.url} className="h-8 max-w-[230px]" />

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => saveClipForWhatsApp(c)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <Download size={12} /> Guardar para WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteClip(c.id)}
                    className="p-1.5 rounded-lg bg-zinc-800 hover:bg-red-500/25 text-zinc-400 hover:text-red-300 transition"
                    title="Descartar grabación"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
