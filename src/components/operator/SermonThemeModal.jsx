// Modal compacto para proyectar Títulos, Temas y Puntos del Sermón desde la pestaña Biblia.

import React, { useState, useEffect } from 'react';
import { X, Type, Trash2 } from 'lucide-react';
import { useStore } from '../../store';

const SERMON_STORAGE_KEY = 'iclvd_sermon_theme_v1';

function readSavedSermon() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SERMON_STORAGE_KEY) || '{}');
    return {
      titulo: typeof saved?.titulo === 'string' ? saved.titulo : '',
      subtitulo: typeof saved?.subtitulo === 'string' ? saved.subtitulo : '',
      notas: Array.isArray(saved?.notas) ? saved.notas : [],
    };
  } catch {
    return { titulo: '', subtitulo: '', notas: [] };
  }
}

export default function SermonThemeModal({ onClose }) {
  const { enviarTexto } = useStore();
  const [initial] = useState(() => readSavedSermon());
  const [titulo, setTitulo] = useState(initial.titulo);
  const [subtitulo, setSubtitulo] = useState(initial.subtitulo);
  const [nuevaNota, setNuevaNota] = useState('');
  const [notas, setNotas] = useState(initial.notas);

  useEffect(() => {
    try {
      window.localStorage.setItem(SERMON_STORAGE_KEY, JSON.stringify({ titulo, subtitulo, notas }));
    } catch { /* ignore */ }
  }, [titulo, subtitulo, notas]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const agregarNota = () => {
    const clean = nuevaNota.trim();
    if (!clean) return;
    setNotas((prev) => [...prev, clean]);
    setNuevaNota('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tema y Puntos del Sermón"
        className="w-full max-w-xl max-h-[90vh] flex flex-col bg-[#0d121c] border border-sky-500/30 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] bg-sky-500/[0.08] flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-sm font-bold text-sky-200 flex items-center gap-2">
            <Type size={16} className="text-sky-400" /> Tema y Puntos del Sermón
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de tema"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              autoFocus
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              aria-label="Título del sermón"
              placeholder="Título del sermón (ej. FE PERFECTA)"
              className="sm:col-span-6 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-400 focus:border-sky-500 outline-none"
            />
            <input
              value={subtitulo}
              onChange={(e) => setSubtitulo(e.target.value)}
              aria-label="Subtítulo o predicador"
              placeholder="Subtítulo / Predicador"
              className="sm:col-span-4 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-400 focus:border-sky-500 outline-none"
            />
            <button
              type="button"
              disabled={!titulo.trim()}
              onClick={() => enviarTexto(titulo.trim(), subtitulo.trim(), { etiquetaSeccion: 'SERMÓN' })}
              className="sm:col-span-2 h-9 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition disabled:opacity-40"
            >
              Proyectar
            </button>
          </div>

          <div className="border-t border-white/[0.08] pt-3 space-y-2.5">
            <div className="flex gap-2">
              <input
                value={nuevaNota}
                onChange={(e) => setNuevaNota(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') agregarNota(); }}
                aria-label="Nuevo punto o nota rápida del mensaje"
                placeholder="Añadir punto o nota rápida del mensaje..."
                className="flex-1 h-9 bg-zinc-950 border border-zinc-800 rounded-xl px-3 text-xs text-zinc-100 placeholder-zinc-400 focus:border-sky-500 outline-none"
              />
              <button
                type="button"
                onClick={agregarNota}
                className="px-3.5 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition"
              >
                + Añadir
              </button>
            </div>
            {notas.length === 0 ? (
              <p className="text-[11px] text-zinc-400 italic">
                Sin puntos aún. Añade frases clave para proyectarlas con 1 clic durante la predicación.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar">
                {notas.map((n, i) => (
                  <div
                    key={`${i}-${n.slice(0, 12)}`}
                    className="flex items-center gap-2 bg-zinc-950/70 border border-white/[0.06] rounded-lg px-2.5 py-1.5"
                  >
                    <span className="text-[11px] text-sky-400 font-mono font-bold w-4 shrink-0">{i + 1}</span>
                    <span className="flex-1 min-w-0 text-xs text-zinc-200 truncate" title={n}>{n}</span>
                    <button
                      type="button"
                      onClick={() => enviarTexto(n, titulo || 'Nota', { etiquetaSeccion: `Punto ${i + 1}` })}
                      className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-sky-600 text-[11px] font-semibold text-zinc-200 hover:text-white transition shrink-0"
                    >
                      Proyectar
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotas((prev) => prev.filter((_, j) => j !== i))}
                      aria-label="Eliminar punto"
                      className="text-zinc-400 hover:text-red-400 shrink-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
