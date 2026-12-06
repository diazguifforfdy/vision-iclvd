// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.8.1',
  titulo: 'Vision ICLVD v1.8.1',
  subtitulo: 'Whisper IA Local Integrado (Sin Claves), Letras Más Grandes en Proyector, Pexels & Unsplash y Biblia en 2 Columnas con Cuadrícula Numérica',
  puedesHacer: [
    'Usar el Asistente de Audio con Whisper IA Local Integrado desde el primer clic (sin API keys ni depender de Web Speech) leyendo directo tu consola USB Audio CODEC o Zoom, con seguimiento automático de estrofas mejorado incluso cuando empiezan con I, II, III, IV.',
    'Proyectar alabanzas con letra más grande y limpia: quitamos el título superior y la etiqueta superior en cantos para dar máximo espacio a cada estrofa (manteniendo el título discreto en la barra inferior y conservando encabezados en Biblia, Mensajes y Sermón).',
    'Buscar fondos HD, videos en bucle y mapas bíblicos en Pexels, Unsplash y catálogo libre limpio (StockSnap + Rawpixel), soportando palabras separadas por coma como "biblia, luz".',
    'Navegar la Biblia en 2 columnas paralelas (Antiguo Testamento | Nuevo Testamento), filtrar libros al instante, usar la cuadrícula rápida de Capítulos/Versículos en 2 clics o saltar directo escribiendo "Juan 3:16" + Enter.',
  ],
  correcciones: [
    'Corregido el error de renderizado ("List is not defined") al abrir la pestaña Biblia en v1.8.0.',
    'Corregido el fallo de red de Web Speech en Electron que mostraba la barra de audio activa pero nunca sugería citas ni folletos.',
    'Eliminado Pixabay y los resultados ruidosos de Flickr en la búsqueda multimedia.',
    'Corregida la detección de estrofas con números romanos (I, II, III, IV) en el piloto automático de alabanzas.',
  ],
  tenEnCuenta: [
    'Al activar por primera vez Whisper IA Local Integrado, descarga automáticamente ~39 MB del modelo y queda guardado en el equipo para uso 100% offline.',
    'En Pexels · Unsplash puedes conectar tus claves gratuitas para resultados ilimitados o usar el catálogo libre integrado sin claves.',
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
