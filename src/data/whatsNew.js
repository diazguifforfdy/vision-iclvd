// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.8',
  titulo: 'Vision ICLVD v1.0.8',
  subtitulo: 'Deepgram Streaming (Tiempo Real), nueva sección Atril / Músicos, Bucle en Mensajes y pulido general',
  puedesHacer: [
    'Usar el nuevo motor Deepgram Streaming (Tiempo Real · tipo Zoom) desde Copiloto IA con transcripción palabra por palabra y respaldo automático a Whisper Local.',
    'Abrir la nueva sección Atril / Músicos en la barra izquierda (sincronizada con Alabanzas sin duplicar letras) con Pads de Adoración, Escala Diatónica, transposición y Metrónomo + Tap Tempo offline.',
    'Exportar tus alabanzas en PDF (para imprimir) o copiar la letra limpia para WhatsApp, además del respaldo en JSON.',
    'Marcar párrafos específicos en Mensajes para reproducirlos en Lectura Continua en bucle real y abrir el nuevo botón TEMA / PUNTOS directo en Biblia.',
  ],
  correcciones: [
    'Al guardar cambios en una alabanza, la vista se actualiza al instante y el editor ya no se cierra al hacer clic afuera.',
    'Corregido el resaltado amarillo por subcadena en Mensajes (ya no marca "en" dentro de "Señor") y el bucle HTTP 429 de Whisper Cloud.',
  ],
  tenEnCuenta: [
    'Para usar Deepgram Streaming, selecciona ese motor en Copiloto IA y pega tu API Key (se guarda solo en tu PC local).',
    'Tus alabanzas propias, correcciones e imágenes locales siguen resguardadas fuera de la carpeta de instalación (userData) al actualizar.',
  ],
};

// Limpia HTML básico (si electron-updater entrega HTML desde GitHub) y extrae secciones y viñetas seguras
export function parseReleaseNotes(rawNotes) {
  if (!rawNotes) return [];

  let text = '';
  if (Array.isArray(rawNotes)) {
    text = rawNotes
      .map((item) => (typeof item === 'string' ? item : (item?.note || '')))
      .filter(Boolean)
      .join('\n\n');
  } else {
    text = String(rawNotes);
  }

  // Convierte etiquetas HTML frecuentes a líneas de texto plano sin inyectar HTML crudo
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<h[1-4][^>]*>/gi, '### ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sections = [];
  let current = { title: 'Novedades de esta versión', items: [] };

  for (const line of lines) {
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      if (current.items.length > 0) sections.push(current);
      current = { title: heading[1].replace(/\*\*/g, '').trim(), items: [] };
      continue;
    }
    const bullet = line.replace(/^[-*•]\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1').trim();
    if (bullet) {
      current.items.push(bullet);
    }
  }
  if (current.items.length > 0) sections.push(current);

  return sections;
}
