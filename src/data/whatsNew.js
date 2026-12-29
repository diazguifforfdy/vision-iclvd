// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.10',
  titulo: 'Vision ICLVD v1.0.10',
  subtitulo: 'Nuevo modo Visión Grey dedicado al estudio y preparación de sermones del Pastor',
  puedesHacer: [
    'Activar Visión Grey desde el botón inferior Grey / Cabina en la barra izquierda para tener una interfaz limpia enfocada solo en Biblia, Mensajes (William Branham + Oscar Galdona), Orden del Sermón y Chat con Cabina.',
    'Exportar tu estudio o lista de predicación como archivo .vision-culto.json con el botón Enviar / Exp. y compartirlo por WhatsApp o USB.',
    'Importar el archivo en Cabina con el botón Imp. para cargar al instante las citas bíblicas y párrafos preparados por el Pastor.',
    'Volver a modo Cabina en 1 clic cuando necesites el proyector, himnarios, Atril, multimedia o Copiloto IA.',
  ],
  correcciones: [
    'La Vista Previa del proyector y los botones técnicos (Blackout, IA, Multimedia) se ocultan automáticamente en Visión Grey para ofrecer más espacio de lectura.',
    'Mismo código y misma base de datos para ambos modos: cualquier mejora se refleja automáticamente en Cabina y en Visión Grey.',
  ],
  tenEnCuenta: [
    'El modo seleccionado (Grey o Cabina) se recuerda automáticamente al volver a abrir la aplicación.',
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
