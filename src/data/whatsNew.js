// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.0',
  titulo: 'Vision ICLVD v1.0.0',
  subtitulo: 'Lectura Continua de Folletos, Persistencia Segura en Actualizaciones y Copiloto IA Offline de Baja Latencia',
  puedesHacer: [
    'Activar el modo alternativo Lectura Continua en cualquier mensaje o folleto para proyectar un desplazamiento vertical suave con Play/Pausa (Espacio), velocidad ajustable e intervención manual (Subir/Bajar, Ir aquí o rueda del mouse).',
    'Actualizar el software con tranquilidad: las alabanzas nuevas, correcciones en himnarios nativos e imágenes locales de cada PC se conservan intactas en la ruta persistente externa y se fusionan con las novedades base.',
    'Usar el Copiloto IA 100% offline con índice local auto-actualizable, perfiles DSP en caliente (Voz sin ruido vs. Alabanza/Mixto) y adaptación automática según el equipo.',
    'Proyectar con escala adaptativa de cabina, estrofas de 2 versos, versículos segmentados y Biblia Bilingüe Palabra × Palabra.',
  ],
  correcciones: [
    'Las correcciones y altas de alabanzas realizadas dentro de himnarios nativos ahora se persisten y prevalecen sobre el catálogo base al actualizar.',
    'La sincronización de imágenes base suma únicamente novedades sin sobrescribir archivos locales ni re-agregar imágenes eliminadas, sin crear respaldos acumulativos.',
  ],
  tenEnCuenta: [
    'Al proyectar cualquier diapositiva, versículo o alabanza en modo normal, Lectura Continua se desactiva automáticamente conservando tu velocidad preferida.',
    'Todos los datos propios del usuario se almacenan fuera de la carpeta de instalación (userData) en modo 100% offline.',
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
