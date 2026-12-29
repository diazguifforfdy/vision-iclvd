// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.9',
  titulo: 'Vision ICLVD v1.0.9',
  subtitulo: 'Nueva colección separada de Oscar Galdona (81 sermones · 14,136 párrafos) en Mensajes',
  puedesHacer: [
    'Alternar en Mensajes entre William Branham y Oscar Galdona con los nuevos botones superiores, manteniendo ambas colecciones completamente separadas.',
    'Buscar por título y contenido en los 81 sermones de Oscar Galdona (reordenados correctamente desde sus folletos de impresión) con resaltado automático.',
    'Filtrar dinámicamente por año, saltar directo al párrafo exacto, proyectar en vivo, añadir a la Lista de Culto y usar Lectura Continua.',
    'Seguir disfrutando de un arranque rápido gracias a la carga diferida (lazy chunk) de la nueva colección.',
  ],
  correcciones: [
    'Excluidos los 2 PDFs escaneados sin texto para evitar entradas vacías en el listado.',
    'División inteligente de párrafos extensos en bloques cómodos para lectura y proyección.',
  ],
  tenEnCuenta: [
    'Las bases de William Branham (SQLite FTS5) y Oscar Galdona funcionan por separado y no se mezclan en búsquedas ni listas.',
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
