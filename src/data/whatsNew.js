// Novedades integradas en la app ("Qué hay de nuevo") y parser seguro de Release Notes de GitHub.

export const CURRENT_RELEASE_INFO = {
  version: '1.0.4',
  titulo: 'Vision ICLVD v1.0.4',
  subtitulo: 'Seguridad, Estabilidad, Modularización e IA Híbrida Multi-Proveedor',
  puedesHacer: [
    'PIN obligatorio en todos los endpoints /api/* del servidor remoto LAN con bloqueo automático tras 5 intentos fallidos (429) y CORS restringido al mismo origen.',
    'Streaming real en imágenes y descargas de video (sin cargar 150 MB en RAM), caché en memoria de UIs remotas y log persistente en userData/logs/error.log.',
    'Zoom habilitado en móviles, confirmación de doble toque en Blackout, cierre de modales con Escape y mejoras de accesibilidad (ARIA, :focus-visible, prefers-reduced-motion).',
    'Cola FIFO en Whisper Local con fallback automático Cloud → Local, enrutador multi-proveedor (Google Gemini / Groq / OpenAI), botón Generar Resumen con IA y proxy Cloudflare Worker.',
  ],
  correcciones: [
    'Endurecimiento de ventanas Electron (setWindowOpenHandler, will-navigate), protección SSRF y límite real de bytes en descargas online.',
    'Arquitectura modular en electron/ipc/ y remote-common.js, e instalador más limpio sin duplicar assets/images ni assets/songs.',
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
