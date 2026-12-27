import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'react';
import { useStore, PROJECTOR_SYNC_KEYS, computeTeleprompterOffsetVh } from '../store';
import BackgroundMediaLayer from './BackgroundMediaLayer';
import { stripChords } from '../utils/chords';
import { buildWordByWordPairs } from '../modules/biblia/bilingualBible';

export const PROJECTOR_BROADCAST_CHANNEL = 'vision-iclvd-projector-v1';

function hexToRgba(hex, alpha = 0.85) {
  const clean = String(hex || '#000000').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return `rgba(0,0,0,${alpha})`;
}

function ProjectorClock() {
  const format = () =>
    new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: true });
  const [time, setTime] = useState(format);
  useEffect(() => {
    const id = setInterval(() => setTime(format()), 15000);
    return () => clearInterval(id);
  }, []);
  return <span className="tabular-nums">{time}</span>;
}

function PreCultoOverlay({ preCulto }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const remSec = preCulto?.endsAt
    ? Math.max(0, Math.ceil((preCulto.endsAt - now) / 1000))
    : Math.max(0, Number(preCulto?.durationSec) || 300);
  const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
  const ss = String(remSec % 60).padStart(2, '0');

  return (
    <div className="absolute inset-0 z-25 flex flex-col items-center justify-center text-center px-12 bg-black/45 backdrop-blur-[2px]">
      <span className="text-[clamp(14px,2.2vh,24px)] uppercase tracking-[0.35em] text-emerald-300/90 font-semibold mb-4">
        {preCulto?.subtitulo || 'Bienvenidos al Tabernáculo'}
      </span>
      <h1 className="text-[clamp(28px,5.2vh,64px)] font-extrabold text-white tracking-tight max-w-4xl leading-tight drop-shadow-2xl mb-8">
        {preCulto?.titulo || 'El servicio comenzará en breve'}
      </h1>
      <div className="px-10 py-5 rounded-3xl bg-[#071019]/80 border border-emerald-400/35 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
        <div className="font-mono text-[clamp(48px,13vh,150px)] font-black tracking-wider text-white tabular-nums leading-none">
          {remSec === 0 ? '00:00' : `${mm}:${ss}`}
        </div>
      </div>
    </div>
  );
}

// Capa ligera de Lectura Continua (desplazamiento vertical suave GPU-composited, 0 re-renders por frame)
function TeleprompterLayer({
  teleprompter,
  visible,
  fuente,
  negrita,
  mayusculas,
  colorTexto,
  computedTextShadow,
  strokeWidth,
  strokeColor,
  interlineado,
  paddingLateral,
  mostrarBarraInferior,
  textAlign,
}) {
  const nudgeTeleprompter = useStore((s) => s.nudgeTeleprompter);
  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const jumpBaseVhRef = useRef(0);
  const localWheelVhRef = useRef(0);
  const localHoldUntilRef = useRef(0);
  const lastSeqRef = useRef(-1);
  const lastMensajeRef = useRef(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return undefined;

    if (teleprompter.mensajeId !== lastMensajeRef.current) {
      lastMensajeRef.current = teleprompter.mensajeId;
      jumpBaseVhRef.current = 0;
      localWheelVhRef.current = 0;
      localHoldUntilRef.current = 0;
    }

    // Resuelve saltos manuales a párrafo específico o reinicio al inicio
    if (teleprompter.manualSeq !== lastSeqRef.current) {
      lastSeqRef.current = teleprompter.manualSeq;
      localWheelVhRef.current = 0;

      if (teleprompter.jumpToNumero === -1) {
        jumpBaseVhRef.current = 0;
      } else if (teleprompter.jumpToNumero != null) {
        const target = track.querySelector(`[data-tp-num="${teleprompter.jumpToNumero}"]`);
        const vpH = Math.max(1, viewport.clientHeight);
        if (target) {
          const topComfortPx = Math.round(vpH * 0.14);
          jumpBaseVhRef.current = Math.max(0, ((target.offsetTop - topComfortPx) / vpH) * 100);
        } else {
          jumpBaseVhRef.current = 0;
        }
      }
    }

    const applyTransform = (nowMs) => {
      const vpH = Math.max(1, viewport.clientHeight);
      const maxScrollPx = Math.max(0, track.scrollHeight - vpH * 0.55);
      const inManualHold =
        nowMs < (Number(teleprompter.manualHoldUntil) || 0) ||
        nowMs < localHoldUntilRef.current;
      track.style.transition = inManualHold
        ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      const relVh = computeTeleprompterOffsetVh(teleprompter, nowMs);
      const totalVh = Math.max(0, jumpBaseVhRef.current + relVh + localWheelVhRef.current);
      const rawPx = (totalVh / 100) * vpH;
      const isLoop = Boolean(teleprompter.loop) && maxScrollPx > 40;
      const offsetPx = isLoop ? (rawPx % maxScrollPx) : Math.min(maxScrollPx, rawPx);
      track.style.transform = `translate3d(0, ${-offsetPx.toFixed(2)}px, 0)`;
      return isLoop ? true : offsetPx < maxScrollPx;
    };

    // Aplica posición inmediata (también cubre el estado pausado con 0% CPU)
    applyTransform(Date.now());

    if (!teleprompter.playing || !visible) {
      return undefined;
    }

    let rafId = 0;
    const step = () => {
      const hasMore = applyTransform(Date.now());
      if (hasMore) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [teleprompter, visible]);

  const handleWheel = (e) => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;
    const vpH = Math.max(1, viewport.clientHeight);
    const deltaVh = (e.deltaY / vpH) * 100 * 0.55;
    // En la Vista Previa del operador sincroniza también al proyector con pausa suave
    if (typeof window !== 'undefined' && window.location.hash !== '#/proyector' && typeof nudgeTeleprompter === 'function') {
      nudgeTeleprompter(deltaVh);
      return;
    }
    localWheelVhRef.current += deltaVh;
    localHoldUntilRef.current = Date.now() + 1200;
    track.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
    const maxScrollPx = Math.max(0, track.scrollHeight - vpH * 0.55);
    const relVh = computeTeleprompterOffsetVh(teleprompter, Date.now());
    const totalVh = Math.max(0, jumpBaseVhRef.current + relVh + localWheelVhRef.current);
    const offsetPx = Math.min(maxScrollPx, (totalVh / 100) * vpH);
    track.style.transform = `translate3d(0, ${-offsetPx.toFixed(2)}px, 0)`;
  };

  const fontScale = Math.max(0.75, Math.min(1.65, Number(teleprompter.fontScale) || 1));
  const lineH = Math.max(1.5, (Number(interlineado) || 1.18) + 0.28);
  const fullHeading = `${teleprompter.codigo ? `${teleprompter.codigo} · ` : ''}${teleprompter.titulo || ''}`.trim();
  const strongContrastShadow = computedTextShadow
    ? `${computedTextShadow}, 0 2px 14px rgba(0,0,0,0.88), 0 1px 3px rgba(0,0,0,0.95)`
    : '0 3px 16px rgba(0,0,0,0.9), 0 1px 3px rgba(0,0,0,0.96)';
  const paragraphFontSize = `clamp(${Math.round(22 * fontScale)}px, ${(4.5 * fontScale).toFixed(2)}vh, ${Math.round(74 * fontScale)}px)`;
  const headingFontSize = `clamp(${Math.round(16 * fontScale)}px, ${(2.6 * fontScale).toFixed(2)}vh, ${Math.round(38 * fontScale)}px)`;

  return (
    <div
      ref={viewportRef}
      onWheel={handleWheel}
      className="absolute inset-0 z-10 overflow-hidden transition-opacity duration-500 ease-out"
      style={{
        opacity: visible ? 1 : 0,
        bottom: mostrarBarraInferior ? '3rem' : 0,
        paddingLeft: `${paddingLateral ?? 8}%`,
        paddingRight: `${paddingLateral ?? 8}%`,
        fontFamily: fuente,
        color: colorTexto,
        textAlign: textAlign === 'right' ? 'right' : textAlign === 'center' ? 'center' : 'left',
        background: 'linear-gradient(180deg, rgba(3,7,10,0.38) 0%, rgba(3,7,10,0.56) 20%, rgba(3,7,10,0.56) 80%, rgba(3,7,10,0.38) 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 9%, black 89%, transparent 100%)',
        maskImage: 'linear-gradient(to bottom, transparent 0%, black 9%, black 89%, transparent 100%)',
      }}
    >
      <div
        ref={trackRef}
        style={{
          willChange: 'transform',
          contain: 'layout style',
          paddingTop: '14vh',
          paddingBottom: '55vh',
        }}
        className="w-full max-w-[min(86%,72ch)] mx-auto space-y-[3.5vh]"
      >
        {fullHeading && (
          <div
            className={`pb-[2.2vh] border-b border-white/20 tracking-[0.14em] opacity-90 font-semibold ${
              mayusculas ? 'uppercase' : ''
            }`}
            style={{
              fontSize: headingFontSize,
              textShadow: strongContrastShadow,
            }}
          >
            {fullHeading}
          </div>
        )}

        {(teleprompter.parrafos || []).map((p, idx) => (
          <p
            key={`${p.numero}-${idx}`}
            data-tp-num={p.numero}
            style={{
              fontSize: paragraphFontSize,
              lineHeight: lineH,
              fontWeight: negrita ? 700 : 600,
              textShadow: strongContrastShadow,
              WebkitTextStroke: strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : undefined,
            }}
            className={`tracking-normal break-words ${mayusculas ? 'uppercase' : ''}`}
          >
            <span className="inline-block mr-[0.45em] text-[0.54em] font-mono opacity-65 align-middle">
              ¶{p.numero}
            </span>
            {p.texto}
          </p>
        ))}
      </div>
    </div>
  );
}

export default function ProyectorView() {
  const {
    texto,
    titulo,
    textoSecundario,
    tituloSecundario,
    etiquetaSeccion,
    fondo,
    ambientePreset,
    transicion,
    mostrarBarraInferior,
    bilingualModeType,
    isBlackout,
    showText,
    fuente,
    negrita,
    autoSize,
    tamanoLetra,
    tamanoMaximoAuto,
    mayusculas,
    colorTexto,
    colorSombra,
    sombraBlur,
    sombraOpacidad,
    interlineado,
    paddingSuperior,
    paddingLateral,
    strokeWidth,
    strokeColor,
    alineacionVertical,
    alineacionHorizontal,
    aspectRatio,
    mostrarGuiasSeguras,
    alertaEmergencia,
    preCulto,
    iluminacion,
    modoImagen,
    mostrarPieFoto,
    pieFoto,
    velocidadCintillo,
    teleprompter,
  } = useStore();

  const isTeleprompterActive = Boolean(
    teleprompter?.active && Array.isArray(teleprompter.parrafos) && teleprompter.parrafos.length > 0
  );

  const canvasRef = useRef(null);
  const blockRef = useRef(null);
  const animRef = useRef(null);
  const textRef = useRef(null);
  const subTextRef = useRef(null);
  const wordMeasureRef = useRef(null);
  const [fontSize, setFontSize] = useState(48);

  // Limpia cualquier etiqueta de acordes [G], [Am7] antes de proyectar al público
  const textoLimpio = useMemo(() => stripChords(texto || ''), [texto]);
  const textoSecundarioLimpio = useMemo(() => stripChords(textoSecundario || ''), [textoSecundario]);
  const hasBilingual = Boolean(textoSecundarioLimpio && textoSecundarioLimpio.trim());

  // Animación GPU suave sin desmontar el nodo DOM (evita referencias obsoletas en ResizeObserver)
  useEffect(() => {
    const el = animRef.current;
    if (!el || typeof el.animate !== 'function' || transicion === 'none') return;
    try {
      if (transicion === 'slide') {
        el.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } else if (transicion === 'rise') {
        el.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 26px, 0) scale(0.99)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          { duration: 480, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
        );
      } else if (transicion === 'blur-in') {
        el.animate(
          [
            { opacity: 0, filter: 'blur(10px)', transform: 'scale(1.015)' },
            { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
          ],
          { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } else if (transicion === 'zoom') {
        el.animate(
          [
            { opacity: 0, transform: 'scale(0.975)' },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } else {
        el.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 340,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });
      }
    } catch { /* ignore */ }
  }, [textoLimpio, textoSecundarioLimpio, titulo, transicion]);

  // Sincronización dual:
  // 1) Offline / Escritorio: Electron IPC nativo
  // 2) Online / Navegador: BroadcastChannel entre pestañas
  useEffect(() => {
    const applyPayload = (data) => {
      if (!data || typeof data !== 'object') return;
      const patch = {};
      for (const k of PROJECTOR_SYNC_KEYS) {
        if (k in data) patch[k] = data[k];
      }
      if (Object.keys(patch).length > 0) {
        useStore.setState(patch);
      }
    };

    let offIpc = null;
    const api = window.electronAPI;
    if (api && typeof api.onProjectorUpdate === 'function') {
      offIpc = api.onProjectorUpdate(applyPayload);
    }

    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(PROJECTOR_BROADCAST_CHANNEL);
        bc.onmessage = (ev) => {
          const msg = ev.data;
          if (msg && msg.type === 'SYNC_STATE' && msg.payload) {
            applyPayload(msg.payload);
          }
        };
        bc.postMessage({ type: 'REQUEST_STATE' });
      } catch { /* ignore */ }
    }

    return () => {
      if (offIpc) offIpc();
      if (bc) {
        try { bc.close(); } catch { /* ignore */ }
      }
    };
  }, []);

  // Auto-fit blindado: lee refs en vivo, descuenta barra inferior y márgenes de seguridad,
  // evita palabras partidas y restaura el tamaño ganador exacto en el DOM.
  useLayoutEffect(() => {
    if (!autoSize || isTeleprompterActive) return;
    let cancelled = false;

    const fit = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const block = blockRef.current;
      const el = textRef.current;
      if (!canvas || !block || !el) return;

      const maxW = canvas.clientWidth;
      const maxH = canvas.clientHeight;
      if (maxW < 40 || maxH < 40) return;

      const bottomReserve = mostrarBarraInferior ? Math.max(30, Math.round(maxH * 0.055)) : 0;
      const safeH = Math.max(60, maxH - bottomReserve - 6);

      const allWords = `${textoLimpio} ${hasBilingual ? textoSecundarioLimpio : ''}`
        .split(/\s+/)
        .filter(Boolean);
      let palabraMasLarga = '';
      for (const p of allWords) {
        if (p.length > palabraMasLarga.length) palabraMasLarga = p;
      }

      const padX = ((paddingLateral ?? 4) / 100) * maxW;
      const contentW = Math.max(120, maxW - 2 * padX - 4);

      // Techo adaptativo mejorado para aprovechar mejor la pantalla sin desbordar
      const prefMax = Number(tamanoMaximoAuto) || 132;
      const isRefHeader =
        /^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N)/i.test(String(etiquetaSeccion || '').trim()) ||
        /\b\d+:\d+\b/.test(String(titulo || ''));
      const viewportCap = Math.max(
        40,
        Math.round(maxH * (hasBilingual ? 0.16 : isRefHeader ? 0.22 : 0.26))
      );
      const hiLimit = Math.min(prefMax, viewportCap);

      const applySize = (size) => {
        el.style.fontSize = `${size}px`;
        if (subTextRef.current) {
          subTextRef.current.style.fontSize = `${Math.max(14, Math.round(size * 0.65))}px`;
        }
      };

      const mide = (size) => {
        applySize(size);
        if (wordMeasureRef.current && palabraMasLarga) {
          wordMeasureRef.current.style.fontSize = `${size}px`;
          wordMeasureRef.current.style.textTransform = mayusculas ? 'uppercase' : 'none';
          wordMeasureRef.current.textContent = palabraMasLarga;
          if (wordMeasureRef.current.offsetWidth > contentW) return false;
        }
        return block.scrollHeight <= safeH && block.scrollWidth <= maxW + 1;
      };

      let lo = 14;
      let hi = Math.max(lo, hiLimit);
      let best = lo;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (mide(mid)) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      // Aplica explícitamente el tamaño óptimo en el DOM (incluso si state no cambia)
      applySize(best);
      setFontSize(best);
    };

    fit();
    const rafId = requestAnimationFrame(fit);

    const canvas = canvasRef.current;
    const ro = canvas ? new ResizeObserver(fit) : null;
    if (ro && canvas) ro.observe(canvas);
    window.addEventListener('resize', fit);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(fit).catch(() => {});
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [
    textoLimpio,
    titulo,
    textoSecundarioLimpio,
    tituloSecundario,
    hasBilingual,
    showText,
    autoSize,
    tamanoMaximoAuto,
    interlineado,
    paddingSuperior,
    paddingLateral,
    fuente,
    negrita,
    mayusculas,
    strokeWidth,
    mostrarBarraInferior,
    aspectRatio,
    isTeleprompterActive,
    etiquetaSeccion,
    bilingualModeType,
  ]);

  const fontSizePx = autoSize ? fontSize : (tamanoLetra || 64);
  const secondaryFontPx = Math.max(14, Math.round(fontSizePx * 0.65));
  const lineH = Number(interlineado) || 1.18;

  const alignItems =
    alineacionVertical === 'top'
      ? 'flex-start'
      : alineacionVertical === 'bottom'
      ? 'flex-end'
      : 'center';

  const textAlign =
    alineacionHorizontal === 'left'
      ? 'left'
      : alineacionHorizontal === 'right'
      ? 'right'
      : 'center';

  const combinedTitle =
    titulo && tituloSecundario && tituloSecundario !== titulo
      ? `${titulo}  ·  ${tituloSecundario}`
      : titulo;

  const blurPx = Number(sombraBlur ?? 22);
  const shadowAlpha = Math.max(0, Math.min(1, Number(sombraOpacidad ?? 85) / 100));
  const shadowPrimary = hexToRgba(colorSombra, shadowAlpha);
  const shadowHalo = `rgba(0,0,0,${(shadowAlpha * 0.65).toFixed(2)})`;
  const computedTextShadow =
    blurPx > 0 || shadowAlpha > 0
      ? `0 ${Math.round(blurPx * 0.25)}px ${blurPx}px ${shadowPrimary}, 0 0 ${Math.round(blurPx * 1.9)}px ${shadowHalo}`
      : 'none';

  // Contenedor con relación de aspecto forzada (16:9 / 4:3) o pantalla completa automática
  const canvasStyle =
    aspectRatio === '16:9'
      ? { aspectRatio: '16 / 9', maxWidth: '100vw', maxHeight: '100vh', width: 'min(100vw, calc(100vh * 16 / 9))', height: 'min(100vh, calc(100vw * 9 / 16))' }
      : aspectRatio === '4:3'
      ? { aspectRatio: '4 / 3', maxWidth: '100vw', maxHeight: '100vh', width: 'min(100vw, calc(100vh * 4 / 3))', height: 'min(100vh, calc(100vw * 3 / 4))' }
      : { width: '100%', height: '100%' };

  return (
    <div
      onDoubleClick={() => window.electronAPI?.toggleProjectorFullscreen?.()}
      className="relative h-screen w-screen overflow-hidden bg-black select-none flex items-center justify-center"
    >
      <div
        ref={canvasRef}
        className="relative overflow-hidden flex justify-center bg-black"
        style={{
          ...canvasStyle,
          color: colorTexto,
          alignItems,
        }}
      >
        {/* Capa de fondo inteligente: Ambiente Aurora, Color Sólido, Imagen (Cover/Smart Blur) o Video en Bucle */}
        <BackgroundMediaLayer
          fondo={fondo}
          ambientePreset={ambientePreset}
          modoImagen={modoImagen}
        />

        {/* Atenuador / Dimmer suave */}
        <div
          className="absolute inset-0 bg-black pointer-events-none transition-opacity duration-500"
          style={{ opacity: (100 - (iluminacion ?? 100)) / 100 }}
        />

        {/* Guías visuales de Área Segura (calibración de proyectores físicos) */}
        {mostrarGuiasSeguras && (
          <div className="absolute inset-0 z-40 pointer-events-none">
            <div
              className="absolute border border-dashed border-amber-400/55"
              style={{ inset: '5%' }}
            >
              <span className="absolute top-1 left-2 text-[10px] font-mono text-amber-300/80 uppercase tracking-widest">
                Safe Action 5%
              </span>
            </div>
            <div
              className="absolute border border-dashed border-emerald-400/60"
              style={{ inset: '10%' }}
            >
              <span className="absolute top-1 left-2 text-[10px] font-mono text-emerald-300/80 uppercase tracking-widest">
                Safe Title 10%
              </span>
            </div>
          </div>
        )}

        {/* Etiqueta flotante minimalista en el margen superior (no resta espacio ni reduce la letra) */}
        {!isTeleprompterActive &&
          !isBlackout &&
          showText &&
          etiquetaSeccion &&
          !/^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N|LECTURA CONTINUA)/i.test(String(etiquetaSeccion).trim()) && (
            <div className="pointer-events-none absolute top-[2.6%] left-0 right-0 z-20 flex justify-center px-6">
              <span
                className="text-[clamp(10px,1.45vh,14px)] font-semibold uppercase tracking-[0.28em] text-white/55"
                style={{ textShadow: `0 1px 10px ${shadowPrimary}` }}
              >
                {etiquetaSeccion}
              </span>
            </div>
          )}

        {/* Modo alternativo: Lectura Continua (desplazamiento vertical suave para folletos/mensajes) */}
        {isTeleprompterActive ? (
          <TeleprompterLayer
            teleprompter={teleprompter}
            visible={showText && !isBlackout}
            fuente={fuente}
            negrita={negrita}
            mayusculas={mayusculas}
            colorTexto={colorTexto}
            computedTextShadow={computedTextShadow}
            strokeWidth={strokeWidth}
            strokeColor={strokeColor}
            interlineado={interlineado}
            paddingLateral={paddingLateral}
            mostrarBarraInferior={mostrarBarraInferior}
            textAlign={textAlign}
          />
        ) : (
        /* Contenido principal proyectado (modo diapositiva normal) */
        <div
          ref={blockRef}
          className="relative z-10 w-full box-border break-normal transition-opacity duration-500 ease-out"
          style={{
            opacity: showText && !isBlackout ? 1 : 0,
            paddingTop: `${paddingSuperior ?? 7}%`,
            paddingLeft: `${paddingLateral ?? 8}%`,
            paddingRight: `${paddingLateral ?? 8}%`,
            paddingBottom: mostrarBarraInferior
              ? `calc(${paddingSuperior ?? 7}% + 2.8rem)`
              : `${paddingSuperior ?? 7}%`,
            fontFamily: fuente,
            color: colorTexto,
            textAlign,
          }}
        >
          {/* Medidor oculto para auto-fit exacto */}
          <span
            ref={wordMeasureRef}
            aria-hidden="true"
            style={{
              position: 'absolute',
              visibility: 'hidden',
              whiteSpace: 'nowrap',
              fontFamily: fuente,
              fontWeight: negrita ? 800 : 700,
              letterSpacing: '-0.02em',
              textTransform: mayusculas ? 'uppercase' : 'none',
            }}
          />

          <div ref={animRef}>
            {(/^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N)/i.test(String(etiquetaSeccion || '').trim()) ||
              /\b\d+:\d+\b/.test(String(combinedTitle || ''))) &&
              combinedTitle && (
                <h2
                  className={`font-semibold opacity-70 mb-[2%] tracking-[0.22em] break-words ${
                    mayusculas ? 'uppercase' : ''
                  }`}
                  style={{
                    fontSize: `${Math.max(13, Math.round(fontSizePx * 0.34))}px`,
                    textShadow: `0 2px 14px ${shadowPrimary}`,
                  }}
                >
                  {combinedTitle}
                </h2>
              )}

            {hasBilingual && bilingualModeType === 'palabra' ? (
              <div
                ref={textRef}
                style={{
                  fontSize: `${fontSizePx}px`,
                  textShadow: computedTextShadow,
                }}
                className={`flex flex-wrap gap-x-[0.5em] gap-y-[0.38em] ${
                  textAlign === 'left'
                    ? 'justify-start'
                    : textAlign === 'right'
                    ? 'justify-end'
                    : 'justify-center'
                }`}
              >
                {buildWordByWordPairs(textoLimpio, textoSecundarioLimpio).map((pair, idx) => (
                  <span key={idx} className="inline-flex flex-col items-center leading-tight">
                    <span
                      style={{
                        fontFamily: fuente,
                        fontWeight: negrita ? 800 : 700,
                        WebkitTextStroke: strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : undefined,
                      }}
                      className="uppercase tracking-tight"
                    >
                      {pair.es}
                    </span>
                    {pair.en && (
                      <span
                        style={{
                          fontFamily: "'Georgia', 'Cambria', 'Times New Roman', serif",
                          fontSize: `${Math.max(12, Math.round(fontSizePx * 0.48))}px`,
                          fontWeight: 600,
                        }}
                        className="uppercase tracking-[0.08em] text-emerald-200/85 mt-[0.12em]"
                      >
                        {pair.en}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            ) : (
              <>
                {/* Texto Principal (Español, acordes limpiados) */}
                <h1
                  ref={textRef}
                  style={{
                    fontSize: `${fontSizePx}px`,
                    lineHeight: hasBilingual ? Math.max(1.12, lineH) : lineH,
                    fontWeight: negrita ? 800 : 700,
                    textShadow: computedTextShadow,
                    WebkitTextStroke: strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : undefined,
                  }}
                  className={`tracking-tight whitespace-pre-line break-words ${
                    mayusculas ? 'uppercase' : ''
                  }`}
                >
                  {textoLimpio}
                </h1>

                {/* Texto Secundario Bilingüe (Inglés debajo) */}
                {hasBilingual && (
                  <div className="mt-[2.4%]">
                    <div
                      className={`w-20 h-px bg-gradient-to-r from-transparent via-emerald-300/45 to-transparent mb-[2%] ${
                        textAlign === 'left' ? 'mr-auto' : textAlign === 'right' ? 'ml-auto' : 'mx-auto'
                      }`}
                    />
                    <p
                      ref={subTextRef}
                      style={{
                        fontSize: `${secondaryFontPx}px`,
                        lineHeight: Math.max(1.18, lineH + 0.06),
                        fontWeight: 500,
                        textShadow: computedTextShadow,
                        WebkitTextStroke:
                          strokeWidth > 0
                            ? `${Math.max(0.5, strokeWidth * 0.6)}px ${strokeColor}`
                            : undefined,
                      }}
                      className="text-white/80 italic tracking-normal whitespace-pre-line break-words"
                    >
                      {textoSecundarioLimpio}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        )}

        {/* Pie de foto opcional */}
        {!isBlackout && mostrarPieFoto && pieFoto && (
          <div className="absolute bottom-14 left-0 right-0 z-20 text-center px-6">
            <span className="inline-block bg-black/55 backdrop-blur-md border border-white/10 text-white/85 text-sm px-4 py-1.5 rounded-full">
              {pieFoto}
            </span>
          </div>
        )}

        {/* Barra inferior minimalista */}
        {!isBlackout && mostrarBarraInferior && (
          <div className="absolute bottom-0 left-0 right-0 z-20 px-8 py-3 flex items-center justify-between text-[clamp(10px,1.45vh,15px)] tracking-[0.2em] uppercase text-white/45 pointer-events-none">
            <span className="truncate max-w-[32%]">
              {etiquetaSeccion || (hasBilingual ? 'ES · EN' : '')}
            </span>
            <span className="text-[clamp(9px,1.2vh,13px)] tracking-[0.28em] text-white/25 font-medium hidden sm:inline">
              VISION ICLVD
            </span>
            <span className="flex items-center gap-4 truncate max-w-[36%] justify-end">
              {titulo && <span className="truncate text-white/55">{titulo}</span>}
              <ProjectorClock />
            </span>
          </div>
        )}

        {/* Capa de Blackout con fundido suave */}
        <div
          className="absolute inset-0 z-30 bg-black pointer-events-none transition-opacity duration-500 ease-in-out"
          style={{ opacity: isBlackout ? 1 : 0 }}
        />

        {/* Cuenta regresiva de Pre-Culto / Bienvenida */}
        {!isBlackout && preCulto?.active && (
          <PreCultoOverlay preCulto={preCulto} />
        )}

        {/* Aviso / Cintillo en vivo — Estilo Broadcast Glass (discreto, elegante y vistoso) */}
        {alertaEmergencia?.visible && alertaEmergencia?.texto && (
          <div className="absolute bottom-5 left-8 right-8 z-50 flex items-center overflow-hidden bg-[#071019]/88 backdrop-blur-xl border border-emerald-400/35 text-zinc-50 rounded-2xl shadow-[0_16px_42px_rgba(0,0,0,0.68)]">
            <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-gradient-to-r from-emerald-500/25 to-amber-500/20 border-r border-white/10">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shadow-[0_0_10px_rgba(251,191,36,0.8)]" />
              <span className="text-xs font-extrabold uppercase tracking-[0.22em] text-amber-200">
                Aviso
              </span>
            </div>
            <div className="flex-1 overflow-hidden py-3">
              <div className="ticker-marquee" style={{ animationDuration: `${velocidadCintillo ?? 25}s` }}>
                <span className="text-2xl font-semibold tracking-wide text-white px-8 drop-shadow">
                  {alertaEmergencia.texto}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
