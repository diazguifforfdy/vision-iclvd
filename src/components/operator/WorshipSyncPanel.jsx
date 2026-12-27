import React, { useState, useEffect, useRef } from 'react';
import {
  Users, Music, Plus, Trash2, Check, Copy, Sparkles, Clock, X,
} from 'lucide-react';
import { getProLicenseToken } from '../../utils/proLicense';

const ESPECIALES_KEY = 'vision_service_especiales_v1';
const EQUIPO_KEY = 'vision_service_equipo_v1';

const STATUS_META = {
  confirmado: {
    label: 'Confirmado',
    cls: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200',
    icon: Check,
    whatsapp: '✅',
  },
  pendiente: {
    label: 'Pendiente',
    cls: 'bg-amber-500/20 border-amber-500/40 text-amber-200',
    icon: Clock,
    whatsapp: '⏳',
  },
  no_puede: {
    label: 'No puede',
    cls: 'bg-red-500/20 border-red-500/40 text-red-200',
    icon: X,
    whatsapp: '❌',
  },
};

const NEXT_STATUS = {
  pendiente: 'confirmado',
  confirmado: 'no_puede',
  no_puede: 'pendiente',
};

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : fallback;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export default function WorshipSyncPanel({
  planServicio = {},
  listaCulto = [],
  onNotify,
}) {
  const [especiales, setEspeciales] = useState(() => readStorage(ESPECIALES_KEY, []));
  const [equipo, setEquipo] = useState(() => readStorage(EQUIPO_KEY, []));

  // Inputs Especiales
  const [espPersona, setEspPersona] = useState('');
  const [espCancion, setEspCancion] = useState('');
  const [espTono, setEspTono] = useState('');
  const [espNotas, setEspNotas] = useState('');

  // Inputs Equipo
  const [eqNombre, setEqNombre] = useState('');
  const [eqRol, setEqRol] = useState('');

  const [copied, setCopied] = useState(false);
  const [proActive, setProActive] = useState(() => Boolean(getProLicenseToken()));
  const copyTimerRef = useRef(null);

  useEffect(() => {
    const syncPro = () => setProActive(Boolean(getProLicenseToken()));
    window.addEventListener('vision-pro-license-changed', syncPro);
    window.addEventListener('storage', syncPro);
    return () => {
      window.removeEventListener('vision-pro-license-changed', syncPro);
      window.removeEventListener('storage', syncPro);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(ESPECIALES_KEY, JSON.stringify(especiales));
    } catch {
      onNotify?.('No se pudieron guardar los especiales (almacenamiento lleno).');
    }
  }, [especiales, onNotify]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EQUIPO_KEY, JSON.stringify(equipo));
    } catch {
      onNotify?.('No se pudo guardar el equipo (almacenamiento lleno).');
    }
  }, [equipo, onNotify]);

  const makeId = () =>
    (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

  const agregarEspecial = (e) => {
    e.preventDefault();
    const cancion = espCancion.trim();
    if (!cancion) return;
    setEspeciales((prev) => [
      ...prev,
      {
        id: makeId(),
        persona: espPersona.trim() || 'Invitado',
        cancion,
        tono: espTono.trim(),
        notas: espNotas.trim(),
      },
    ]);
    setEspPersona('');
    setEspCancion('');
    setEspTono('');
    setEspNotas('');
  };

  const agregarMiembro = (e) => {
    e.preventDefault();
    const nombre = eqNombre.trim();
    if (!nombre) return;
    setEquipo((prev) => [
      ...prev,
      {
        id: makeId(),
        nombre,
        rol: eqRol.trim() || 'Músico',
        estado: 'pendiente',
      },
    ]);
    setEqNombre('');
    setEqRol('');
  };

  const toggleEstadoMiembro = (id) => {
    setEquipo((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, estado: NEXT_STATUS[m.estado] || 'confirmado' } : m
      )
    );
  };

  const buildWhatsAppText = () => {
    const lines = [];
    const title = planServicio?.titulo || 'Culto / Servicio';
    const fecha = planServicio?.fecha || '';
    const hora = planServicio?.horaInicio || '';
    lines.push(`*${title}*${fecha ? ` · ${fecha}` : ''}${hora ? ` (${hora})` : ''}`);
    lines.push('');

    const songs = (listaCulto || []).filter((it) => it?.tipo === 'cancion');
    if (songs.length > 0) {
      lines.push('*🎵 Alabanzas en orden:*');
      songs.forEach((s, i) => {
        const tono = s.tono ? ` (${s.tono})` : '';
        lines.push(`${i + 1}. ${s.titulo || s.nombre || 'Alabanza'}${tono}`);
      });
      lines.push('');
    }

    if (especiales.length > 0) {
      lines.push('*🎤 Especiales:*');
      especiales.forEach((sp, i) => {
        const tono = sp.tono ? ` (${sp.tono})` : '';
        const nota = sp.notas ? ` — ${sp.notas}` : '';
        lines.push(`${i + 1}. ${sp.persona}: ${sp.cancion}${tono}${nota}`);
      });
      lines.push('');
    }

    if (equipo.length > 0) {
      lines.push('*👥 Equipo / Confirmación:*');
      equipo.forEach((m) => {
        const meta = STATUS_META[m.estado] || STATUS_META.pendiente;
        lines.push(`${meta.whatsapp} ${m.nombre} (${m.rol}) — ${meta.label}`);
      });
    }

    return lines.join('\n').trim();
  };

  const copiarWhatsApp = async () => {
    const text = buildWhatsAppText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotify?.('Convocatoria lista y copiada para WhatsApp.');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('No se pudo copiar automáticamente.');
    }
  };

  const confirmados = equipo.filter((m) => m.estado === 'confirmado').length;
  const pendientes = equipo.filter((m) => m.estado === 'pendiente').length;

  return (
    <div className="bg-[#0b111a]/95 border border-emerald-500/25 rounded-2xl p-4 space-y-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
            <Users size={14} /> Especiales & Equipo de Músicos
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Organiza especiales y confirmaciones de asistencia antes del culto, y compártelo por WhatsApp en 1 clic.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
              proActive
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-zinc-800 border-zinc-700 text-zinc-400'
            }`}
            title="Vision Sync en la nube requiere licencia Vision Pro"
          >
            <Sparkles size={10} className="inline mr-1" />
            {proActive ? 'Listo para Sync Pro' : 'Local (Sync en Pro)'}
          </span>
          <button
            type="button"
            onClick={copiarWhatsApp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? 'Copiado' : 'Copiar para WhatsApp'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* COLUMNA 1: ESPECIALES */}
        <div className="bg-zinc-900/60 border border-white/[0.07] rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Music size={13} /> Especiales ({especiales.length})
            </span>
          </div>

          <form onSubmit={agregarEspecial} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              value={espPersona}
              onChange={(e) => setEspPersona(e.target.value)}
              placeholder="Hermano/a"
              className="sm:col-span-4 h-8 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-amber-500"
            />
            <input
              value={espCancion}
              onChange={(e) => setEspCancion(e.target.value)}
              placeholder="Alabanza especial *"
              className="sm:col-span-5 h-8 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-amber-500"
            />
            <input
              value={espTono}
              onChange={(e) => setEspTono(e.target.value)}
              placeholder="Tono"
              className="sm:col-span-2 h-8 bg-zinc-950 border border-zinc-700 rounded-lg px-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={!espCancion.trim()}
              className="sm:col-span-1 h-8 rounded-lg bg-amber-600 hover:bg-amber-500 text-white flex items-center justify-center transition disabled:opacity-40"
              title="Agregar especial"
              aria-label="Agregar especial"
            >
              <Plus size={14} />
            </button>
            <input
              value={espNotas}
              onChange={(e) => setEspNotas(e.target.value)}
              placeholder="Nota opcional (ej. solo pista, inicia en coro...)"
              aria-label="Notas del especial"
              className="sm:col-span-12 h-8 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-amber-500"
            />
          </form>

          {especiales.length === 0 ? (
            <p className="text-[11px] text-zinc-500 py-3 text-center">
              Sin especiales registrados para este culto.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
              {especiales.map((sp) => (
                <div
                  key={sp.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-zinc-950/70 border border-white/[0.06] text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-amber-200">{sp.persona}:</span>{' '}
                    <span className="text-zinc-100">{sp.cancion}</span>
                    {sp.tono && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-mono">
                        {sp.tono}
                      </span>
                    )}
                    {sp.notas && (
                      <div className="text-[10px] text-zinc-400 truncate">{sp.notas}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEspeciales((prev) => prev.filter((x) => x.id !== sp.id))}
                    className="p-1 text-zinc-500 hover:text-red-300 transition shrink-0"
                    title="Quitar especial"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* COLUMNA 2: EQUIPO Y ASISTENCIA */}
        <div className="bg-zinc-900/60 border border-white/[0.07] rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
              <Users size={13} /> Músicos & Equipo ({equipo.length})
            </span>
            {equipo.length > 0 && (
              <div className="flex items-center gap-1.5 text-[10px]">
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold">
                  {confirmados} conf.
                </span>
                {pendientes > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-semibold">
                    {pendientes} pend.
                  </span>
                )}
              </div>
            )}
          </div>

          <form onSubmit={agregarMiembro} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              value={eqNombre}
              onChange={(e) => setEqNombre(e.target.value)}
              placeholder="Nombre *"
              className="sm:col-span-6 h-8 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-sky-500"
            />
            <input
              value={eqRol}
              onChange={(e) => setEqRol(e.target.value)}
              placeholder="Instrumento / rol"
              className="sm:col-span-5 h-8 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={!eqNombre.trim()}
              className="sm:col-span-1 h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center transition disabled:opacity-40"
              title="Agregar músico o apoyo"
            >
              <Plus size={14} />
            </button>
          </form>

          {equipo.length === 0 ? (
            <p className="text-[11px] text-zinc-500 py-3 text-center">
              Agrega a tus músicos o equipo de cabina para llevar control de asistencia.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
              {equipo.map((m) => {
                const meta = STATUS_META[m.estado] || STATUS_META.pendiente;
                const Icon = meta.icon;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-950/70 border border-white/[0.06] text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-zinc-100">{m.nombre}</span>
                      <span className="text-zinc-400 text-[11px] ml-1.5">· {m.rol}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleEstadoMiembro(m.id)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition ${meta.cls}`}
                        title="Clic para cambiar estado de asistencia"
                      >
                        <Icon size={10} /> {meta.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEquipo((prev) => prev.filter((x) => x.id !== m.id))}
                        className="p-1 text-zinc-500 hover:text-red-300 transition"
                        title="Quitar del equipo"
                      >
                        <Trash2 size={13} />
                      </button>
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
