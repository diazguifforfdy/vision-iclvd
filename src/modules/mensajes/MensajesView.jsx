import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { useStore } from '../../store';
import { oscarGaldonaApi } from '../../utils/oscarGaldonaStore';
import {
  Search, X, FileText, BookMarked, ListPlus, Upload, RotateCcw, Database,
  Play, Pause, ChevronUp, ChevronDown, Square, ScrollText, Gauge, Radio,
} from 'lucide-react';

const ANIOS = Array.from({ length: 1965 - 1947 + 1 }, (_, i) => 1947 + i);
const PAGE_STEP = 50;

// Conserva el estado de navegación en sesión al cambiar de pestaña y volver a Mensajes
const mensajesSessionCache = {
  coleccion: 'branham',
  termino: '',
  resultados: [],
  anio: '',
  fuenteFiltro: '',
  abierto: null,
  parrafoActivoNumero: null,
  busquedaMatch: null,
  visibleCount: PAGE_STEP,
  listScrollTop: 0,
  readerScrollTop: 0,
  lastExternalTargetKey: null,
};

function normalizeFold(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extractSearchHighlightTerms(rawQuery = '', snippetText = '') {
  const seen = new Set();
  const terms = [];
  const pushTerm = (word) => {
    const clean = String(word || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim();
    if (clean.length < 2) return;
    const folded = normalizeFold(clean);
    if (!folded || ['and', 'or', 'not', 'near'].includes(folded)) return;
    if (seen.has(folded)) return;
    seen.add(folded);
    terms.push(folded);
  };

  // Extrae coincidencias exactas marcadas por SQLite FTS5 [[...]]
  const snippetStr = String(snippetText || '');
  const bracketRe = /\[\[([^\]]+)\]\]/g;
  let m;
  while ((m = bracketRe.exec(snippetStr)) !== null) {
    String(m[1] || '').split(/\s+/).forEach(pushTerm);
  }

  // Extrae palabras de la consulta escrita por el operador
  String(rawQuery || '')
    .replace(/["*()+^-]/g, ' ')
    .split(/\s+/)
    .forEach(pushTerm);

  return terms.sort((a, b) => b.length - a.length).slice(0, 8);
}

function buildAccentInsensitiveRegex(terms) {
  if (!Array.isArray(terms) || terms.length === 0) return null;
  const charMap = {
    a: '[aáàäâ]',
    e: '[eéèëê]',
    i: '[iíìïî]',
    o: '[oóòöô]',
    u: '[uúùüû]',
    n: '[nñ]',
  };
  const patterns = terms
    .map((t) =>
      normalizeFold(t)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/[aeioun]/g, (ch) => charMap[ch] || ch)
    )
    .filter(Boolean);
  if (!patterns.length) return null;
  try {
    // Coincidencia de palabra completa: evita resaltar "en" dentro de "Señor" o "bendiga"
    return new RegExp(`(?<![\\p{L}\\p{N}])(${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  } catch {
    return null;
  }
}

// Resalta términos buscados dentro del párrafo abierto en el lector
function HighlightedParagraphText({ text, terms }) {
  const regex = useMemo(() => buildAccentInsensitiveRegex(terms), [terms]);
  const raw = String(text || '');
  if (!regex || !raw) return raw;
  const parts = raw.split(regex);
  if (parts.length <= 1) return raw;
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="bg-amber-400/35 text-amber-100 rounded px-1 py-0.5 font-semibold ring-1 ring-amber-300/40"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </>
  );
}

// Renderiza un fragmento FTS5 donde los términos coincidentes vienen entre [[ y ]]
function HighlightedSnippet({ text }) {
  const parts = String(text || '').split(/(\[\[|\]\])/);
  let on = false;
  return (
    <>
      {parts.map((p, i) => {
        if (p === '[[') { on = true; return null; }
        if (p === ']]') { on = false; return null; }
        return on
          ? <mark key={i} className="bg-yellow-400/30 text-yellow-100 rounded px-0.5">{p}</mark>
          : <span key={i}>{p}</span>;
      })}
    </>
  );
}

// Divide un párrafo largo en fragmentos legibles (sub-diapositivas).
function obtenerFragmentos(texto, max = 300) {
  const t = String(texto || '').trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  const oraciones = t.split(/(?<=[.!?…])\s+/);
  const frags = [];
  let actual = '';
  for (const o of oraciones) {
    const junto = actual ? actual + ' ' + o : o;
    if (junto.length > max && actual) {
      frags.push(actual);
      actual = o;
    } else {
      actual = junto;
    }
  }
  if (actual) frags.push(actual);
  return frags.length > 1 ? frags : [t];
}

export default function MensajesView({ listWidth = 400, onListSplitterDown, externalTarget = null }) {
  const enviarTexto = useStore((s) => s.enviarTexto);
  const agregarAListaCulto = useStore((s) => s.agregarAListaCulto);
  const teleprompter = useStore((s) => s.teleprompter);
  const startTeleprompter = useStore((s) => s.startTeleprompter);
  const toggleTeleprompterPlay = useStore((s) => s.toggleTeleprompterPlay);
  const setTeleprompterSpeed = useStore((s) => s.setTeleprompterSpeed);
  const setTeleprompterFontScale = useStore((s) => s.setTeleprompterFontScale);
  const nudgeTeleprompter = useStore((s) => s.nudgeTeleprompter);
  const jumpTeleprompterToParagraph = useStore((s) => s.jumpTeleprompterToParagraph);
  const resetTeleprompterPosition = useStore((s) => s.resetTeleprompterPosition);
  const stopTeleprompter = useStore((s) => s.stopTeleprompter);
  const [coleccion, setColeccion] = useState(() => mensajesSessionCache.coleccion || 'branham');
  const api = coleccion === 'oscar_galdona' ? oscarGaldonaApi : window.electronAPI?.mensajes;
  const [ogYears, setOgYears] = useState([]);

  useEffect(() => {
    if (coleccion === 'oscar_galdona') {
      oscarGaldonaApi.getYears().then(setOgYears).catch(() => {});
    }
  }, [coleccion]);

  const cambiarColeccion = (next) => {
    if (next === coleccion) return;
    mensajesSessionCache.coleccion = next;
    mensajesSessionCache.termino = '';
    mensajesSessionCache.resultados = [];
    mensajesSessionCache.anio = '';
    mensajesSessionCache.fuenteFiltro = '';
    mensajesSessionCache.abierto = null;
    mensajesSessionCache.parrafoActivoNumero = null;
    mensajesSessionCache.busquedaMatch = null;
    mensajesSessionCache.listScrollTop = 0;
    mensajesSessionCache.readerScrollTop = 0;
    setColeccion(next);
    setTermino('');
    setResultados([]);
    setAnio('');
    setFuenteFiltro('');
    setAbierto(null);
    setParrafoActivoNumero(null);
    setBusquedaMatch(null);
    setParrafoObjetivo(null);
    setError(null);
  };

  const [termino, setTermino] = useState(() => mensajesSessionCache.termino);
  const [resultados, setResultados] = useState(() => mensajesSessionCache.resultados);
  const [anio, setAnio] = useState(() => mensajesSessionCache.anio);
  const [fuenteFiltro, setFuenteFiltro] = useState(() => mensajesSessionCache.fuenteFiltro);
  const [lista, setLista] = useState([]);
  const [abierto, setAbierto] = useState(() => mensajesSessionCache.abierto); // { mensaje, parrafos }
  const [error, setError] = useState(null);
  const [parrafoActivoNumero, setParrafoActivoNumero] = useState(() => mensajesSessionCache.parrafoActivoNumero);
  const [busquedaMatch, setBusquedaMatch] = useState(() => mensajesSessionCache.busquedaMatch);
  const [parrafoObjetivo, setParrafoObjetivo] = useState(null);
  const [parrafoIrA, setParrafoIrA] = useState('');
  const [loopSelected, setLoopSelected] = useState(() => new Set());
  const [cargando, setCargando] = useState(true);
  const [importandoDb, setImportandoDb] = useState(false);

  const listScrollRef = useRef(null);
  const readerScrollRef = useRef(null);
  const restoredListScrollRef = useRef(false);
  const restoredReaderScrollRef = useRef(false);
  const isFirstFilterRunRef = useRef(true);

  // Mantiene sincronizada la caché de sesión en tiempo real
  useEffect(() => {
    mensajesSessionCache.termino = termino;
    mensajesSessionCache.resultados = resultados;
    mensajesSessionCache.anio = anio;
    mensajesSessionCache.fuenteFiltro = fuenteFiltro;
    mensajesSessionCache.abierto = abierto;
    mensajesSessionCache.parrafoActivoNumero = parrafoActivoNumero;
    mensajesSessionCache.busquedaMatch = busquedaMatch;
  }, [termino, resultados, anio, fuenteFiltro, abierto, parrafoActivoNumero, busquedaMatch]);

  const cargarLista = useCallback(() => {
    if (!api) { setCargando(false); return; }
    setCargando(true);
    api.lista(anio || null)
      .then((r) => {
        if (r && r.error) { setError(r.error); setLista([]); }
        else { setError(null); setLista(Array.isArray(r) ? r : []); }
      })
      .catch((e) => { setError(String(e)); setLista([]); })
      .finally(() => setCargando(false));
  }, [anio, api]);

  const handleImportarDb = async () => {
    if (!api?.importDb) return;
    setImportandoDb(true);
    try {
      const res = await api.importDb();
      if (res && res.error) {
        setError(res.error);
      } else if (res && res.ok) {
        setError(null);
        cargarLista();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setImportandoDb(false);
    }
  };

  const handleRecargarDb = async () => {
    if (!api?.reload) { cargarLista(); return; }
    setCargando(true);
    setError(null);
    const res = await api.reload();
    if (res && !res.ok && res.error) {
      setError(res.error);
      setCargando(false);
    } else {
      cargarLista();
    }
  };

  // Búsqueda con debounce
  useEffect(() => {
    if (!api) return;
    if (!termino.trim()) {
      setResultados([]);
      setBusquedaMatch((prev) => (prev && prev.terms?.length ? null : prev));
      return;
    }
    const t = setTimeout(() => {
      api.buscar(termino.trim())
        .then((r) => {
          if (r && r.error) { setError(r.error); setResultados([]); }
          else { setError(null); setResultados(Array.isArray(r) ? r : []); }
        })
        .catch((e) => { setError(String(e)); setResultados([]); });
    }, 250);
    return () => clearTimeout(t);
  }, [termino, api]);

  // Lista de mensajes por año
  useEffect(() => {
    cargarLista();
  }, [cargarLista]);

  const abrirMensaje = useCallback((mensajeId, parrafoNumero = null, searchContext = null) => {
    if (!api) return;
    const hasTargetParagraph = parrafoNumero != null && parrafoNumero !== '';
    // Evita que la restauración de scroll de sesión sobrescriba el salto explícito al resultado FTS5
    restoredReaderScrollRef.current = true;
    mensajesSessionCache.readerScrollTop = 0;

    api.contenido(mensajeId)
      .then((d) => {
        if (d && !d.error) {
          const terms = searchContext
            ? extractSearchHighlightTerms(searchContext.query, searchContext.snippet)
            : [];
          mensajesSessionCache.readerScrollTop = 0;
          setAbierto(d);
          if (hasTargetParagraph) {
            const targetNum = Number(parrafoNumero);
            setBusquedaMatch({
              mensajeId: d.mensaje?.id ?? mensajeId,
              numero: targetNum,
              terms,
            });
            setParrafoActivoNumero(String(parrafoNumero));
            setParrafoObjetivo({
              numero: targetNum,
              terms,
              seq: Date.now(),
            });
          } else {
            setBusquedaMatch(terms.length ? { mensajeId: d.mensaje?.id ?? mensajeId, numero: null, terms } : null);
            setParrafoActivoNumero(null);
            setParrafoObjetivo(null);
            if (readerScrollRef.current) readerScrollRef.current.scrollTop = 0;
          }
        }
      })
      .catch(() => {});
  }, [api]);

  // Direccionamiento directo desde Copiloto IA hacia un folleto/párrafo o búsqueda de tema (sin re-disparar al volver de otra pestaña)
  useEffect(() => {
    if (!externalTarget) return;
    const targetKey = `${externalTarget.ts || ''}|${externalTarget.mensajeId || ''}|${externalTarget.numero || ''}|${externalTarget.query || ''}`;
    if (targetKey === mensajesSessionCache.lastExternalTargetKey) return;
    mensajesSessionCache.lastExternalTargetKey = targetKey;
    if (externalTarget.mensajeId) {
      abrirMensaje(externalTarget.mensajeId, externalTarget.numero, externalTarget.query ? { query: externalTarget.query } : null);
    } else if (externalTarget.query) {
      setAbierto(null);
      setTermino(String(externalTarget.query));
    }
  }, [externalTarget, abrirMensaje]);

  // Fuentes disponibles (a partir de la lista cargada)
  const fuentes = useMemo(() => {
    const set = new Set();
    for (const m of lista) if (m.fuente) set.add(m.fuente);
    return Array.from(set).sort();
  }, [lista]);

  // Lista filtrada por fuente
  const listaFiltrada = useMemo(() => {
    if (!fuenteFiltro) return lista;
    return lista.filter((m) => m.fuente === fuenteFiltro);
  }, [lista, fuenteFiltro]);

  // Scroll infinito progresivo de 50 en 50 (preservando cantidad cargada en sesión)
  const [visibleCount, setVisibleCount] = useState(() => mensajesSessionCache.visibleCount || PAGE_STEP);

  useEffect(() => {
    mensajesSessionCache.visibleCount = visibleCount;
  }, [visibleCount]);

  useEffect(() => {
    if (isFirstFilterRunRef.current) {
      isFirstFilterRunRef.current = false;
      return;
    }
    setVisibleCount(PAGE_STEP);
    mensajesSessionCache.listScrollTop = 0;
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
  }, [anio, fuenteFiltro, termino]);

  const listaVisible = useMemo(
    () => listaFiltrada.slice(0, visibleCount),
    [listaFiltrada, visibleCount]
  );

  // Restaura la posición de scroll del listado al volver a la pestaña Mensajes
  useLayoutEffect(() => {
    if (restoredListScrollRef.current || cargando) return;
    if (listScrollRef.current && mensajesSessionCache.listScrollTop > 0) {
      listScrollRef.current.scrollTop = mensajesSessionCache.listScrollTop;
    }
    restoredListScrollRef.current = true;
  }, [cargando, listaVisible.length, resultados.length]);

  // Restaura la posición de scroll del lector al volver a la pestaña Mensajes (sin pisar un salto pendiente)
  useLayoutEffect(() => {
    if (restoredReaderScrollRef.current || !abierto || parrafoObjetivo != null) return;
    if (readerScrollRef.current && mensajesSessionCache.readerScrollTop > 0) {
      readerScrollRef.current.scrollTop = mensajesSessionCache.readerScrollTop;
    }
    restoredReaderScrollRef.current = true;
  }, [abierto, parrafoObjetivo]);

  const handleListScroll = useCallback((e) => {
    const el = e.currentTarget;
    mensajesSessionCache.listScrollTop = el.scrollTop;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      setVisibleCount((prev) => (prev < listaFiltrada.length ? prev + PAGE_STEP : prev));
    }
  }, [listaFiltrada.length]);

  const handleReaderScroll = useCallback((e) => {
    mensajesSessionCache.readerScrollTop = e.currentTarget.scrollTop;
  }, []);

  // Aplana párrafos + sub-diapositivas en una lista de "slides"
  const diapositivas = useMemo(() => {
    if (!abierto || !Array.isArray(abierto.parrafos)) return [];
    const slides = [];
    for (const p of abierto.parrafos) {
      const frags = obtenerFragmentos(p.texto);
      frags.forEach((frag, fi) => {
        slides.push({
          numero: p.numero,
          fragIndex: fi,
          totalFrags: frags.length,
          etiqueta: frags.length > 1 ? `${p.numero}${String.fromCharCode(97 + fi)}` : `${p.numero}`,
          texto: frag,
        });
      });
    }
    return slides;
  }, [abierto]);

  // Proyecta una diapositiva (párrafo completo o fragmento) e informa la siguiente al Stage Display
  const proyectarDiapositiva = (slide) => {
    if (!abierto) return;
    const codigo = abierto.mensaje?.codigo || '';
    const titulo = abierto.mensaje?.titulo || '';
    const tituloCompleto = `${codigo} ${titulo} (Párr. ${slide.etiqueta})`.trim();
    const idx = diapositivas.findIndex((s) => s.etiqueta === slide.etiqueta);
    const nextSlide = idx >= 0 && idx + 1 < diapositivas.length ? diapositivas[idx + 1] : null;
    enviarTexto(slide.texto, tituloCompleto, {
      etiquetaSeccion: `Párr. ${slide.etiqueta}`,
      siguienteTexto: nextSlide ? nextSlide.texto : '',
      siguienteEtiqueta: nextSlide ? `Párr. ${nextSlide.etiqueta}` : '',
    });
    setParrafoActivoNumero(slide.etiqueta);
  };

  // Hace scroll suave hasta la diapositiva y aplica un resalte momentáneo
  const resaltarSlide = (slide) => {
    const el = document.getElementById(`slide-${slide.numero}-${slide.fragIndex}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-yellow-400/50');
    setTimeout(() => el.classList.remove('ring-2', 'ring-yellow-400/50'), 2000);
  };

  // Acceso rápido para saltar directamente al párrafo que está "En Vivo"
  const irAParrafoEnVivo = () => {
    if (!parrafoActivoNumero || !diapositivas.length) return;
    const exact = diapositivas.find((s) => s.etiqueta === String(parrafoActivoNumero));
    const fallbackNum = parseInt(String(parrafoActivoNumero), 10);
    const slide = exact || (Number.isFinite(fallbackNum) ? diapositivas.find((s) => s.numero === fallbackNum) : null);
    if (slide) resaltarSlide(slide);
  };

  const isScrollModeForOpen = Boolean(
    teleprompter?.active && abierto?.mensaje?.id != null && teleprompter.mensajeId === abierto.mensaje.id
  );

  useEffect(() => {
    setLoopSelected(new Set());
  }, [abierto?.mensaje?.id]);

  const toggleLoopParagraph = (num) => {
    const n = Number(num);
    if (!Number.isFinite(n)) return;
    setLoopSelected((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  };

  const iniciarLecturaContinua = useCallback((startNumero = null, onlySelected = false) => {
    if (!abierto || !Array.isArray(abierto.parrafos) || abierto.parrafos.length === 0) return;
    const useLoop = onlySelected && loopSelected.size > 0;
    const parrafosToRead = useLoop
      ? abierto.parrafos.filter((p) => loopSelected.has(Number(p.numero)))
      : abierto.parrafos;
    if (!parrafosToRead.length) return;
    const activeNum =
      startNumero != null
        ? Number(startNumero)
        : parrafoActivoNumero
        ? parseInt(String(parrafoActivoNumero), 10)
        : null;
    startTeleprompter({
      mensajeId: abierto.mensaje?.id ?? null,
      titulo: abierto.mensaje?.titulo || '(sin título)',
      codigo: abierto.mensaje?.codigo || '',
      parrafos: parrafosToRead,
      startNumero: Number.isFinite(activeNum) ? activeNum : null,
      autoPlay: true,
      loop: useLoop,
    });
  }, [abierto, loopSelected, parrafoActivoNumero, startTeleprompter]);

  // Salta directamente al párrafo solicitado (input "Ir a párr")
  const irAParrafo = (numero) => {
    const slide = diapositivas.find((s) => s.numero === numero);
    if (!slide) return;
    resaltarSlide(slide);
    setParrafoActivoNumero(slide.etiqueta);
    if (isScrollModeForOpen) {
      jumpTeleprompterToParagraph(numero);
    }
    setParrafoIrA('');
  };

  // Auto-scroll exacto a la diapositiva/fragmento del párrafo objetivo devuelto por FTS5
  useEffect(() => {
    if (!abierto || !diapositivas.length || parrafoObjetivo == null) return undefined;
    const targetNum = Number(
      typeof parrafoObjetivo === 'object' ? parrafoObjetivo.numero : parrafoObjetivo
    );
    const terms =
      typeof parrafoObjetivo === 'object' && Array.isArray(parrafoObjetivo.terms)
        ? parrafoObjetivo.terms
        : [];
    const candidates = diapositivas.filter((s) => Number(s.numero) === targetNum);
    let bestSlide = candidates[0] || null;
    if (candidates.length > 1 && terms.length > 0) {
      let bestScore = -1;
      for (const cand of candidates) {
        const foldedText = normalizeFold(cand.texto);
        let score = 0;
        for (const t of terms) {
          if (foldedText.includes(t)) score += 2 + t.length * 0.1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestSlide = cand;
        }
      }
    }

    if (!bestSlide) {
      setParrafoObjetivo(null);
      return undefined;
    }

    setParrafoActivoNumero(bestSlide.etiqueta);

    let cancelled = false;
    let rafId = 0;
    let attempts = 0;
    let timerId = 0;

    const tryScroll = () => {
      if (cancelled) return;
      const el = document.getElementById(`slide-${bestSlide.numero}-${bestSlide.fragIndex}`);
      if (!el && attempts < 12) {
        attempts += 1;
        rafId = requestAnimationFrame(tryScroll);
        return;
      }
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-amber-400/70', 'bg-amber-500/10');
        timerId = window.setTimeout(() => {
          el.classList.remove('ring-2', 'ring-amber-400/70', 'bg-amber-500/10');
          if (readerScrollRef.current) {
            mensajesSessionCache.readerScrollTop = readerScrollRef.current.scrollTop;
          }
        }, 2600);
      }
      setParrafoObjetivo(null);
    };

    rafId = requestAnimationFrame(() => {
      rafId = requestAnimationFrame(tryScroll);
    });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [abierto, diapositivas, parrafoObjetivo]);

  // Atajos de teclado: en Lectura Continua controlan Play/Pausa y desplazamiento manual; en modo normal avanzan diapositivas
  useEffect(() => {
    if (!diapositivas.length) return;
    const onKeyDown = (e) => {
      // No interferir mientras se escribe en inputs/textarea/select
      const el = e.target;
      const tag = (el && el.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable === true)) return;

      if (isScrollModeForOpen) {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          toggleTeleprompterPlay();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          nudgeTeleprompter(12);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          nudgeTeleprompter(-12);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          stopTeleprompter();
        }
        return;
      }

      const idx = diapositivas.findIndex((s) => s.etiqueta === parrafoActivoNumero);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = idx < 0 ? diapositivas[0] : diapositivas[(idx + 1) % diapositivas.length];
        proyectarDiapositiva(next);
        resaltarSlide(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = idx < 0 ? diapositivas[diapositivas.length - 1] : diapositivas[(idx - 1 + diapositivas.length) % diapositivas.length];
        proyectarDiapositiva(prev);
        resaltarSlide(prev);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setParrafoActivoNumero(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    diapositivas,
    parrafoActivoNumero,
    isScrollModeForOpen,
    toggleTeleprompterPlay,
    nudgeTeleprompter,
    stopTeleprompter,
  ]);

  // Modo navegador: la API de mensajes solo existe en la app de escritorio
  if (!api) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="bg-zinc-900/60 border border-zinc-700 rounded-2xl p-8 max-w-md text-center">
          <FileText size={40} className="mx-auto text-zinc-500 mb-4" />
          <h2 className="text-lg font-bold text-white">El módulo Mensajes requiere la aplicación de escritorio</h2>
          <p className="text-sm text-zinc-400 mt-2">
            Ejecuta la aplicación con Electron para buscar y leer los mensajes desde la base de datos local.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden min-w-0">
      {/* (a) Selector de colección (separado) + Buscador + selector de año */}
      <div className="bg-zinc-900/50 border-b border-zinc-800 px-6 py-3 flex flex-wrap items-center gap-3">
        <div
          className="inline-flex items-center p-0.5 rounded-xl bg-zinc-950/90 border border-zinc-800 shrink-0"
          role="tablist"
          aria-label="Colección de mensajes"
        >
          <button
            type="button"
            role="tab"
            aria-selected={coleccion === 'branham'}
            onClick={() => cambiarColeccion('branham')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              coleccion === 'branham'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            William Branham
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={coleccion === 'oscar_galdona'}
            onClick={() => cambiarColeccion('oscar_galdona')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              coleccion === 'oscar_galdona'
                ? 'bg-amber-600 text-white shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Oscar Galdona
          </button>
        </div>
        <div className="relative flex-1 max-w-xl">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={18} />
          <input
            type="text"
            placeholder={coleccion === 'oscar_galdona' ? 'Buscar en Oscar Galdona...' : 'Buscar en los mensajes...'}
            value={termino}
            onChange={(e) => setTermino(e.target.value)}
            className="w-full h-9 bg-zinc-900/60 border border-zinc-800 rounded-lg pl-10 pr-8 text-sm outline-none focus:border-blue-500 transition-all"
          />
          {termino && (
            <button onClick={() => setTermino('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white">
              <X size={16} />
            </button>
          )}
        </div>
        <select
          value={anio}
          onChange={(e) => setAnio(e.target.value)}
          className="bg-zinc-800/60 border border-zinc-700 rounded-xl p-2 text-sm outline-none"
        >
          <option value="">Todos los años</option>
          {(coleccion === 'oscar_galdona' ? ogYears : ANIOS).map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        {coleccion === 'branham' && (
          <select
            value={fuenteFiltro}
            onChange={(e) => setFuenteFiltro(e.target.value)}
            className="bg-zinc-800/60 border border-zinc-700 rounded-xl p-2 text-sm outline-none"
          >
            <option value="">Todas las fuentes</option>
            {fuentes.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        )}
        {api?.importDb && (
          <button
            type="button"
            onClick={handleImportarDb}
            disabled={importandoDb}
            title="Importar o actualizar archivo de base de datos mensajes.db"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800/70 hover:bg-emerald-600/20 border border-zinc-700 hover:border-emerald-500/40 text-xs font-semibold text-zinc-300 hover:text-emerald-200 transition shrink-0"
          >
            <Database size={14} />
            {importandoDb ? 'Importando...' : 'Cargar .db'}
          </button>
        )}
      </div>
      {/* (b) Resultados / lista + (c) Lector */}
      <div className="flex-1 flex overflow-hidden min-w-0">
        <aside style={{ width: listWidth }} className="shrink-0 bg-zinc-900/30 border-r border-zinc-800 flex flex-col">
          <div className="px-4 pt-3 pb-2.5 border-b border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">
                {termino.trim() ? `Resultados (${resultados.length})` : `Folletos ${anio || 'únicos'} (${listaFiltrada.length})`}
              </h3>
              {!termino.trim() && listaVisible.length < listaFiltrada.length && (
                <span className="text-[10px] font-mono text-zinc-500">
                  {listaVisible.length}/{listaFiltrada.length}
                </span>
              )}
            </div>
            {!termino.trim() && (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                {(coleccion === 'oscar_galdona'
                  ? ['', ...ogYears.slice(0, 9)]
                  : ['', '1947', '1951', '1954', '1957', '1960', '1962', '1963', '1964', '1965']
                ).map((y) => (
                  <button
                    key={y || 'all'}
                    type="button"
                    onClick={() => setAnio(y)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition shrink-0 ${
                      String(anio) === y
                        ? 'bg-emerald-600 text-white'
                        : 'bg-zinc-800/80 text-zinc-400 hover:text-white hover:bg-zinc-700'
                    }`}
                  >
                    {y ? `'${y.slice(2)}` : 'Todos'}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            ref={listScrollRef}
            onScroll={handleListScroll}
            className="flex-1 overflow-y-auto p-2 custom-scrollbar space-y-1"
          >
            {error && (
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs space-y-3">
                <div className="font-semibold text-red-300">Base de Mensajes no disponible</div>
                <p className="text-red-200/80 leading-relaxed">{error}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {api?.importDb && (
                    <button
                      type="button"
                      onClick={handleImportarDb}
                      disabled={importandoDb}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
                    >
                      <Upload size={13} /> {importandoDb ? 'Importando...' : 'Importar mensajes.db'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRecargarDb}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold transition"
                  >
                    <RotateCcw size={13} /> Reintentar
                  </button>
                </div>
              </div>
            )}
            {termino.trim() ? (
              resultados.length === 0 ? (
                <div className="text-xs text-zinc-500 italic p-4">Sin resultados para «{termino}».</div>
              ) : (
                resultados.map((r, i) => (
                  <button
                    key={`${r.tipo}-${i}`}
                    onClick={() =>
                      abrirMensaje(
                        r.tipo === 'mensaje_titulo' ? r.id : r.mensaje_id,
                        r.tipo === 'parrafo' ? r.numero : null,
                        { query: termino, snippet: r.snippet || '' }
                      )
                    }
                    className="w-full text-left p-3 rounded-xl hover:bg-zinc-800 transition"
                  >
                    <div className="flex items-center gap-2">
                      {r.tipo === 'mensaje_titulo' && <span className="text-[9px] font-bold uppercase tracking-wide bg-blue-500/15 text-blue-300 rounded px-1.5 py-0.5 shrink-0">Título</span>}
                      {r.tipo === 'parrafo' && r.numero != null && (
                        <span className="text-[10px] font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 rounded px-1.5 py-0.5 shrink-0">
                          ¶{r.numero}
                        </span>
                      )}
                      <span className="text-sm font-semibold text-white truncate">{r.titulo || '(sin título)'}</span>
                      {r.fuente && <span className="text-[9px] font-bold uppercase tracking-wide bg-zinc-700/60 text-zinc-300 rounded px-1.5 py-0.5 shrink-0">{r.fuente}</span>}
                      <span className="ml-auto text-xs text-zinc-400 shrink-0">{r.fecha}</span>
                    </div>
                    {r.tipo === 'mensaje_titulo' ? (
                      <div className="text-xs text-blue-300/80 mt-1">{r.codigo || ''} · abrir sermón completo</div>
                    ) : (
                      <div className="text-xs text-zinc-400 mt-1 leading-relaxed"><HighlightedSnippet text={r.snippet} /></div>
                    )}
                  </button>
                ))
              )
            ) : (
              cargando ? (
                <div className="text-xs text-zinc-500 italic p-4 flex items-center gap-2">
                  <span className="w-3 h-3 border-2 border-zinc-600 border-t-blue-500 rounded-full animate-spin shrink-0" />
                  Cargando base de mensajes...
                </div>
              ) : listaFiltrada.length === 0 ? (
                <div className="text-xs text-zinc-500 italic p-4">No hay mensajes en este año.</div>
              ) : (
                <>
                  {listaVisible.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => abrirMensaje(m.id)}
                      className={`w-full text-left p-2.5 rounded-xl transition ${
                        abierto?.mensaje?.id === m.id
                          ? 'bg-emerald-500/15 border border-emerald-500/35'
                          : 'hover:bg-zinc-800 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-emerald-300/80 shrink-0 font-mono">{m.codigo || '—'}</span>
                        <span className="text-xs font-semibold text-white truncate">{m.titulo || '(sin título)'}</span>
                        {m.fuente && <span className="ml-auto text-[9px] font-bold uppercase tracking-wide bg-zinc-800 text-zinc-400 rounded px-1.5 py-0.5 shrink-0">{m.fuente}</span>}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5 truncate">{m.fecha}{m.lugar ? ' · ' + m.lugar : ''}</div>
                    </button>
                  ))}
                  {listaVisible.length < listaFiltrada.length && (
                    <div className="py-3 text-center text-[11px] text-zinc-500">
                      Desliza para cargar 50 folletos más… ({listaVisible.length} de {listaFiltrada.length})
                    </div>
                  )}
                </>
              )
            )}
          </div>
        </aside>
        <div onMouseDown={onListSplitterDown} className="w-1.5 shrink-0 cursor-col-resize bg-zinc-800/60 hover:bg-blue-500/60 transition-colors" title="Arrastrar para ajustar" />

        <main
          ref={readerScrollRef}
          onScroll={handleReaderScroll}
          className="flex-1 min-w-0 overflow-y-auto p-6 custom-scrollbar"
        >
          {abierto ? (
            <div className="max-w-3xl mx-auto space-y-5">
              <div className="border-b border-zinc-800 pb-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h1 className="text-2xl font-bold text-white">{abierto.mensaje?.titulo || '(sin título)'}</h1>
                    <div className="text-sm text-zinc-400 mt-1 flex flex-wrap gap-x-3 items-center">
                      {abierto.mensaje?.codigo && <span className="font-mono">{abierto.mensaje.codigo}</span>}
                      {abierto.mensaje?.fecha && <span>{abierto.mensaje.fecha}</span>}
                      {abierto.mensaje?.lugar && <span>{abierto.mensaje.lugar}</span>}
                      {abierto.mensaje?.fuente && <span className="text-[10px] font-bold uppercase tracking-wide bg-zinc-700/60 text-zinc-300 rounded px-2 py-0.5">{abierto.mensaje.fuente}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-zinc-400 shrink-0">
                    {parrafoActivoNumero && (
                      <button
                        type="button"
                        onClick={irAParrafoEnVivo}
                        title={`Ir al párrafo proyectado en vivo (Párr. ${parrafoActivoNumero})`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold transition border bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25"
                      >
                        <Radio size={13} className="text-emerald-400" />
                        <span>En Vivo ({parrafoActivoNumero})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (isScrollModeForOpen ? stopTeleprompter() : iniciarLecturaContinua(null, false))}
                      title="Modo alternativo de desplazamiento vertical continuo y suave para todo el folleto"
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition border ${
                        isScrollModeForOpen
                          ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200 hover:bg-emerald-600/30'
                          : 'bg-zinc-800/80 border-zinc-700 text-zinc-200 hover:bg-emerald-600 hover:border-emerald-500 hover:text-white'
                      }`}
                    >
                      <ScrollText size={14} />
                      <span>{isScrollModeForOpen ? 'Lectura Activa' : 'Lectura Continua'}</span>
                    </button>
                    {loopSelected.size > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => iniciarLecturaContinua(null, true)}
                          title="Reproducir en bucle únicamente los párrafos seleccionados"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition border bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30"
                        >
                          <RotateCcw size={13} />
                          <span>Bucle ({loopSelected.size})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLoopSelected(new Set())}
                          className="px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-semibold transition"
                          title="Limpiar selección de bucle"
                        >
                          Limpiar
                        </button>
                      </>
                    )}
                    <div className="flex items-center gap-1.5">
                      <span>Ir a párr:</span>
                      <input
                        type="number"
                        min={1}
                        value={parrafoIrA}
                        onChange={(e) => setParrafoIrA(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseInt(parrafoIrA, 10); if (!isNaN(n) && n >= 1) irAParrafo(n); } }}
                        placeholder="#"
                        className="w-16 bg-zinc-800/50 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Barra flotante de control de Lectura Continua (Play/Pausa, Velocidad, Tamaño de Fuente e Intervención Manual) */}
              {isScrollModeForOpen && (
                <div className="sticky top-0 z-20 p-2.5 rounded-xl bg-[#0b1519]/95 backdrop-blur-md border border-emerald-500/35 shadow-lg flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={toggleTeleprompterPlay}
                    title="Reproducir o pausar desplazamiento (Espacio)"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition ${
                      teleprompter.playing
                        ? 'bg-amber-500/20 border border-amber-500/45 text-amber-200 hover:bg-amber-500/30'
                        : 'bg-emerald-600 text-white hover:bg-emerald-500'
                    }`}
                  >
                    {teleprompter.playing ? <Pause size={13} /> : <Play size={13} />}
                    <span>{teleprompter.playing ? 'Pausar' : 'Reanudar'}</span>
                  </button>

                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/80 border border-white/10">
                    <Gauge size={13} className="text-emerald-400 shrink-0" />
                    <span className="text-[11px] text-zinc-400">Velocidad</span>
                    <button
                      type="button"
                      onClick={() => setTeleprompterSpeed((teleprompter.speedVhPerSec || 4.5) - 0.5)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold"
                      title="Reducir velocidad"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={1.5}
                      max={14}
                      step={0.5}
                      value={teleprompter.speedVhPerSec || 4.5}
                      onChange={(e) => setTeleprompterSpeed(parseFloat(e.target.value))}
                      className="w-20 accent-emerald-500 cursor-pointer"
                      title="Ajustar velocidad de desplazamiento"
                    />
                    <button
                      type="button"
                      onClick={() => setTeleprompterSpeed((teleprompter.speedVhPerSec || 4.5) + 0.5)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold"
                      title="Aumentar velocidad"
                    >
                      +
                    </button>
                    <span className="font-mono text-[11px] text-emerald-300 w-8 text-right">
                      {((teleprompter.speedVhPerSec || 4.5) / 4.5).toFixed(1)}×
                    </span>
                  </div>

                  {/* Control dedicado de tamaño de letra en proyección (con persistencia local) */}
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900/80 border border-white/10">
                    <span className="text-[11px] text-zinc-400 mr-0.5">Letra</span>
                    <button
                      type="button"
                      onClick={() => setTeleprompterFontScale((teleprompter.fontScale || 1) - 0.1)}
                      disabled={(teleprompter.fontScale || 1) <= 0.75}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 font-bold transition"
                      title="Reducir tamaño de fuente en Lectura Continua"
                    >
                      A−
                    </button>
                    <select
                      value={Number((teleprompter.fontScale || 1).toFixed(2))}
                      onChange={(e) => setTeleprompterFontScale(parseFloat(e.target.value))}
                      title="Seleccionar escala de fuente para lectura a distancia"
                      className="bg-zinc-800/90 border border-white/10 rounded px-1.5 py-0.5 text-[11px] font-mono text-emerald-300 outline-none cursor-pointer"
                    >
                      {[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6].map((val) => (
                        <option key={val} value={val}>
                          {Math.round(val * 100)}%
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setTeleprompterFontScale((teleprompter.fontScale || 1) + 0.1)}
                      disabled={(teleprompter.fontScale || 1) >= 1.65}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 font-bold transition"
                      title="Aumentar tamaño de fuente en Lectura Continua"
                    >
                      A+
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => nudgeTeleprompter(-12)}
                      title="Subir manualmente con pausa suave (Flecha Arriba)"
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold transition"
                    >
                      <ChevronUp size={13} /> Subir
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeTeleprompter(12)}
                      title="Bajar manualmente con pausa suave (Flecha Abajo)"
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold transition"
                    >
                      <ChevronDown size={13} /> Bajar
                    </button>
                    <button
                      type="button"
                      onClick={resetTeleprompterPosition}
                      title="Volver al inicio del folleto"
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold transition"
                    >
                      <RotateCcw size={12} /> Inicio
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={stopTeleprompter}
                    title="Salir de Lectura Continua y volver a proyección normal (Esc)"
                    className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-200 font-semibold transition"
                  >
                    <Square size={11} /> Modo Normal
                  </button>
                  <div className="w-full flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[10px] text-emerald-200/80">
                    <span className="truncate font-semibold">
                      📖 {abierto.mensaje?.codigo ? `${abierto.mensaje.codigo} · ` : ''}{abierto.mensaje?.titulo || 'Mensaje'}
                    </span>
                    <span className="text-zinc-400 shrink-0">
                      {loopSelected.size > 0 ? `Bucle: ${loopSelected.size} párr. seleccionados` : 'Todo el folleto'}
                    </span>
                  </div>
                </div>
              )}
              {diapositivas.map((s) => {
                const esActivo = parrafoActivoNumero === s.etiqueta;
                const esCoincidenciaBusqueda = Boolean(
                  busquedaMatch &&
                  busquedaMatch.mensajeId === abierto.mensaje?.id &&
                  Array.isArray(busquedaMatch.terms) &&
                  busquedaMatch.terms.length > 0 &&
                  (busquedaMatch.numero == null || Number(s.numero) === Number(busquedaMatch.numero))
                );
                return (
                  <div
                    key={`${s.numero}-${s.fragIndex}`}
                    id={`slide-${s.numero}-${s.fragIndex}`}
                    className={`flex gap-3 items-start p-2 rounded-xl border transition-colors ${
                      esActivo
                        ? 'border-blue-500 bg-blue-600/10'
                        : esCoincidenciaBusqueda
                        ? 'border-amber-500/40 bg-amber-500/5'
                        : 'border-transparent'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={loopSelected.has(Number(s.numero))}
                      onChange={() => toggleLoopParagraph(s.numero)}
                      aria-label={`Incluir párrafo ${s.etiqueta} en bucle`}
                      title="Marcar para incluir en Lectura Continua (Bucle)"
                      className="mt-1.5 accent-amber-500 cursor-pointer shrink-0"
                    />
                    <span className="text-xs text-zinc-500 font-bold pt-1 w-8 text-right shrink-0">{s.etiqueta}</span>
                    <p className="flex-1 text-sm leading-relaxed text-zinc-200">
                      {esCoincidenciaBusqueda ? (
                        <HighlightedParagraphText text={s.texto} terms={busquedaMatch.terms} />
                      ) : (
                        s.texto
                      )}
                    </p>
                    <button
                      onClick={() => agregarAListaCulto({ tipo: 'mensaje', titulo: abierto.mensaje?.titulo || '(sin título)', subtitulo: `Párr. ${s.etiqueta}`, data: { texto: s.texto, tituloProyectado: `${abierto.mensaje?.codigo || ''} ${abierto.mensaje?.titulo || ''} (Párr. ${s.etiqueta})`.trim() } })}
                      className="shrink-0 p-1.5 rounded-lg text-zinc-500 hover:text-blue-400 hover:bg-zinc-800 transition"
                      title="Agregar a la lista de culto"
                    >
                      <ListPlus size={16} />
                    </button>
                    {isScrollModeForOpen && s.fragIndex === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          jumpTeleprompterToParagraph(s.numero);
                          setParrafoActivoNumero(s.etiqueta);
                        }}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 transition"
                        title="Posicionar el desplazamiento continuo en este párrafo"
                      >
                        Ir aquí
                      </button>
                    )}
                    <button
                      onClick={() => proyectarDiapositiva(s)}
                      className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition ${esActivo && !isScrollModeForOpen ? 'bg-emerald-600 text-white' : 'bg-zinc-800 hover:bg-blue-600 text-zinc-300 hover:text-white'}`}
                      title={esActivo && !isScrollModeForOpen ? 'Proyectado en vivo' : 'Proyectar esta diapositiva en modo normal'}
                    >
                      {esActivo && !isScrollModeForOpen ? 'En Vivo' : 'Proyectar'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-zinc-500">
              <BookMarked size={48} className="mb-4" />
              <p className="text-sm">Busca un mensaje o selecciona uno del listado para leerlo.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

