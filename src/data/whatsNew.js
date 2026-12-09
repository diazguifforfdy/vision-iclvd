// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.9.1',
  titulo: 'Vision ICLVD v1.9.1',
  subtitulo: 'Escala Adaptativa de Cabina, Estrofas de 2 Versos, Versículos Segmentados, Bilingüe Palabra × Palabra y Copiloto IA de Baja Latencia',
  puedesHacer: [
    'Ajustar la escala de la interfaz de cabina en Ajustes (Auto / 85% / 90% / 95% / 100%) para adaptarse a cualquier resolución o escalado de Windows sin afectar el proyector.',
    'Proyectar alabanzas largas divididas automáticamente en bloques legibles de 2 versos y segmentar versículos bíblicos largos en párrafos cortos ordenados (1/2, 2/2...).',
    'Activar en Biblia Bilingüe el modo Palabra × Palabra (ES arriba / EN debajo en mayúsculas con tipografía diferenciada).',
    'Usar el Copiloto IA con baja latencia (PCM 16 kHz directo), perfiles claros (Voz con supresión de ruido vs. Alabanza/Mixto), Auto-Enfoque con botones Sig. vers. / Abrir Párrafo y Temas Conectados (Biblia ↔ Folletos).',
  ],
  correcciones: [
    'Eliminado el campo redundante de filtro de libros en la vista de Biblia, dejando la búsqueda general limpia.',
    'Corregida la navegación directa desde Copiloto IA hacia versículos exactos y párrafos de folletos.',
  ],
  tenEnCuenta: [
    'El Auto-Enfoque y la opción "Ir a vista al detectar" del Copiloto IA pueden pausarse o activarse en cualquier momento para respetar el control manual del operador.',
    'La división de estrofas, segmentación de versículos y modo bilingüe actúan en la capa de presentación sin alterar los textos originales.',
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
