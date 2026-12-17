import React, { useEffect, useState } from 'react';
import {
  Search,
  Download,
  Loader2,
  X,
  Globe,
  Sparkles,
  Check,
  Image as ImageIcon,
  Video,
  KeyRound,
  BookOpen,
  Play,
} from 'lucide-react';

const PRESET_SEARCHES = {
  image: [
    { label: 'Biblia Abierta', query: 'biblia, luz' },
    { label: 'Cruz / Monte', query: 'cruz, atardecer' },
    { label: 'Cielo / Gloria', query: 'cielo, nubes' },
    { label: 'Paloma / Espíritu', query: 'paloma, luz' },
    { label: 'Montañas / Creación', query: 'montañas, amanecer' },
    { label: 'Luz / Adoración', query: 'luz, iglesia' },
    { label: 'Río / Aguas', query: 'rio, naturaleza' },
    { label: 'Estrellas / Noche', query: 'estrellas, cielo' },
  ],
  video: [
    { label: 'Nubes en Movimiento', query: 'nubes, cielo' },
    { label: 'Luz / Partículas', query: 'luz, adoracion' },
    { label: 'Estrellas / Cosmos', query: 'estrellas, universo' },
    { label: 'Mar / Creación', query: 'mar, atardecer' },
    { label: 'Bosque / Paz', query: 'bosque, niebla' },
    { label: 'Amanecer Dorado', query: 'amanecer, sol' },
  ],
  maps: [
    { label: 'Mapa Tierra Santa', query: 'mapa tierra santa israel' },
    { label: 'Jerusalén Antigua', query: 'jerusalen templo antiguo' },
    { label: 'Tabernáculo', query: 'tabernaculo moises' },
    { label: 'Viajes de Pablo', query: 'mapa viajes pablo' },
    { label: 'Monte Sinaí', query: 'monte sinai desierto' },
    { label: 'Mar de Galilea', query: 'mar de galilea israel' },
  ],
};

const PEXELS_KEY_STORAGE = 'vision_pexels_api_key';
const UNSPLASH_KEY_STORAGE = 'vision_unsplash_access_key';

export default function OnlineMediaModal({
  open = true,
  onClose,
  onImported,
  onUseImmediately,
  targetCategory = 'General',
  availableFolders = [],
  onNotify,
}) {
  const [mediaType, setMediaType] = useState('image'); // 'image' | 'video' | 'maps'
  const [provider, setProvider] = useState('all'); // 'all' | 'pexels' | 'unsplash' | 'free'
  const [query, setQuery] = useState('biblia, luz');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [downloadingIds, setDownloadingIds] = useState({});
  const [downloadedIds, setDownloadedIds] = useState({});
  const [selectedCategory, setSelectedCategory] = useState(targetCategory || 'General');
  const [showKeySetup, setShowKeySetup] = useState(false);
  const [pexelsKey, setPexelsKey] = useState(() => {
    try { return localStorage.getItem(PEXELS_KEY_STORAGE) || ''; } catch { return ''; }
  });
  const [unsplashKey, setUnsplashKey] = useState(() => {
    try { return localStorage.getItem(UNSPLASH_KEY_STORAGE) || ''; } catch { return ''; }
  });

  useEffect(() => {
    if (open) {
      setSelectedCategory(targetCategory || 'General');
    }
  }, [open, targetCategory]);

  const runSearch = async (qOverride, typeOverride, providerOverride) => {
    const q = (qOverride ?? query).trim();
    const activeType = typeOverride ?? mediaType;
    const activeProvider = providerOverride ?? provider;
    const searchFn = window.electronAPI?.searchOnlineMedia || window.electronAPI?.searchOnlineImages;
    if (!q || !searchFn) {
      setErrorMsg('Sin buscador online disponible. Usa tus fondos locales, videos MP4 o Ambientes Dinámicos 100% offline.');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setItems([]);
      setErrorMsg('Estás sin conexión a Internet. Usa tus fondos locales, MP4 en bucle o Ambientes Dinámicos sin depender de APIs externas.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await searchFn({
        query: q,
        type: activeType === 'video' ? 'video' : 'image',
        provider: activeProvider,
        pexelsKey: pexelsKey.trim(),
        unsplashKey: unsplashKey.trim(),
      });
      const list = Array.isArray(res?.items) ? res.items : [];
      setItems(list);
      if (list.length === 0) {
        setErrorMsg(
          res?.error ||
            'No hubo respuesta de las APIs externas. Puedes seguir trabajando con tus fondos locales, videos MP4 o Ambientes Dinámicos.'
        );
      }
    } catch {
      setErrorMsg('No se pudo conectar al buscador externo. Usa tus fondos locales o Ambientes Dinámicos offline.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && items.length === 0) {
      runSearch('biblia, luz', 'image', 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleSaveKeys = () => {
    try {
      localStorage.setItem(PEXELS_KEY_STORAGE, pexelsKey.trim());
      localStorage.setItem(UNSPLASH_KEY_STORAGE, unsplashKey.trim());
    } catch { /* ignore */ }
    setShowKeySetup(false);
    if (onNotify) {
      onNotify(
        pexelsKey.trim() || unsplashKey.trim()
          ? 'Claves de Pexels / Unsplash guardadas.'
          : 'Claves borradas. Se usará el catálogo libre curado.'
      );
    }
    runSearch(query, mediaType, provider);
  };

  const handleDownload = async (item, useImmediately = false) => {
    if (!item?.url || downloadingIds[item.id]) return;
    setDownloadingIds((p) => ({ ...p, [item.id]: true }));
    try {
      const isVideo = item.kind === 'video' || mediaType === 'video';
      const categoryToUse = selectedCategory || (isVideo ? 'Videos en Bucle' : 'General');
      const res = await window.electronAPI?.downloadOnlineImage?.({
        url: item.url,
        title: item.title,
        category: categoryToUse,
        kind: isVideo ? 'video' : 'image',
        width: item.width,
        height: item.height,
        source: item.source,
      });
      if (res?.ok && (res?.metadata || res?.entry)) {
        setDownloadedIds((p) => ({ ...p, [item.id]: true }));
        if (onImported && Array.isArray(res.metadata)) {
          await onImported(res.metadata);
        }
        if (useImmediately && res.entry && onUseImmediately) {
          onUseImmediately(res.entry);
          onClose?.();
          return;
        }
        if (onNotify) {
          onNotify(
            isVideo
              ? `Video guardado en "${categoryToUse}".`
              : `Imagen guardada en "${categoryToUse}".`
          );
        }
      } else {
        if (onNotify) onNotify(res?.error || 'No se pudo descargar el recurso.');
      }
    } catch {
      if (onNotify) onNotify('Error de descarga al guardar el fondo.');
    } finally {
      setDownloadingIds((p) => ({ ...p, [item.id]: false }));
    }
  };

  const switchMediaType = (nextType) => {
    setMediaType(nextType);
    const defaultQ =
      nextType === 'video'
        ? 'nubes, cielo'
        : nextType === 'maps'
        ? 'mapa tierra santa israel'
        : 'biblia, luz';
    setQuery(defaultQ);
    runSearch(defaultQ, nextType, provider);
  };

  const presets = PRESET_SEARCHES[mediaType] || PRESET_SEARCHES.image;
  const folderOptions = Array.from(new Set(['General', 'Videos en Bucle', ...availableFolders])).filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0e131d] border border-white/[0.1] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
              <Globe size={16} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                Pexels · Unsplash · Fondos Cristianos HD
              </h3>
              <p className="text-[11px] text-zinc-400">
                Fotos panorámicas, videos en bucle y mapas bíblicos (separa palabras con coma: ej. <span className="text-sky-300">biblia, luz</span>)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowKeySetup((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                pexelsKey || unsplashKey
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:bg-white/[0.08]'
              }`}
              title="Conecta tus claves gratuitas de Pexels y/o Unsplash para resultados ilimitados"
            >
              <KeyRound size={12} />
              {pexelsKey || unsplashKey ? 'Pexels / Unsplash Activos' : 'Conectar Pexels / Unsplash'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Configuración opcional de claves Pexels + Unsplash */}
        {showKeySetup && (
          <div className="px-5 py-3 bg-sky-950/35 border-b border-sky-500/20 flex flex-col gap-2.5 text-xs">
            <div className="text-zinc-300 leading-relaxed">
              Conecta tus API Keys gratuitas de <strong className="text-sky-300">pexels.com/api</strong> y/o{' '}
              <strong className="text-emerald-300">unsplash.com/developers</strong>. Sin claves también funciona con nuestro catálogo curado libre (StockSnap, Rawpixel, NASA y Wikimedia).
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                value={pexelsKey}
                onChange={(e) => setPexelsKey(e.target.value)}
                placeholder="Pexels API Key (fotos y videos HD)"
                className="bg-zinc-950 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500/60"
              />
              <input
                type="password"
                value={unsplashKey}
                onChange={(e) => setUnsplashKey(e.target.value)}
                placeholder="Unsplash Access Key (fotos artísticas HD)"
                className="bg-zinc-950 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500/60"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveKeys}
                className="px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold transition"
              >
                Guardar y buscar
              </button>
            </div>
          </div>
        )}

        {/* Pestañas: Fotos HD | Videos en Bucle | Mapas Bíblicos + Selector de Proveedor */}
        <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex p-1 rounded-xl bg-white/[0.04] border border-white/[0.08] gap-1">
            <button
              type="button"
              onClick={() => switchMediaType('image')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                mediaType === 'image' ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ImageIcon size={13} /> Fotos HD
            </button>
            <button
              type="button"
              onClick={() => switchMediaType('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                mediaType === 'video' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Video size={13} /> Videos en Bucle
            </button>
            <button
              type="button"
              onClick={() => switchMediaType('maps')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                mediaType === 'maps' ? 'bg-amber-600 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <BookOpen size={13} /> Mapas y Enseñanza
            </button>
          </div>

          {mediaType !== 'video' && (
            <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.03] border border-white/[0.07] p-1 text-[11px]">
              {[
                ['all', 'Todos'],
                ['pexels', 'Pexels'],
                ['unsplash', 'Unsplash'],
                ['free', 'Catálogo Libre'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setProvider(id);
                    runSearch(query, mediaType, id);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                    provider === id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Barra de búsqueda + carpeta destino */}
        <div className="p-4 border-b border-white/[0.08] space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[220px]">
              <Search size={14} className="absolute left-3 top-2.5 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  mediaType === 'video'
                    ? 'Ej: nubes, cielo, luz, amanecer...'
                    : mediaType === 'maps'
                    ? 'Ej: mapa israel, jerusalen, tabernaculo...'
                    : 'Ej: biblia, luz, cruz, cielo, montañas...'
                }
                className="w-full bg-zinc-950 border border-white/[0.1] rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-sky-500/60"
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-zinc-950 border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-zinc-200"
              title="Carpeta donde se guardará"
            >
              {folderOptions.map((folder) => (
                <option key={folder} value={folder}>
                  Guardar en: {folder}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              Buscar
            </button>
          </form>

          {/* Sugerencias temáticas */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mr-1 inline-flex items-center gap-1">
              <Sparkles size={10} className="text-sky-400" /> Sugeridos:
            </span>
            {presets.map((p) => (
              <button
                key={p.query}
                type="button"
                onClick={() => {
                  setQuery(p.query);
                  runSearch(p.query, mediaType, provider);
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] hover:border-sky-500/40 text-[11px] text-zinc-300 hover:text-sky-200 transition"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Resultados */}
        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {loading ? (
            <div className="h-56 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
              <Loader2 size={24} className="animate-spin text-sky-400" />
              Buscando en Pexels, Unsplash y catálogo cristiano curado...
            </div>
          ) : errorMsg ? (
            <div className="h-56 flex flex-col items-center justify-center text-center gap-2 text-zinc-400 text-xs px-6">
              <p>{errorMsg}</p>
              <button
                type="button"
                onClick={() => runSearch()}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 font-semibold"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {items.map((it) => {
                const isBusy = Boolean(downloadingIds[it.id]);
                const isDone = Boolean(downloadedIds[it.id]);
                const isVideo = it.kind === 'video' || mediaType === 'video';
                return (
                  <div
                    key={it.id}
                    className="group relative rounded-xl overflow-hidden bg-zinc-950 border border-white/[0.08] hover:border-sky-500/50 transition flex flex-col"
                  >
                    <div className="relative aspect-video bg-black overflow-hidden">
                      {it.thumbnail ? (
                        <img
                          src={it.thumbnail}
                          alt={it.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-emerald-400">
                          <Video size={24} />
                        </div>
                      )}
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] text-zinc-200 font-mono uppercase">
                        {isVideo
                          ? `${it.duration ? `${it.duration}s ` : ''}MP4`
                          : it.width
                          ? `${it.width}×${it.height}`
                          : 'HD'}
                      </span>
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] text-sky-300 font-semibold uppercase">
                        {it.source}
                      </span>
                    </div>
                    <div className="p-2 flex flex-col gap-2 bg-white/[0.02]">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-zinc-200 truncate">{it.title}</div>
                        <div className="text-[9px] text-zinc-500 truncate">{it.creator || 'Libre de uso'}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDownload(it, false)}
                          disabled={isBusy}
                          className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold transition ${
                            isDone
                              ? 'bg-emerald-600/25 border border-emerald-500/40 text-emerald-300'
                              : 'bg-sky-600 hover:bg-sky-500 text-white'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : isDone ? (
                            <Check size={11} />
                          ) : (
                            <Download size={11} />
                          )}
                          {isDone ? 'Guardado' : 'Guardar'}
                        </button>
                        {onUseImmediately && (
                          <button
                            type="button"
                            onClick={() => handleDownload(it, true)}
                            disabled={isBusy}
                            title="Descargar y proyectar de fondo ahora"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold bg-emerald-600/80 hover:bg-emerald-500 text-white transition disabled:opacity-50"
                          >
                            <Play size={10} /> Usar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
