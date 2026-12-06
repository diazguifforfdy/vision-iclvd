// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.9.0',
  titulo: 'Vision ICLVD v1.9.0',
  subtitulo: 'Sección Dedicada Copiloto IA, Puntos Relevantes en el Resumen del Culto, Etiqueta Flotante en Alabanzas y Fix en Pexels · Unsplash',
  puedesHacer: [
    'Usar la nueva sección lateral Copiloto IA con las 3 columnas limpias a altura completa (sin tapar Alabanzas, Biblia ni Multimedia) y con control compacto IA en la barra superior.',
    'Elegir la potencia del motor Whisper IA Local (Ligero 39 MB / Preciso 75 MB / Pro 240 MB), con corte inteligente por pausas naturales, corrector fonético bíblico y modo Todo / Alabanza / Predicación / Oración.',
    'Ver la transcripción del culto y los Puntos Relevantes detectados automáticamente dentro de «Resumen» (listos para pasar a Notas Clave, PDF A4 y WhatsApp).',
    'Abrir el buscador Pexels · Unsplash para descargar fotos HD, videos en bucle y mapas bíblicos directo a tus carpetas o usarlos de fondo al instante.',
    'Ver la etiqueta discreta de Estrofa / Coro / Puente flotando en el margen superior del proyector sin reducir en nada el tamaño gigante de las letras.',
  ],
  correcciones: [
    'Corregido el problema por el cual el buscador Pexels · Unsplash no se abría desde Multimedia.',
    'Eliminados los falsos positivos del Copiloto IA durante momentos de oración gracias al detector de oración y selector de etapa del culto.',
  ],
  tenEnCuenta: [
    'El Copiloto IA sigue escuchando en segundo plano aunque cambies entre Alabanzas, Biblia o Fondos.',
    'Si deseas mayor precisión en español con eco de iglesia, selecciona "Preciso (~75 MB)" o "Pro (~240 MB)" en Ajustes IA dentro de Copiloto IA.',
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
