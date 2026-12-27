// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.6',
  titulo: 'Vision ICLVD v1.0.6',
  subtitulo: 'Transcripción IA más limpia, fallback instantáneo ante límite 429 y ayuda rápida para ManyCam',
  puedesHacer: [
    'Recibir sugerencias de Alabanzas, Biblia y Mensajes más limpias gracias al nuevo filtro anti-alucinaciones de Whisper en música y silencio.',
    'Seguir escuchando y transcribiendo sin cortes gracias al salto inmediato a Whisper Local ante errores HTTP 429 de Groq o del proxy.',
    'Copiar en 1 clic la URL local (127.0.0.1) para conectar /stream-overlay en ManyCam u OBS aunque cambie la IP de WiFi.',
    'Copiar en 1 clic el CSS transparente listo para pegar en ManyCam y eliminar el fondo blanco del overlay.',
  ],
  correcciones: [
    'Salto inmediato a Whisper Local ante errores HTTP 429 de Groq o del proxy, sin detener la escucha ni la transcripción durante el culto.',
    'Eliminadas frases inventadas por Whisper durante música o silencio (ej. "gracias por ver el video", "suscríbete al canal", ">> Y").',
  ],
  tenEnCuenta: [
    'Tus alabanzas propias, correcciones e imágenes locales siguen resguardadas fuera de la carpeta de instalación (userData) al actualizar.',
    'En ManyCam, reemplaza el campo "Código CSS" por el CSS transparente que copia el botón de Consola de Servicio para que el fondo no se vea blanco.',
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
