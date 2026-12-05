// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.7.0',
  titulo: 'Vision ICLVD v1.7.0',
  subtitulo: 'Audio Pro (USB/Zoom + Lectura Bíblica en Vivo + BM25), Grabación Continua sin Cortes, Multimedia Espiritual, Lista Drag & Drop y Editor de Letras Mejorado',
  puedesHacer: [
    'Usar el Asistente de Audio Pro con resultados en tiempo real, detección de lectura bíblica en vivo (detecta el versículo aunque el pastor no diga la cita), citas de folletos ordenadas por relevancia real (BM25) con párrafo completo y preset 1-clic para Whisper / Groq directo desde tu consola USB o Zoom.',
    'Navegar libremente entre Alabanzas, Biblia, Mensajes o Multimedia mientras grabas el culto: la grabadora ahora es global, nunca se corta y te muestra un control rápido 🔴 en la barra superior para dividir Alabanzas, Predicación u Oración.',
    'Reordenar la Lista de Culto y el Plan de Servicio arrastrando con el mouse (⋮⋮) o con Alt + ↑/↓, y ampliarla a altura completa con el botón ⤢ sin doble scroll.',
    'Buscar en Multimedia Fondos y Videos en Bucle 100% espirituales y reverentes (diccionario espiritual, filtro anti-ruido y colección curada de cielos, estrellas y amaneceres).',
    'Agregar o editar alabanzas entrando directo a «Editar Letra / Texto» y ver las etiquetas de Estrofa / Coro / Puente separadas en una insignia pequeña y elegante tanto en cabina como en el proyector.',
  ],
  correcciones: [
    'Corregido el fallo donde Web Speech se quedaba congelado en resultados parciales e ignoraba la consola USB / Zoom (ahora avisa y ofrece cambio directo a Whisper).',
    'Corregidos los resultados desordenados en folletos de 1947 al usar el asistente de audio (ahora ordena por relevancia estadística BM25).',
    'Corregido el corte de grabación al salir de la pestaña Consola de Servicio.',
    'Corregidos los encabezados ESTROFA:/CORO: que quedaban dentro del texto gigante en canciones guardadas.',
  ],
  tenEnCuenta: [
    'Si conectas consola por USB (ej. USB Audio CODEC) o audio de Zoom, selecciona Whisper (Groq gratuito o Whisper Local) para capturar exactamente esa entrada.',
    'La Lista de Culto resalta automáticamente en verde el canto o cita que está En Pantalla.',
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
