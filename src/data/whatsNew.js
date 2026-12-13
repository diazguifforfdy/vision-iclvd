// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.9.3',
  titulo: 'Vision ICLVD v1.9.3',
  subtitulo: 'Índice Local Normalizado y Auto-Actualizable para Copiloto IA (Biblia, Alabanzas, Folletos y Vocabulario)',
  puedesHacer: [
    'Consultar citas bíblicas, lectura en vivo, alabanzas y títulos/códigos de folletos en < 1 ms gracias al índice local normalizado en memoria sin duplicar las fuentes de verdad.',
    'Editar, agregar o importar alabanzas y bases de folletos (mensajes.db) mientras el índice del Copiloto se sincroniza automáticamente en segundo plano sin congelar equipos básicos.',
    'Aprovechar el vocabulario doctrinal y bíblico indexado para corregir automáticamente distorsiones fonéticas frecuentes del reconocimiento de voz y mejorar la detección de temas.',
    'Ver el estado de sincronización del índice local (versículos, cantos, folletos y términos) dentro de Ajustes IA en modo 100% offline.',
  ],
  correcciones: [
    'Caché LRU de consultas FTS5 sobre mensajes.db que se invalida automáticamente al recargar o importar una nueva base de datos.',
    'El Copiloto IA siempre consulta el catálogo completo de alabanzas aunque haya un himnario específico filtrado en cabina.',
  ],
  tenEnCuenta: [
    'El índice se construye en segundo plano al iniciar y solo regenera las secciones cuya huella cambie, manteniendo bajo consumo de memoria en equipos básicos.',
    'Todas las consultas del índice funcionan 100% offline sin reentrenar modelos de IA.',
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
