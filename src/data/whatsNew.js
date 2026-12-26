// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.5',
  titulo: 'Vision ICLVD v1.0.5',
  subtitulo: 'Mensajería WiFi dedicada, Pads Offline, Escala & Grados, Exportar/Importar Alabanzas, Especiales y Vision Pro',
  puedesHacer: [
    'Abrir la nueva sección dedicada de Mensajería Interna WiFi desde la barra izquierda, con contador de no leídos y notificación flotante en la PC (sin salir en el proyector).',
    'Usar la nueva tabla de Escala Diatónica & Grados (I–VII · Americano y Latino) dentro del editor de alabanzas y exportar/importar alabanzas con acordes (.vision-song.json) 100% offline.',
    'Activar Texturas / Pads de Adoración cálidos en los 12 tonos (C–B) con crossfade suave automático y 100% offline.',
    'Organizar Especiales y confirmaciones del equipo de músicos en Plan de Servicio y copiar la convocatoria lista para WhatsApp en 1 clic.',
    'Configurar tu código de Licencia Vision Pro en Ajustes con el proxy Cloudflare ya integrado y base lista para Traducción en Vivo (/traducir).',
  ],
  correcciones: [
    'Corregido el salto automático al párrafo seleccionado desde la búsqueda FTS5 en Mensajes.',
    'Releases enfocados en Windows y macOS para compilaciones y actualizaciones más rápidas.',
  ],
  tenEnCuenta: [
    'Tus alabanzas propias, correcciones e imágenes locales siguen resguardadas fuera de la carpeta de instalación (userData) al actualizar.',
    'La traducción en vivo (/traducir) y el Copiloto IA Cloud requieren un código de Licencia Vision Pro activo en Ajustes.',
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
