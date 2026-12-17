import React, { useMemo, useState, useEffect, useRef } from 'react';
import AmbientBackground from './AmbientBackground';
import {
  parseFondo,
  buildYouTubeEmbedUrl,
  buildYouTubeWatchUrl,
  isYouTubeEmbedErrorPayload,
} from '../utils/mediaUtils';

/**
 * Capa de fondo profesional compartida entre el Proyector en vivo y la Vista Previa.
 * Prioriza fondos locales/persistentes (imágenes, videos MP4 en bucle sin audio y ambientes GPU).
 * Ante Error 153 / inserción bloqueada de YouTube o sin conexión, ofrece fallback limpio sin bloquear la vista previa.
 */
export default function BackgroundMediaLayer({
  fondo,
  ambientePreset,
  modoImagen = 'cover',
  preview = false,
  onOpenExternal = null,
  onFallbackLocalAmbient = null,
}) {
  const parsed = useMemo(() => parseFondo(fondo), [fondo]);
  const [mediaError, setMediaError] = useState(false);
  const [ytEmbedError, setYtEmbedError] = useState(false);
  const [thumbError, setThumbError] = useState(false);
  const mainVideoRef = useRef(null);
  const blurVideoRef = useRef(null);
  const iframeRef = useRef(null);

  useEffect(() => {
    setMediaError(false);
    setYtEmbedError(false);
    setThumbError(false);
  }, [parsed.mediaUrl, parsed.youtubeId]);

  // Asegura reproducción fluida en bucle y 100% silenciada para videos MP4/WebM locales/persistentes
  useEffect(() => {
    if (parsed.kind !== 'video' || !parsed.mediaUrl || mediaError) return undefined;
    const ensurePlay = (el) => {
      if (!el) return;
      try {
        el.muted = true;
        el.defaultMuted = true;
        el.volume = 0;
        el.loop = true;
        const p = el.play?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    };
    ensurePlay(mainVideoRef.current);
    ensurePlay(blurVideoRef.current);
    return undefined;
  }, [parsed.kind, parsed.mediaUrl, mediaError, modoImagen]);

  // Escucha errores del iframe de YouTube (Error 153 / 150 / 101 / sin conexión) en modo proyector
  useEffect(() => {
    if (preview || parsed.kind !== 'youtube' || !parsed.youtubeId) return undefined;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setYtEmbedError(true);
      return undefined;
    }
    const onMessage = (ev) => {
      if (typeof ev.origin === 'string' && !/youtube(-nocookie)?\.com$/i.test(ev.origin.replace(/^https?:\/\//i, ''))) {
        return;
      }
      if (isYouTubeEmbedErrorPayload(ev.data)) {
        setYtEmbedError(true);
      }
    };
    const onOffline = () => setYtEmbedError(true);
    window.addEventListener('message', onMessage);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('offline', onOffline);
    };
  }, [preview, parsed.kind, parsed.youtubeId]);

  const handleVideoEnded = (e) => {
    const el = e?.currentTarget;
    if (!el) return;
    try {
      el.currentTime = 0;
      el.muted = true;
      el.play?.().catch?.(() => {});
    } catch { /* ignore */ }
  };

  // En proyector en vivo, si YouTube falla (Error 153 o sin red), cae suavemente a ambiente local sin mostrar error al público
  const youtubeFailedOnLive = !preview && parsed.kind === 'youtube' && ytEmbedError;
  const hasValidMedia =
    Boolean(parsed.mediaUrl) &&
    !mediaError &&
    !youtubeFailedOnLive &&
    parsed.kind !== 'solid';

  const fallbackAmbientPreset =
    ambientePreset && ambientePreset !== 'ninguno'
      ? ambientePreset
      : youtubeFailedOnLive
      ? 'aurora-esmeralda'
      : null;

  if (!hasValidMedia && fallbackAmbientPreset) {
    return (
      <div className="absolute inset-0 bg-[#030507] pointer-events-none overflow-hidden">
        <AmbientBackground preset={fallbackAmbientPreset} preview={preview} />
      </div>
    );
  }

  if (!hasValidMedia) {
    return (
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: parsed.kind === 'solid' ? parsed.cssBackground : '#05090b' }}
      />
    );
  }

  const objectFitClass =
    modoImagen === 'fill'
      ? 'object-fill'
      : modoImagen === 'contain'
      ? 'object-contain'
      : 'object-cover';

  const isSmartBlur = modoImagen === 'smart-blur';

  // En Vista Previa (cabina): nunca bloquear con iframe Error 153; mostrar tarjeta ligera con miniatura y salida rápida
  if (preview && parsed.kind === 'youtube' && parsed.youtubeId) {
    const watchUrl = buildYouTubeWatchUrl(parsed.youtubeId);
    const thumbUrl = `https://i.ytimg.com/vi/${parsed.youtubeId}/hqdefault.jpg`;
    return (
      <div className="absolute inset-0 bg-[#070b12] overflow-hidden">
        {!thumbError ? (
          <img
            src={thumbUrl}
            alt="Vista previa YouTube"
            onError={() => setThumbError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <AmbientBackground preset={ambientePreset && ambientePreset !== 'ninguno' ? ambientePreset : 'aurora-esmeralda'} preview />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.35) 55%, rgba(0,0,0,0.72) 100%)',
          }}
        />
        <div className="absolute top-1.5 left-1.5 right-1.5 z-20 flex items-center justify-between gap-1 pointer-events-auto">
          <span className="px-1.5 py-0.5 rounded bg-red-600/85 text-white text-[8px] font-bold uppercase tracking-wider shadow">
            YT · {parsed.youtubeId}
          </span>
          <div className="flex items-center gap-1">
            {onOpenExternal && watchUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenExternal(watchUrl);
                }}
                title="Abrir video de YouTube en el navegador externo (salida rápida ante Error 153)"
                className="px-1.5 py-0.5 rounded bg-black/75 hover:bg-red-600 border border-white/20 text-[8px] font-bold text-white transition"
              >
                Navegador ↗
              </button>
            )}
            {onFallbackLocalAmbient && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFallbackLocalAmbient();
                }}
                title="Cambiar a ambiente dinámico local (100% offline)"
                className="px-1.5 py-0.5 rounded bg-emerald-600/85 hover:bg-emerald-500 text-[8px] font-bold text-white transition"
              >
                Ambiente local
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 bg-black pointer-events-none overflow-hidden">
      {parsed.kind === 'youtube' && parsed.youtubeId ? (
        <iframe
          ref={iframeRef}
          key={`yt-${parsed.youtubeId}-${parsed.muted ? 'm1' : 'm0'}`}
          src={buildYouTubeEmbedUrl(parsed.youtubeId, { muted: parsed.muted, preview: false })}
          title="Video de YouTube en Proyección"
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          onError={() => setYtEmbedError(true)}
          onLoad={() => {
            try {
              iframeRef.current?.contentWindow?.postMessage(
                JSON.stringify({ event: 'listening', id: parsed.youtubeId }),
                '*'
              );
            } catch { /* ignore */ }
          }}
          className="absolute inset-0 w-full h-full border-0"
          style={
            parsed.muted
              ? { transform: 'scale(1.06)', pointerEvents: 'none' }
              : { pointerEvents: 'auto' }
          }
        />
      ) : parsed.kind === 'video' ? (
        <>
          {isSmartBlur && (
            <video
              ref={blurVideoRef}
              key={`blur-${parsed.mediaUrl}`}
              src={parsed.mediaUrl}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              onEnded={handleVideoEnded}
              onError={() => setMediaError(true)}
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-55"
            />
          )}
          <video
            ref={mainVideoRef}
            key={`main-${parsed.mediaUrl}`}
            src={parsed.mediaUrl}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onEnded={handleVideoEnded}
            onError={() => setMediaError(true)}
            className={`absolute inset-0 w-full h-full ${isSmartBlur ? 'object-contain' : objectFitClass}`}
          />
        </>
      ) : (
        <>
          {isSmartBlur && (
            <img
              src={parsed.mediaUrl}
              alt=""
              aria-hidden="true"
              onError={() => setMediaError(true)}
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-60 saturate-125"
            />
          )}
          <img
            src={parsed.mediaUrl}
            alt=""
            onError={() => setMediaError(true)}
            className={`absolute inset-0 w-full h-full ${isSmartBlur ? 'object-contain drop-shadow-2xl' : objectFitClass}`}
            style={{ imageRendering: 'auto' }}
          />
        </>
      )}

      {/* Velo oscuro sutil para máxima legibilidad cuando el medio se usa como fondo de letras */}
      {parsed.hasDarkVeil && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.58) 50%, rgba(0,0,0,0.52) 100%)',
          }}
        />
      )}
    </div>
  );
}
