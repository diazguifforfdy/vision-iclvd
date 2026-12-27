import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare, Send, Wifi, Users, Music, BookOpen, Trash2, CheckCheck,
} from 'lucide-react';

const QUICK_CUES = {
  todos: [
    'Listos para iniciar el culto',
    '1 minuto para entrar',
    'Todo bien en cabina',
    'Atentos al cambio de escena',
  ],
  musicos: [
    'Subir 1 tono',
    'Pasar a adoración suave',
    'Repetimos el coro una vez más',
    'Cambio de alabanza en lista',
  ],
  pastor: [
    'Quedan 10 minutos',
    'Quedan 5 minutos',
    'Versículo listo en pantalla',
    'Micrófono listo',
  ],
};

export const CHAT_CHANNEL_LABELS = {
  todos: { label: 'Todos', color: 'emerald', icon: Users },
  musicos: { label: 'Músicos', color: 'amber', icon: Music },
  pastor: { label: 'Pastor', color: 'sky', icon: BookOpen },
};

export default function ChatIntercomView({
  messages = [],
  onSendMessage,
  onClearChat,
  remoteActive = false,
  onOpenRemoteSettings,
}) {
  const [chatChannel, setChatChannel] = useState('todos');
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const listRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (nearBottom) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, chatChannel]);

  const enviar = async (customText) => {
    if (sending) return;
    const text = String(customText !== undefined ? customText : chatInput).trim();
    if (!text) return;
    setSending(true);
    setSendError('');
    try {
      await onSendMessage?.({ channel: chatChannel, text });
      if (customText === undefined) setChatInput('');
    } catch (err) {
      setSendError(err?.message || 'No se pudo enviar el mensaje. Verifica el WiFi.');
    } finally {
      setSending(false);
    }
  };

  const mensajesVisibles = messages.filter(
    (m) =>
      chatChannel === 'todos' ||
      m.channel === chatChannel ||
      m.channel === 'todos' ||
      m.channel === 'cabina'
  );

  return (
    <div className="h-full flex flex-col bg-zinc-900/60 border border-emerald-500/20 rounded-2xl overflow-hidden">
      {/* Encabezado */}
      <div className="px-5 py-3.5 border-b border-white/[0.08] bg-emerald-500/[0.06] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-emerald-200 flex items-center gap-2">
            <MessageSquare size={16} className="text-emerald-400 shrink-0" />
            <span>Mensajería Interna en Vivo (Intercom WiFi)</span>
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Conversación privada entre Cabina, Músicos y Pastor. Nunca aparece en el proyector.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              remoteActive
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
            }`}
          >
            <Wifi size={12} />
            {remoteActive ? 'WiFi activo' : 'WiFi apagado'}
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-red-300 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-red-500/10 border border-white/[0.06] transition"
              title="Limpiar historial del chat del servicio"
            >
              <Trash2 size={12} /> Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Aviso si el servidor LAN WiFi está apagado */}
      {!remoteActive && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/25 flex items-center justify-between gap-3 text-xs text-amber-200 shrink-0">
          <span className="flex items-center gap-2">
            <Wifi size={14} className="shrink-0" />
            Activa el servidor WiFi para recibir y enviar mensajes a celulares, Atril y Portal del Pastor.
          </span>
          {onOpenRemoteSettings && (
            <button
              type="button"
              onClick={onOpenRemoteSettings}
              className="px-3 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 font-bold text-amber-100 transition shrink-0"
            >
              Activar WiFi
            </button>
          )}
        </div>
      )}

      {/* Selector de canales */}
      <div role="tablist" aria-label="Canales de mensajería" className="grid grid-cols-3 gap-2 p-3 border-b border-white/[0.06] bg-zinc-950/50 shrink-0">
        {Object.entries(CHAT_CHANNEL_LABELS).map(([id, meta]) => {
          const Icon = meta.icon;
          const active = chatChannel === id;
          const count = messages.filter(
            (m) => id === 'todos' || m.channel === id || m.channel === 'todos' || m.channel === 'cabina'
          ).length;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setChatChannel(id)}
              className={`inline-flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/30'
                  : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800 border border-white/[0.05]'
              }`}
            >
              <Icon size={14} />
              <span>{meta.label}</span>
              {count > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    active ? 'bg-black/25 text-white' : 'bg-white/[0.08] text-zinc-300'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Atajos rápidos */}
      <div className="px-4 py-2.5 border-b border-white/[0.06] flex flex-wrap gap-1.5 shrink-0 bg-zinc-950/30">
        {(QUICK_CUES[chatChannel] || QUICK_CUES.todos).map((cue) => (
          <button
            key={cue}
            type="button"
            onClick={() => enviar(cue)}
            className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-emerald-500/20 border border-white/[0.08] hover:border-emerald-500/40 text-[11px] text-zinc-300 hover:text-emerald-200 transition"
          >
            {cue}
          </button>
        ))}
      </div>

      {/* Historial de mensajes */}
      <div ref={listRef} role="log" aria-live="polite" className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
        {mensajesVisibles.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 px-6">
            <MessageSquare size={32} className="opacity-25 mb-3" />
            <p className="text-sm font-semibold text-zinc-300">Sin mensajes en este canal</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-md">
              Escribe un mensaje abajo o usa los botones rápidos para comunicarte con músicos, director o pastor. Cuando alguien responda, recibirás una notificación flotante en pantalla aunque estés en otra pestaña.
            </p>
          </div>
        ) : (
          mensajesVisibles.map((m) => {
            const isBooth = m.fromRole === 'cabina';
            const chTag = CHAT_CHANNEL_LABELS[m.channel]?.label || 'Todos';
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isBooth ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1 ${
                    isBooth
                      ? 'bg-emerald-600/25 border border-emerald-500/35 text-emerald-50'
                      : 'bg-zinc-800/90 border border-white/[0.08] text-zinc-100'
                  }`}
                >
                  <div className="flex items-center gap-2 text-[10px] opacity-75">
                    <span className="font-bold">{m.from || (isBooth ? 'Cabina' : 'Equipo')}</span>
                    <span className="px-1.5 py-0.5 rounded bg-black/30 uppercase tracking-wide">
                      {chTag}
                    </span>
                    <span className="ml-auto font-mono flex items-center gap-1">
                      {m.hora}
                      {isBooth && <CheckCheck size={11} className="text-emerald-300" />}
                    </span>
                  </div>
                  <div className="leading-relaxed break-words text-[13px]">{m.text}</div>
                </div>
              </div>
            );
          })
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Campo de envío */}
      {sendError && (
        <div role="alert" className="px-4 py-1.5 bg-red-500/10 border-t border-red-500/25 text-[11px] text-red-300 shrink-0">
          {sendError}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
        className="p-3 border-t border-white/[0.08] bg-zinc-950/60 flex gap-2 shrink-0"
      >
        <input
          value={chatInput}
          maxLength={360}
          aria-label="Mensaje interno para el equipo"
          onChange={(e) => setChatInput(e.target.value)}
          placeholder={`Escribe un mensaje para ${CHAT_CHANNEL_LABELS[chatChannel]?.label || 'Todos'}...`}
          className="flex-1 h-10 bg-zinc-900 border border-zinc-700 rounded-xl px-3.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={!chatInput.trim() || sending}
          className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-40"
        >
          <Send size={14} /> {sending ? 'Enviando...' : 'Enviar'}
        </button>
      </form>
    </div>
  );
}
