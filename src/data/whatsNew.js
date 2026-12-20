// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.3',
  titulo: 'Vision ICLVD v1.0.3',
  subtitulo: 'Fondos Offline y Bucle MP4, Extracción en Cascada de Alabanzas, Persistencia en Mensajes y Mejoras en Remoto WiFi',
  puedesHacer: [
    'Lectura Continua con A−/A+ (80–160%) persistente, mejor interlineado/contraste y pausa suave al mover manualmente.',
    'Abrir un resultado de búsqueda en Mensajes y saltar al párrafo exacto resaltado.',
    'Control remoto en segundo plano (no cambia la pestaña de la PC) y remoto en 2 columnas en pantallas grandes.',
    'Calendario mensual de cultos en Plan de Servicio con historial por día, edición y clonación.',
    'Detector de voz en modo pasivo (convive con Zoom/ManyCam), avisos de saturación/silencio y Auto-Culto sobre todo el himnario.',
    'Priorizar fondos locales, videos MP4 en bucle continuo sin audio y Ambientes Dinámicos 100% offline, con salida rápida ante Error 153 de YouTube sin bloquear la vista previa.',
    'Extraer letras en Nueva Alabanza mediante cascada automática (subtítulos CC → descripción limpia → búsqueda por título) o transcribir audio local en segundo plano con separación vocal opcional sin borrar texto previo.',
    'Cambiar de pestaña y regresar a Mensajes conservando intactos el folleto abierto, filtros, párrafo En Vivo y posición exacta de scroll, con botón rápido para ir al párrafo activo.',
    'Buscar alabanzas y citas bíblicas directamente desde el Control Remoto WiFi, ver claramente qué está En Vivo y qué Siguiente tanto en Remoto como en el Portal del Pastor (/pastor), y usar nuevos atajos de Chat Interno.',
  ],
  correcciones: [
    'Detección bíblica automática del Copiloto IA optimizada exclusivamente para Español (Solo ES) con protección de 12 s para no pisar cambios manuales recientes.',
    'Interfaz de Biblia más limpia y discreta (sin selectores duplicados de capítulo/versículo) y corrección de créditos en Acerca de (Guiffor Diaz).',
  ],
  tenEnCuenta: [
    'Si un video de YouTube restringe su inserción (Error 153), usa los botones directos para abrirlo en el navegador externo o activar un Ambiente Dinámico local.',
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
