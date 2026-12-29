import React, { useMemo, useState, useRef } from 'react';
import {
  Type, Monitor, ListMusic, ChevronUp, ChevronDown, Trash2, Maximize2, Minimize2,
  Wifi, Clock, GripVertical, Download, Upload,
} from 'lucide-react';
import { useStore } from '../../store';
import BackgroundMediaLayer from '../BackgroundMediaLayer';
import { tipoLabelLista, tipoBadgeClassLista } from '../../utils/songUtils';
import { stripChords } from '../../utils/chords';
import { downloadSermonPackJson, parseSermonPack } from '../../utils/appMode';

function addMinutes(hhmm, deltaMin) {
  const [hStr, mStr] = String(hhmm || '19:00').split(':');
  const total = ((parseInt(hStr, 10) || 19) * 60 + (parseInt(mStr, 10) || 0) + deltaMin) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function PanelServicio({
  onActivarItem = null,
  proyectorAbierto = false,
  onToggleProyector = null,
  remoteActive = false,
  remoteClientsCount = 0,
  onOpenRemoteSettings = null,
  onOpenPlanTab = null,
  isGreyMode = false,
}) {
  const {
    texto, titulo, textoSecundario, tituloSecundario, etiquetaSeccion, fondo,
    ambientePreset, mostrarBarraInferior, isBlackout, showText, toggleText, mayusculas,
    alineacionHorizontal, mostrarGuiasSeguras,
    listaCulto, planServicio, quitarDeListaCulto, moverItemListaCulto,
    reordenarListaCulto, vaciarListaCulto, reemplazarListaCulto,
    modoImagen, iluminacion, alertaEmergencia, velocidadCintillo, aplicarAmbiente,
  } = useStore();

  const [expandList, setExpandList] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const sermonFileInputRef = useRef(null);

  const exportarSermon = () => {
    const ok = downloadSermonPackJson(listaCulto, planServicio);
    if (!ok) {
      window.alert('Agrega al menos un versículo o párrafo a la lista antes de exportar.');
    }
  };

  const importarSermon = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSermonPack(text);
      if (!parsed.ok) {
        window.alert(parsed.error || 'Archivo inválido.');
        return;
      }
      reemplazarListaCulto(parsed.items);
    } catch {
      window.alert('No se pudo leer el archivo seleccionado.');
    }
  };

  const guardarLista = async () => {
    if (!window.electronAPI?.saveSetlist) return;
    const res = await window.electronAPI.saveSetlist(listaCulto);
    if (res && res.error) window.alert('No se pudo guardar la lista: ' + res.error);
  };

  const cargarLista = async () => {
    if (!window.electronAPI?.loadSetlist) return;
    const res = await window.electronAPI.loadSetlist();
    if (!res) return;
    if (res.error) { window.alert('No se pudo cargar la lista: ' + res.error); return; }
    if (res.canceled) return;
    reemplazarListaCulto(res.data || []);
  };

  const textoLimpio = useMemo(() => stripChords(texto || ''), [texto]);
  const textoSecLimpio = useMemo(() => stripChords(textoSecundario || ''), [textoSecundario]);

  const combinedTitle =
    titulo && tituloSecundario && tituloSecundario !== titulo
      ? `${titulo} · ${tituloSecundario}`
      : titulo;

  // Horarios acumulados del cronograma
  const scheduleSlots = useMemo(() => {
    let acc = 0;
    const start = planServicio?.horaInicio || '19:00';
    return listaCulto.map((it) => {
      const slot = addMinutes(start, acc);
      acc += Number(it.duracionMin) || 5;
      return slot;
    });
  }, [listaCulto, planServicio?.horaInicio]);

  const textAlignClass =
    alineacionHorizontal === 'left'
      ? 'text-left'
      : alineacionHorizontal === 'right'
      ? 'text-right'
      : 'text-center';

  const handleDragStart = (e, idx) => {
    setDragIndex(idx);
    setDropIndex(idx);
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', String(idx)); } catch {}
  };

  const handleDragOver = (e, idx) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropIndex !== idx) setDropIndex(idx);
  };

  const handleDrop = (e, toIdx) => {
    e.preventDefault();
    const fromIdx = dragIndex !== null ? dragIndex : Number(e.dataTransfer.getData('text/plain'));
    if (Number.isInteger(fromIdx) && fromIdx >= 0 && fromIdx !== toIdx) {
      reordenarListaCulto(fromIdx, toIdx);
    }
    setDragIndex(null);
    setDropIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropIndex(null);
  };

  const handleItemKeyDown = (e, item) => {
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      moverItemListaCulto(item.id, -1);
    } else if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      moverItemListaCulto(item.id, 1);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 gap-3 overflow-hidden">
      {/* Vista previa en tiempo real (oculta en Visión Grey para dar más espacio al estudio del Pastor) */}
      {!isGreyMode && (
      <div className="space-y-2 shrink-0">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isBlackout ? 'bg-red-500' : 'bg-emerald-400 animate-pulse'}`} />
            Vista previa
          </h3>
          <div className="flex items-center gap-1">
            {proyectorAbierto && window.electronAPI?.toggleProjectorFullscreen && (
              <button
                onClick={() => window.electronAPI.toggleProjectorFullscreen()}
                title="Alternar pantalla completa del proyector (F11)"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                <Maximize2 size={14} />
              </button>
            )}
            <button
              onClick={toggleText}
              title={showText ? 'Ocultar texto' : 'Mostrar texto'}
              className={`p-1.5 rounded-lg transition-colors ${showText ? 'text-emerald-400 bg-emerald-400/10' : 'text-zinc-500 hover:text-zinc-300'}`}
            >
              <Type size={15} />
            </button>
          </div>
        </div>

        {!expandList && (
          <div className="aspect-video w-full bg-black border border-white/[0.09] rounded-xl shadow-2xl overflow-hidden relative flex flex-col justify-center items-center p-3 text-center">
            <div className="absolute inset-0 flex flex-col justify-center items-center p-3">
              <BackgroundMediaLayer
                fondo={fondo}
                ambientePreset={ambientePreset}
                modoImagen={modoImagen}
                preview
                onOpenExternal={(url) => {
                  if (window.electronAPI?.openExternal) window.electronAPI.openExternal(url);
                  else window.open(url, '_blank', 'noopener,noreferrer');
                }}
                onFallbackLocalAmbient={() => aplicarAmbiente(ambientePreset && ambientePreset !== 'ninguno' ? ambientePreset : 'aurora-esmeralda')}
              />
              {mostrarGuiasSeguras && (
                <div className="absolute inset-0 z-20 pointer-events-none">
                  <div className="absolute border border-dashed border-amber-400/50" style={{ inset: '5%' }} />
                  <div className="absolute border border-dashed border-emerald-400/55" style={{ inset: '10%' }} />
                </div>
              )}
              {!isBlackout &&
                showText &&
                etiquetaSeccion &&
                !/^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N)/i.test(String(etiquetaSeccion).trim()) && (
                  <div className="pointer-events-none absolute top-1.5 left-0 right-0 z-10 flex justify-center">
                    <span className="text-[7px] font-semibold uppercase tracking-[0.22em] text-white/55 drop-shadow">
                      {etiquetaSeccion}
                    </span>
                  </div>
                )}
              {!isBlackout && showText && (
                <div className={`relative z-10 w-full break-words px-2 ${textAlignClass}`}>
                  {(/^(BIBLIA|ES\s*·\s*EN|MENSAJE|SERM[OÓ]N|PUNTO|🙏|AVISO|PETICI[OÓ]N)/i.test(String(etiquetaSeccion || '').trim()) ||
                    /\b\d+:\d+\b/.test(String(combinedTitle || ''))) &&
                    combinedTitle && (
                      <div className="text-[9px] opacity-65 mb-1 uppercase tracking-[0.2em] text-white break-words">
                        {combinedTitle}
                      </div>
                    )}
                  <div className={`text-xs md:text-sm leading-snug font-extrabold text-white drop-shadow break-words line-clamp-4 ${mayusculas ? 'uppercase' : ''}`}>
                    {textoLimpio}
                  </div>
                  {textoSecLimpio && (
                    <>
                      <div className="w-8 h-px bg-emerald-300/40 mx-auto my-1.5" />
                      <div className="text-[10px] leading-snug text-white/75 italic break-words line-clamp-3">
                        {textoSecLimpio}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {!isBlackout && mostrarBarraInferior && (
              <div className="absolute bottom-1 left-2.5 right-2.5 z-10 flex items-center justify-between text-[7px] uppercase tracking-widest text-white/40 pointer-events-none">
                <span className="truncate max-w-[40%]">{etiquetaSeccion || (textoSecLimpio ? 'ES · EN' : '')}</span>
                <span className="truncate max-w-[45%]">{titulo}</span>
              </div>
            )}

            <div className="absolute inset-0 bg-black pointer-events-none" style={{ opacity: (100 - (iluminacion ?? 100)) / 100 }} />
            {alertaEmergencia?.visible && alertaEmergencia?.texto && (
              <div className="absolute bottom-1 left-1 right-1 z-20 overflow-hidden bg-zinc-950/90 border border-amber-400/35 text-white rounded-md py-1">
                <div className="ticker-marquee" style={{ animationDuration: `${velocidadCintillo ?? 25}s` }}>
                  <span className="text-[10px] font-bold tracking-wide px-3">AVISO: {alertaEmergencia.texto}</span>
                </div>
              </div>
            )}
            {isBlackout && (
              <div className="absolute inset-0 z-20 bg-black flex items-center justify-center text-[10px] font-bold text-red-500 uppercase tracking-widest">
                Pantalla a Negro
              </div>
            )}
          </div>
        )}

        {/* Botón principal Proyectar */}
        {onToggleProyector && (
          <button
            onClick={onToggleProyector}
            className={`w-full py-2 px-3 rounded-xl text-xs font-bold tracking-wide inline-flex items-center justify-center gap-2 transition border ${
              proyectorAbierto
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/30 shadow-[0_0_20px_rgba(16,185,129,0.18)]'
                : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 border-emerald-400/30 text-white shadow-lg shadow-emerald-600/20'
            }`}
          >
            <Monitor size={14} />
            {proyectorAbierto ? 'Proyector Activo (Clic para apagar)' : 'Proyectar en Pantalla'}
          </button>
        )}

        {/* Indicador rápido de Control Remoto WiFi */}
        {onOpenRemoteSettings && !expandList && (
          <button
            type="button"
            onClick={onOpenRemoteSettings}
            className={`w-full py-1.5 px-3 rounded-xl text-[11px] font-semibold inline-flex items-center justify-between transition border ${
              remoteActive
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-200 hover:bg-amber-500/20'
                : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Wifi size={13} className={remoteActive ? 'text-amber-400' : 'text-zinc-500'} />
              {remoteActive ? 'Control Móvil / Atril Activo' : 'Conectar Celular / Tablet (WiFi)'}
            </span>
            <span className="text-[10px] font-mono opacity-80">
              {remoteActive ? `${remoteClientsCount} disp.` : 'QR →'}
            </span>
          </button>
        )}
      </div>
      )}

      {/* Lista de Culto (ocupa todo el alto restante sin doble scroll + Arrastrar con el mouse) */}
      <div className="flex-1 min-h-0 flex flex-col bg-white/[0.025] rounded-2xl p-3 border border-white/[0.07] gap-2.5 overflow-hidden">
        <div className="flex items-center justify-between gap-1.5 shrink-0">
          <button
            type="button"
            onClick={isGreyMode ? undefined : onOpenPlanTab}
            className={`text-xs font-bold ${isGreyMode ? 'text-amber-300 cursor-default' : 'text-zinc-200 hover:text-emerald-300'} uppercase flex items-center gap-1.5 transition truncate`}
            title={isGreyMode ? 'Orden de tu predicación / estudio (Visión Grey)' : 'Abrir Plan de Servicio completo'}
          >
            <ListMusic size={14} className={`shrink-0 ${isGreyMode ? 'text-amber-400' : 'text-emerald-400'}`} />
            <span>{isGreyMode ? 'Orden del Sermón' : 'Lista de Culto'}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-white/[0.08] text-zinc-300">
              {listaCulto.length}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <input
              ref={sermonFileInputRef}
              type="file"
              accept=".json,.vision-culto.json"
              className="hidden"
              onChange={importarSermon}
            />
            <button
              type="button"
              onClick={exportarSermon}
              className="inline-flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-amber-300 hover:text-amber-200 font-bold px-1.5 py-0.5 rounded border border-amber-500/35 hover:bg-amber-500/15 transition"
              title="Exportar orden de sermón/culto (.vision-culto.json) para enviar a Cabina"
            >
              <Download size={10} /> {isGreyMode ? 'Enviar' : 'Exp.'}
            </button>
            <button
              type="button"
              onClick={() => sermonFileInputRef.current?.click()}
              className="inline-flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-emerald-300 hover:text-emerald-200 font-bold px-1.5 py-0.5 rounded border border-emerald-500/35 hover:bg-emerald-500/15 transition"
              title="Importar orden de sermón enviado desde Visión Grey (.vision-culto.json)"
            >
              <Upload size={10} /> Imp.
            </button>
            {!isGreyMode && (
              <button
                type="button"
                onClick={() => setExpandList((v) => !v)}
                className={`p-1 rounded-md border text-[10px] transition ${
                  expandList
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'border-zinc-700 text-zinc-400 hover:text-white hover:bg-zinc-800'
                }`}
                title={expandList ? 'Mostrar Vista Previa arriba' : 'Ampliar Lista de Culto para ver más pasos'}
              >
                {expandList ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            )}
            <button
              onClick={guardarLista}
              className="text-[10px] uppercase tracking-wider text-zinc-400 hover:text-white font-bold px-1.5 py-0.5 rounded border border-zinc-700 hover:bg-zinc-700/40 transition"
              title="Guardar Lista (respaldo)"
            >
              Guardar
            </button>
            <button
              onClick={cargarLista}
              className="text-[10px] uppercase tracking-wider text-zinc-400 hover:text-white font-bold px-1.5 py-0.5 rounded border border-zinc-700 hover:bg-zinc-700/40 transition"
              title="Cargar Lista (respaldo)"
            >
              Cargar
            </button>
            {listaCulto.length > 0 && (
              <button
                onClick={vaciarListaCulto}
                className="text-[10px] uppercase tracking-wider text-red-400 hover:text-red-300 font-bold px-1.5 py-0.5 rounded border border-red-500/30 hover:bg-red-500/10 transition"
                title="Vaciar toda la lista"
              >
                Vaciar
              </button>
            )}
          </div>
        </div>

        {listaCulto.length > 1 && (
          <div className="text-[10px] text-zinc-500 flex items-center justify-between px-0.5 shrink-0">
            <span>Arrastra <strong className="text-zinc-400">⋮⋮</strong> con el mouse para reordenar</span>
            <span className="font-mono">Alt + ↑/↓</span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto pr-1 custom-scrollbar space-y-1.5">
          {listaCulto.length === 0 ? (
            <div className="text-[11px] text-zinc-500 italic text-center py-8 px-2">
              Sin elementos en lista. Agrega alabanzas, citas bíblicas o mensajes para armar el culto.
            </div>
          ) : (
            listaCulto.map((item, i) => {
              const isOnAir =
                Boolean(titulo) &&
                String(item.titulo || '').trim().toLowerCase() === String(titulo).trim().toLowerCase();
              const isSelected = selectedItemId === item.id;
              const isDragging = dragIndex === i;
              const isDropTarget = dropIndex === i && dragIndex !== null && dragIndex !== i;

              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, i)}
                  onDragOver={(e) => handleDragOver(e, i)}
                  onDrop={(e) => handleDrop(e, i)}
                  onDragEnd={handleDragEnd}
                  onKeyDown={(e) => handleItemKeyDown(e, item)}
                  tabIndex={0}
                  onClick={() => setSelectedItemId(item.id)}
                  className={`group rounded-xl p-2 border transition select-none outline-none ${
                    isDragging
                      ? 'opacity-45 border-dashed border-emerald-400 bg-emerald-950/20'
                      : isDropTarget
                      ? 'border-t-2 border-t-emerald-400 border-emerald-500/50 bg-emerald-950/30'
                      : isOnAir
                      ? 'bg-emerald-950/35 border-emerald-500/55 ring-1 ring-emerald-500/30'
                      : isSelected
                      ? 'bg-zinc-800/85 border-amber-500/45'
                      : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="cursor-grab active:cursor-grabbing text-zinc-600 group-hover:text-zinc-300 shrink-0 py-1"
                      title="Arrastrar para cambiar el orden"
                    >
                      <GripVertical size={14} />
                    </span>

                    <div className="flex flex-col items-center shrink-0 w-9">
                      <span className="text-[10px] font-mono font-bold text-zinc-500">#{i + 1}</span>
                      <span className="text-[9px] font-mono text-amber-300/80 flex items-center gap-0.5">
                        <Clock size={8} className="opacity-60" />{scheduleSlots[i]}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedItemId(item.id);
                        onActivarItem && onActivarItem(item);
                      }}
                      className="flex-1 min-w-0 text-left"
                      title="Clic para abrir en el visor central"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="block text-xs font-semibold text-zinc-100 truncate">{item.titulo}</span>
                        {isOnAir && (
                          <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" title="En pantalla" />
                        )}
                      </div>
                      <span className="mt-0.5 flex items-center gap-1.5 min-w-0">
                        <span className={`shrink-0 text-[9px] font-bold uppercase tracking-wide rounded px-1.5 py-0.2 ${tipoBadgeClassLista(item.tipo)}`}>
                          {tipoLabelLista(item.tipo)}
                        </span>
                        {item.responsable && <span className="text-[10px] text-emerald-300/80 truncate">{item.responsable}</span>}
                        {!item.responsable && item.subtitulo && <span className="text-[10px] text-zinc-500 truncate">{item.subtitulo}</span>}
                      </span>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); moverItemListaCulto(item.id, -1); }}
                        disabled={i === 0}
                        className="p-1 rounded text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:cursor-not-allowed"
                        title="Subir"
                      >
                        <ChevronUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); moverItemListaCulto(item.id, 1); }}
                        disabled={i === listaCulto.length - 1}
                        className="p-1 rounded text-zinc-500 hover:text-zinc-100 disabled:opacity-25 disabled:cursor-not-allowed"
                        title="Bajar"
                      >
                        <ChevronDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); quitarDeListaCulto(item.id); }}
                        className="p-1 rounded text-zinc-500 hover:text-red-400"
                        title="Quitar"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
