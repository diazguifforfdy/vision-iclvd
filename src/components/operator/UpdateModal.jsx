import React, { useMemo } from 'react';
import {
  Sparkles, Download, RotateCcw, X, CheckCircle2, Wrench, Info, ArrowRight,
} from 'lucide-react';
import { CURRENT_RELEASE_INFO, parseReleaseNotes } from '../../data/whatsNew';

function formatMB(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function UpdateModal({
  mode = 'available', // 'available' | 'whats-new'
  currentVersion = '',
  updateInfo = null,
  updateProgress = null,
  updateReady = false,
  onDownload,
  onInstall,
  onClose,
}) {
  const parsedSections = useMemo(() => {
    if (mode !== 'available' || !updateInfo) return [];
    return parseReleaseNotes(updateInfo.releaseNotesText || updateInfo.releaseNotes || '');
  }, [mode, updateInfo]);

  const isDownloading = updateProgress !== null && !updateReady;
  const percent = Math.max(0, Math.min(100, Math.round(updateProgress?.percent || 0)));

  if (mode === 'whats-new') {
    const info = CURRENT_RELEASE_INFO;
    return (
      <div
        className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className="bg-[#0d121d] border border-emerald-500/35 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-5 bg-gradient-to-r from-emerald-950/70 via-teal-950/50 to-transparent border-b border-white/[0.08] flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                <Sparkles size={22} />
              </div>
              <div>
                <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase tracking-widest mb-1">
                  Actualización instalada · v{currentVersion || info.version}
                </span>
                <h2 className="text-lg font-bold text-white">
                  ¡Vision ICLVD se actualizó! Mira lo que ahora puedes hacer
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">{info.subtitulo}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.07] transition"
              title="Cerrar"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
                <CheckCircle2 size={14} /> Lo nuevo que puedes hacer ahora
              </h3>
              <ul className="space-y-2">
                {info.puedesHacer.map((item, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm text-zinc-200 leading-relaxed bg-white/[0.025] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
                    <span className="text-emerald-400 font-bold mt-0.5">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-2">
                <Wrench size={14} /> Correcciones y mejoras
              </h3>
              <ul className="space-y-1.5">
                {info.correcciones.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-zinc-300 leading-relaxed px-2">
                    <span className="text-blue-400 font-bold">✓</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                <Info size={14} /> Ten en cuenta (Offline vs WiFi / Internet)
              </h3>
              <ul className="space-y-1.5">
                {info.tenEnCuenta.map((item, i) => (
                  <li key={i} className="text-xs text-amber-100/85 leading-relaxed flex items-start gap-2">
                    <span className="text-amber-400">·</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-white/[0.08] bg-zinc-950/60 flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/20"
            >
              Entendido, empezar a usar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Modo: Nueva actualización disponible / descargando / lista para instalar
  const newVersion = updateInfo?.version || 'nueva';
  const releaseDateStr = updateInfo?.releaseDate
    ? new Date(updateInfo.releaseDate).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' })
    : '';

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#0d121d] border border-emerald-500/40 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-emerald-950/80 via-teal-950/40 to-transparent border-b border-white/[0.08] flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              {updateReady ? <RotateCcw size={22} /> : <Sparkles size={22} />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase tracking-widest">
                  {updateReady ? 'Lista para instalar' : 'Nueva actualización disponible'}
                </span>
                {currentVersion && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
                    v{currentVersion} <ArrowRight size={11} className="text-emerald-400" /> <span className="text-emerald-300 font-bold">v{newVersion}</span>
                  </span>
                )}
                {releaseDateStr && <span className="text-[11px] text-zinc-500">· {releaseDateStr}</span>}
              </div>
              <h2 className="text-lg font-bold text-white">
                {updateReady
                  ? `Vision ICLVD v${newVersion} está lista para instalarse`
                  : `Hay nuevas mejoras disponibles en Vision ICLVD v${newVersion}`}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Revisa los cambios y nuevas herramientas incluidas antes de actualizar. Tu lista de culto, canciones e imágenes se conservan intactas.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.07] transition"
            title="Minimizar a la barra superior"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body: Notas de la versión */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
          {parsedSections.length > 0 ? (
            parsedSections.map((sec, idx) => (
              <div key={idx} className="bg-white/[0.025] border border-white/[0.07] rounded-xl p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  {sec.title}
                </h3>
                <ul className="space-y-1.5">
                  {sec.items.map((item, j) => (
                    <li key={j} className="flex items-start gap-2 text-xs text-zinc-200 leading-relaxed">
                      <span className="text-emerald-400 font-bold mt-0.5">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <div className="bg-white/[0.025] border border-white/[0.07] rounded-xl p-4 text-xs text-zinc-300 leading-relaxed space-y-2">
              <p className="font-semibold text-white">Mejoras y correcciones en v{newVersion}</p>
              <p>
                Esta actualización incluye mejoras de estabilidad, optimización del proyector y nuevas herramientas de cabina.
              </p>
            </div>
          )}

          {/* Barra de progreso durante descarga */}
          {isDownloading && (
            <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-200">Descargando actualización...</span>
                <span className="font-mono text-emerald-300 font-bold">{percent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono">
                <span>
                  {formatMB(updateProgress?.transferred)} / {formatMB(updateProgress?.total)}
                </span>
                {updateProgress?.bytesPerSecond > 0 && (
                  <span>{formatMB(updateProgress.bytesPerSecond)}/s</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-zinc-950/60 flex items-center justify-between gap-3 flex-wrap">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition"
          >
            Recordarme más tarde
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {updateInfo?.downloadUrl && !updateReady && (
              <button
                type="button"
                onClick={() => {
                  const target = updateInfo.pageUrl || updateInfo.downloadUrl;
                  if (window.electronAPI?.openExternal) window.electronAPI.openExternal(target);
                  else window.open(target, '_blank', 'noopener,noreferrer');
                }}
                className="px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-200 text-xs font-semibold transition"
              >
                Sitio de descarga ↗
              </button>
            )}

            {updateReady ? (
              <button
                onClick={onInstall}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/25"
              >
                <RotateCcw size={15} /> Reiniciar e instalar v{newVersion}
              </button>
            ) : (
              <button
                onClick={onDownload}
                disabled={isDownloading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/25 disabled:opacity-50"
              >
                <Download size={15} /> {isDownloading ? `Descargando (${percent}%)…` : `Descargar actualización v${newVersion}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
