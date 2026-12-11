// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.9.2',
  titulo: 'Vision ICLVD v1.9.2',
  subtitulo: 'Motor de Voz en Vivo Optimizado, Perfiles DSP en Caliente y Adaptación Automática por Equipo',
  puedesHacer: [
    'Detectar citas bíblicas y frases con menor latencia gracias a la captura PCM 16 kHz interactiva, recorte de silencios, traslape de bordes y decodificación rápida en Whisper IA local.',
    'Alternar en caliente entre los perfiles Voz (Sin ruido: filtro vocal 95–7600 Hz + compresor) y Alabanza / Mixto (audio abierto para instrumentos y canto) sin detener manualmente el Copiloto.',
    'Usar Potencia IA en modo Auto · Adaptativo según equipo, que selecciona automáticamente whisper-tiny en PCs básicos y whisper-base en equipos avanzados, mostrando la latencia real (⚡ ms).',
    'Conservar la escala adaptativa de cabina (Auto / 85% / 90% / 95% / 100%), estrofas de 2 versos, versículos segmentados y Biblia Bilingüe Palabra × Palabra.',
  ],
  correcciones: [
    'Eliminada la demora extra de debounce al analizar fragmentos finales transcritos y descartados en 0 ms los silencios o alucinaciones residuales de Whisper.',
    'Pre-calentamiento silencioso del modelo Whisper cuando ya existe en caché local para responder desde la primera frase en modo 100% offline.',
  ],
  tenEnCuenta: [
    'En modo Auto, si el procesador se satura durante el culto, el motor ajusta la ventana y cambia de base a tiny automáticamente para evitar retrasos acumulados.',
    'El Auto-Enfoque y la opción "Ir a vista al detectar" siguen siendo pausables en cualquier momento para respetar el control manual del operador.',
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
