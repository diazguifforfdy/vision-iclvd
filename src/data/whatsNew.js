// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.7',
  titulo: 'Vision ICLVD v1.0.7',
  subtitulo: 'Transcripción Cloud fluida (8–12 s) y endurecimiento de seguridad, audio y UI en módulos v1.0.5',
  puedesHacer: [
    'Transcribir oraciones completas de forma más fluida con Whisper Cloud (ventanas de 8–12 s) evitando errores HTTP 429 en Groq.',
    'Usar los Pads de Adoración con limitador integrado para evitar saturación (clipping) al cambiar de tono rápidamente.',
    'Agregar notas opcionales directamente en cada Especial dentro de Plan de Servicio y ver el estado de licencia Pro actualizado al instante.',
    'Recibir traducciones en vivo más estables en /traducir con cambio inmediato de idioma y reconexión progresiva.',
  ],
  correcciones: [
    'Endurecimiento del proxy Cloudflare (lista blanca en targetLang, validación real de tamaño de audio, CORS y hash SHA-256).',
    'Prevención de doble envío y auto-scroll inteligente en Mensajería Interna WiFi (ChatIntercomView).',
  ],
  tenEnCuenta: [
    'Tus alabanzas propias, correcciones e imágenes locales siguen resguardadas fuera de la carpeta de instalación (userData) al actualizar.',
    'Si deseas actualizar también tu proxy Cloudflare en producción, vuelve a ejecutar "npx wrangler deploy" en cloud/ai-proxy.',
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
