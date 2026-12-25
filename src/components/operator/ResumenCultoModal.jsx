import React, { useMemo, useState } from 'react';
import {
  X, FileDown, Copy, Check, Trash2, Music, BookOpen, ScrollText, Mic, FileText, Sparkles,
} from 'lucide-react';
import { useStore } from '../../store';
import { extractRelevantPoints } from '../../modules/asistente/sermonDetector';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateEs(isoDate) {
  try {
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    const dt = y && m && d ? new Date(y, m - 1, d) : new Date();
    return dt.toLocaleDateString('es-ES', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return isoDate || new Date().toLocaleDateString('es-ES');
  }
}

export default function ResumenCultoModal({ onClose, onNotify }) {
  const {
    planServicio,
    setPlanServicio,
    listaCulto,
    bitacoraCulto,
    setNotasResumenBitacora,
    limpiarBitacora,
  } = useStore();

  const [exporting, setExporting] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState('');

  const handleGenerateAiSummary = async () => {
    setAiError('');
    if (!window.electronAPI?.summarizeSermon) {
      setAiError('El resumen con IA requiere ejecutar Vision ICLVD en la app de escritorio.');
      return;
    }
    let cfg = {};
    try {
      cfg = JSON.parse(localStorage.getItem('iclvd_live_audio_cfg_v1') || '{}') || {};
    } catch {
      cfg = {};
    }
    const apiKey = String(cfg.whisperApiKey || '').trim();
    const geminiApiKey = String(cfg.geminiApiKey || '').trim();
    const openaiApiKey = String(cfg.openaiApiKey || '').trim();
    if (!apiKey && !geminiApiKey && !openaiApiKey) {
      setAiError('Configura al menos una clave API (Groq, Google Gemini u OpenAI) en el Asistente de Audio.');
      return;
    }

    setGeneratingAi(true);
    try {
      const res = await window.electronAPI.summarizeSermon({
        endpoint: cfg.whisperEndpoint || 'https://api.groq.com/openai/v1/audio/transcriptions',
        apiKey,
        geminiApiKey,
        openaiApiKey,
        nombreServicio,
        predicador,
        temaServicio,
        canciones: summary.canciones,
        versiculos: summary.versiculos,
        mensajes: summary.mensajes,
        transcripciones: summary.transcripciones,
        notasActuales: notasResumen,
      });
      if (!res?.ok || !res.summary) {
        setAiError(res?.error || 'No se pudo generar el resumen con IA.');
        return;
      }
      setNotasResumenBitacora(res.summary);
      const provLabel = res.provider === 'gemini' ? 'Google Gemini' : res.provider === 'groq' ? 'Groq' : res.provider === 'openai' ? 'OpenAI' : 'IA';
      onNotify?.(`Resumen generado con ${provLabel}. Puedes revisarlo antes de compartir.`);
    } catch (err) {
      setAiError(err?.message || 'Error generando resumen con IA.');
    } finally {
      setGeneratingAi(false);
    }
  };

  // Agrupa los elementos proyectados + lista de culto en secciones limpias
  const summary = useMemo(() => {
    const eventos = bitacoraCulto?.eventos || [];
    const cancionesMap = new Map();

    for (const ev of eventos) {
      if (ev.tipo === 'alabanza') {
        const key = ev.titulo.toLowerCase();
        if (!cancionesMap.has(key)) {
          cancionesMap.set(key, { titulo: ev.titulo, tono: ev.tono || '', hora: ev.hora });
        }
      }
    }
    // También agrega alabanzas del plan que quizá no se proyectaron todas
    for (const it of listaCulto || []) {
      if (it.tipo === 'alabanza' && it.titulo) {
        const key = it.titulo.toLowerCase();
        if (!cancionesMap.has(key)) {
          cancionesMap.set(key, { titulo: it.titulo, tono: it.tono || '', hora: '' });
        }
      }
    }

    const versiculos = [];
    const seenVerses = new Set();
    for (const ev of eventos) {
      if (ev.tipo === 'biblia') {
        const k = ev.titulo.toLowerCase();
        if (!seenVerses.has(k)) {
          seenVerses.add(k);
          versiculos.push(ev);
        }
      }
    }

    const mensajes = [];
    const seenMsgs = new Set();
    for (const ev of eventos) {
      if (ev.tipo === 'mensaje') {
        const k = `${ev.titulo}-${ev.texto.slice(0, 40)}`;
        if (!seenMsgs.has(k)) {
          seenMsgs.add(k);
          mensajes.push(ev);
        }
      }
    }

    const transcripciones = bitacoraCulto?.transcripciones || [];
    const relevantPoints = extractRelevantPoints(transcripciones, 6);

    return {
      canciones: Array.from(cancionesMap.values()),
      versiculos,
      mensajes,
      transcripciones,
      relevantPoints,
    };
  }, [bitacoraCulto, listaCulto]);

  const fechaFormateada = formatDateEs(bitacoraCulto?.fecha);
  const nombreServicio = planServicio?.nombreServicio || 'Servicio General';
  const predicador = planServicio?.predicador || '';
  const temaServicio = planServicio?.temaServicio || '';
  const notasResumen = bitacoraCulto?.notasResumen || '';

  // Genera texto formateado listo para pegar en el grupo de WhatsApp de la iglesia
  const buildWhatsAppText = () => {
    const lines = [];
    lines.push(`✨ *RESUMEN DEL CULTO — ${nombreServicio.toUpperCase()}*`);
    lines.push(`📅 ${fechaFormateada}`);
    if (predicador) lines.push(`🎙️ *Predicador:* ${predicador}`);
    if (temaServicio) lines.push(`📌 *Tema:* ${temaServicio}`);
    lines.push('');

    if (summary.canciones.length > 0) {
      lines.push(`🎵 *ALABANZAS ENTONADAS (${summary.canciones.length}):*`);
      summary.canciones.forEach((c, i) => {
        lines.push(`${i + 1}. ${c.titulo}${c.tono ? ` _(${c.tono})_` : ''}`);
      });
      lines.push('');
    }

    if (summary.versiculos.length > 0) {
      lines.push(`📖 *LECTURAS BÍBLICAS:*`);
      summary.versiculos.forEach((v) => {
        lines.push(`• *${v.titulo}* — "${v.texto.slice(0, 220)}${v.texto.length > 220 ? '…' : ''}"`);
      });
      lines.push('');
    }

    if (summary.mensajes.length > 0) {
      lines.push(`📜 *CITAS DEL MENSAJE:*`);
      summary.mensajes.forEach((m) => {
        lines.push(`• *${m.titulo}* — "${m.texto.slice(0, 240)}${m.texto.length > 240 ? '…' : ''}"`);
      });
      lines.push('');
    }

    if (summary.relevantPoints.length > 0) {
      lines.push(`✨ *PUNTOS RELEVANTES DE LA PREDICACIÓN:*`);
      summary.relevantPoints.forEach((p) => {
        lines.push(`• ${p.texto}`);
      });
      lines.push('');
    }

    if (notasResumen.trim()) {
      lines.push(`📝 *PUNTOS CLAVE Y NOTAS:*`);
      lines.push(notasResumen.trim());
      lines.push('');
    }

    if (summary.transcripciones.length > 0) {
      lines.push(`🎧 *TRANSCRIPCIÓN DEL CULTO:*`);
      summary.transcripciones.forEach((t) => {
        lines.push(`• [${t.hora}] ${t.texto}`);
      });
      lines.push('');
    }

    lines.push('_Generado automáticamente por Vision ICLVD_');
    return lines.join('\n');
  };

  // Genera HTML limpio y elegante para exportar a PDF A4 mediante Electron printToPDF
  const buildPrintableHtml = () => {
    const cancionesHtml = summary.canciones.length
      ? `<ul>${summary.canciones
          .map(
            (c) =>
              `<li><strong>${escapeHtml(c.titulo)}</strong>${
                c.tono ? ` <span class="badge">${escapeHtml(c.tono)}</span>` : ''
              }${c.hora ? ` <span class="time">${escapeHtml(c.hora)}</span>` : ''}</li>`
          )
          .join('')}</ul>`
      : '<p class="empty">No se registraron alabanzas en esta sesión.</p>';

    const versiculosHtml = summary.versiculos.length
      ? summary.versiculos
          .map(
            (v) => `<div class="quote-box">
              <div class="quote-ref">${escapeHtml(v.titulo)} <span class="time">${escapeHtml(v.hora)}</span></div>
              <div class="quote-text">“${escapeHtml(v.texto)}”</div>
            </div>`
          )
          .join('')
      : '<p class="empty">No se proyectaron versículos bíblicos en esta sesión.</p>';

    const mensajesHtml = summary.mensajes.length
      ? summary.mensajes
          .map(
            (m) => `<div class="quote-box sermon">
              <div class="quote-ref">${escapeHtml(m.titulo)} <span class="time">${escapeHtml(m.hora)}</span></div>
              <div class="quote-text">“${escapeHtml(m.texto)}”</div>
            </div>`
          )
          .join('')
      : '';

    const puntosRelevantesHtml = summary.relevantPoints.length
      ? `<div class="section">
          <h2>Puntos Relevantes de la Predicación</h2>
          <ul>${summary.relevantPoints
            .map(
              (p) =>
                `<li>${escapeHtml(p.texto)}${
                  p.hora ? ` <span class="time">[${escapeHtml(p.hora)}]</span>` : ''
                }</li>`
            )
            .join('')}</ul>
        </div>`
      : '';

    const notasHtml = notasResumen.trim()
      ? `<div class="section">
          <h2>Notas y Puntos Clave del Culto</h2>
          <div class="notes">${escapeHtml(notasResumen).replace(/\n/g, '<br/>')}</div>
        </div>`
      : '';

    const transHtml = summary.transcripciones.length
      ? `<div class="section">
          <h2>Transcripción Capturada en el Culto (${summary.transcripciones.length})</h2>
          <div class="transcript-list">
            ${summary.transcripciones
              .map(
                (t) => `<p><span class="time">[${escapeHtml(t.hora)}]</span> ${escapeHtml(t.texto)}</p>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    const combinedNotasHtml = `${puntosRelevantesHtml}${notasHtml}`;

    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<title>Resumen del Culto - ${escapeHtml(nombreServicio)}</title>
<style>
  @page { margin: 18mm 16mm; }
  body { font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; line-height: 1.5; margin: 0; }
  .header { border-bottom: 3px solid #059669; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
  .brand { font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #059669; font-weight: 800; }
  h1 { margin: 4px 0 2px; font-size: 24px; color: #0f172a; }
  .meta { font-size: 13px; color: #475569; margin-top: 6px; }
  .meta strong { color: #0f172a; }
  .section { margin-bottom: 22px; page-break-inside: avoid; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.1em; color: #059669; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 0 0 10px; }
  ul { margin: 0; padding-left: 20px; }
  li { margin-bottom: 6px; font-size: 13.5px; }
  .badge { display: inline-block; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 999px; font-size: 11px; font-weight: 700; padding: 1px 8px; margin-left: 6px; }
  .time { font-size: 11px; color: #64748b; font-family: monospace; margin-left: 4px; }
  .quote-box { background: #f8fafc; border-left: 3px solid #0284c7; padding: 10px 14px; border-radius: 6px; margin-bottom: 10px; }
  .quote-box.sermon { border-left-color: #d97706; background: #fffbeb; }
  .quote-ref { font-weight: 700; font-size: 13px; color: #0f172a; margin-bottom: 4px; }
  .quote-text { font-size: 13px; color: #334155; font-style: italic; }
  .notes { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; font-size: 13.5px; }
  .transcript-list p { margin: 0 0 6px; font-size: 12.5px; color: #334155; }
  .empty { font-size: 12.5px; color: #94a3b8; font-style: italic; }
  .footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Vision ICLVD · Resumen del Servicio</div>
      <h1>${escapeHtml(nombreServicio)}</h1>
      <div class="meta">
        <span>📅 ${escapeHtml(fechaFormateada)}</span>
        ${predicador ? ` · <strong>Predicador:</strong> ${escapeHtml(predicador)}` : ''}
        ${temaServicio ? `<br/><strong>Tema:</strong> ${escapeHtml(temaServicio)}` : ''}
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Alabanzas Entonadas (${summary.canciones.length})</h2>
    ${cancionesHtml}
  </div>

  <div class="section">
    <h2>Lecturas Bíblicas (${summary.versiculos.length})</h2>
    ${versiculosHtml}
  </div>

  ${mensajesHtml ? `<div class="section"><h2>Citas del Mensaje (${summary.mensajes.length})</h2>${mensajesHtml}</div>` : ''}
  ${combinedNotasHtml}
  ${transHtml}

  <div class="footer">
    <span>Generado con Vision ICLVD</span>
    <span>${escapeHtml(fechaFormateada)}</span>
  </div>
</body>
</html>`;
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(buildWhatsAppText());
      setCopiedWa(true);
      onNotify?.('Resumen copiado en formato WhatsApp. ¡Listo para pegar en el grupo!');
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      onNotify?.('No se pudo copiar al portapapeles.');
    }
  };

  const handleExportPdf = async () => {
    const safeName = `Resumen-${nombreServicio.replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ_-]+/g, '-')}-${bitacoraCulto?.fecha || 'culto'}.pdf`;
    const html = buildPrintableHtml();

    if (window.electronAPI?.exportServicePdf) {
      setExporting(true);
      try {
        const res = await window.electronAPI.exportServicePdf({ html, defaultFilename: safeName });
        if (res?.canceled) return;
        if (res?.error) {
          onNotify?.('Error al generar PDF: ' + res.error);
        } else if (res?.ok) {
          onNotify?.('Resumen PDF guardado correctamente.');
        }
      } finally {
        setExporting(false);
      }
      return;
    }

    // Fallback en modo navegador: ventana de impresión nativa
    const win = window.open('', '_blank', 'width=900,height=700');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#0d121c] border border-white/[0.1] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
              <FileText size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Resumen Automático del Culto</h3>
              <p className="text-[11px] text-zinc-400">
                Registra alabanzas, versículos, citas de mensajes y audio transcrito — listo para descargar en PDF o enviar por WhatsApp.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Contenido editable y vista previa */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
          {/* Datos del servicio */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-zinc-950/60 border border-white/[0.08] rounded-xl p-4">
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Nombre del Culto</span>
              <input
                value={nombreServicio}
                onChange={(e) => setPlanServicio({ nombreServicio: e.target.value })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Predicador</span>
              <input
                value={predicador}
                onChange={(e) => setPlanServicio({ predicador: e.target.value })}
                placeholder="Ej. Pastor Edwin Díaz"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Tema del Mensaje</span>
              <input
                value={temaServicio}
                onChange={(e) => setPlanServicio({ temaServicio: e.target.value })}
                placeholder="Ej. La Fe Perfecta"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
              />
            </label>
          </div>

          {/* Contadores rápidos */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 flex items-center gap-3">
              <Music size={18} className="text-emerald-400" />
              <div>
                <div className="text-lg font-extrabold text-white">{summary.canciones.length}</div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Alabanzas</div>
              </div>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 flex items-center gap-3">
              <BookOpen size={18} className="text-sky-400" />
              <div>
                <div className="text-lg font-extrabold text-white">{summary.versiculos.length}</div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Versículos</div>
              </div>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 flex items-center gap-3">
              <ScrollText size={18} className="text-amber-400" />
              <div>
                <div className="text-lg font-extrabold text-white">{summary.mensajes.length}</div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Citas Mensaje</div>
              </div>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 flex items-center gap-3">
              <Mic size={18} className="text-purple-400" />
              <div>
                <div className="text-lg font-extrabold text-white">{summary.transcripciones.length}</div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">Audio Capturado</div>
              </div>
            </div>
          </div>

          {/* Secciones detalladas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-zinc-950/60 border border-white/[0.07] rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Music size={13} /> Alabanzas Entonadas
              </h4>
              {summary.canciones.length === 0 ? (
                <p className="text-xs text-zinc-500 italic">Aún no se han proyectado alabanzas hoy.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-zinc-200 max-h-40 overflow-y-auto custom-scrollbar">
                  {summary.canciones.map((c, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2 bg-white/[0.02] px-2.5 py-1.5 rounded-lg">
                      <span className="truncate">{idx + 1}. {c.titulo}</span>
                      {c.tono && <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-mono">{c.tono}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-zinc-950/60 border border-white/[0.07] rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                <BookOpen size={13} /> Lecturas Bíblicas y Mensajes
              </h4>
              {summary.versiculos.length === 0 && summary.mensajes.length === 0 ? (
                <p className="text-xs text-zinc-500 italic">Aún no se han proyectado citas bíblicas o mensajes hoy.</p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto custom-scrollbar">
                  {[...summary.versiculos, ...summary.mensajes].map((item) => (
                    <div key={item.id} className="bg-white/[0.02] border border-white/[0.05] rounded-lg p-2">
                      <div className="text-[11px] font-bold text-zinc-200 flex items-center justify-between">
                        <span className="truncate">{item.titulo}</span>
                        <span className="text-[10px] text-zinc-500 font-mono">{item.hora}</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">{item.texto}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Puntos Relevantes extraídos automáticamente de la transcripción */}
          {summary.relevantPoints.length > 0 && (
            <div className="bg-emerald-950/25 border border-emerald-500/25 rounded-xl p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Sparkles size={13} /> Puntos Relevantes Detectados en el Culto ({summary.relevantPoints.length})
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    const block = summary.relevantPoints.map((p) => `• ${p.texto}`).join('\n');
                    const next = notasResumen.trim() ? `${notasResumen.trim()}\n\n${block}` : block;
                    setNotasResumenBitacora(next);
                    onNotify?.('Puntos relevantes agregados a Notas Clave.');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-bold transition"
                >
                  + Pasar a Notas Clave
                </button>
              </div>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc pl-4">
                {summary.relevantPoints.map((p, idx) => (
                  <li key={idx}>
                    {p.texto}{' '}
                    {p.hora && <span className="text-[10px] text-zinc-500 font-mono">[{p.hora}]</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Notas clave editables + Resumen inteligente con IA */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Notas clave / Enseñanza principal (se incluye en el PDF y WhatsApp)
              </label>
              <button
                type="button"
                onClick={handleGenerateAiSummary}
                disabled={generatingAi}
                aria-label="Generar resumen inteligente con IA"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-400/40 text-purple-200 text-xs font-semibold transition disabled:opacity-50"
              >
                <Sparkles size={13} />
                {generatingAi ? 'Generando resumen...' : 'Generar Resumen con IA'}
              </button>
            </div>
            {aiError && (
              <p role="alert" className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                {aiError}
              </p>
            )}
            <textarea
              value={notasResumen}
              onChange={(e) => setNotasResumenBitacora(e.target.value)}
              rows={5}
              placeholder="Escribe aquí los puntos principales o pulsa 'Generar Resumen con IA' para cruzar alabanzas, versículos, mensajes y transcripción..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs text-zinc-100 outline-none focus:border-emerald-500 resize-y"
            />
          </div>

          {/* Extractos de transcripción de audio */}
          {summary.transcripciones.length > 0 && (
            <div className="bg-zinc-950/60 border border-purple-500/20 rounded-xl p-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                <Mic size={13} /> Transcripción capturada por Asistente de Audio ({summary.transcripciones.length})
              </h4>
              <div className="max-h-32 overflow-y-auto custom-scrollbar space-y-1 text-xs text-zinc-300">
                {summary.transcripciones.map((t) => (
                  <p key={t.id}>
                    <span className="text-zinc-500 font-mono mr-1.5">[{t.hora}]</span>
                    {t.texto}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer de acciones */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (window.confirm('¿Deseas reiniciar la bitácora del culto actual para empezar un nuevo servicio en limpio?')) {
                limpiarBitacora();
                onNotify?.('Bitácora del culto reiniciada.');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-xs font-semibold transition"
          >
            <Trash2 size={13} /> Reiniciar bitácora
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-bold transition"
            >
              {copiedWa ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              {copiedWa ? 'Copiado para WhatsApp' : 'Copiar para WhatsApp'}
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/25 disabled:opacity-50"
            >
              <FileDown size={14} />
              {exporting ? 'Generando PDF...' : 'Descargar Resumen en PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
