/**
 * Configuración central de la Landing Page de Vision ICLVD.
 *
 * Cómo enlazar tu Comunidad, Mini Cursos y Formulario:
 * 1. Reemplaza las cadenas vacías ('') con tus enlaces reales.
 * 2. Guarda y sube el cambio a GitHub (git push): la web se actualiza sola en ~1 minuto.
 */
window.VISION_CONFIG = {
  repoOwner: 'diazguifforfdy',
  repoName: 'vision-iclvd',

  // Versión de respaldo si GitHub API alcanza límite de consultas en la red del visitante
  fallbackRelease: {
    tag: 'v1.0.2',
    name: 'Vision ICLVD v1.0.2 — Fondos Offline, Extracción en Cascada, Persistencia en Mensajes y Remoto WiFi',
    date: '2026-12-17',
    sizeMB: '150.0 MB',
    downloadUrl:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/download/v1.0.2/Vision-ICLVD-Setup-1.0.2.exe',
    winExe:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/download/v1.0.2/Vision-ICLVD-Setup-1.0.2.exe',
    macArmDmg:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/download/v1.0.2/Vision-ICLVD-1.0.2-arm64.dmg',
    macIntelDmg:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/download/v1.0.2/Vision-ICLVD-1.0.2.dmg',
    linuxAppImage:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/download/v1.0.2/Vision-ICLVD-1.0.2.AppImage',
    releaseUrl:
      'https://github.com/diazguifforfdy/vision-iclvd/releases/tag/v1.0.2',
  },

  // === ENLACES DE TU COMUNIDAD Y SOPORTE ===
  // Comunidad oficial de Vision ICLVD en WhatsApp
  communityUrl: 'https://chat.whatsapp.com/Hb0SN4NYKJA4rhl8GTOTOX',
  communityLabel: 'Unirme a la Comunidad en WhatsApp',

  // Opcional: enlace a tu canal o lista de reproducción de YouTube con mini cursos
  // Ejemplo: 'https://www.youtube.com/@VisionICLVD'
  coursesChannelUrl: '',

  // Opcional: enlace a Google Forms o Tally para sugerencias de iglesias
  // Si lo dejas vacío, se usa el formulario integrado en esta misma página.
  feedbackFormUrl: '',

  // Opcional: número de WhatsApp para recibir reportes/sugerencias en formato internacional sin '+' ni espacios
  // Ejemplo Ecuador: '593991234567'
  whatsappSupportNumber: '',

  // Opcional: correo de soporte ministerial
  supportEmail: '',

  // Opcional: enlace a PayPal / ofrenda voluntaria
  donationUrl: '',

  // === MINI CURSOS Y GUÍAS PRÁCTICAS ===
  // Cuando grabes un video en YouTube, pega su URL en `videoEmbedUrl`
  // (formato: 'https://www.youtube.com/embed/ID_DEL_VIDEO') y aparecerá el reproductor automáticamente.
  tutorials: [
    {
      id: 'instalacion-hdmi',
      category: 'Primeros pasos',
      duration: '3 min',
      level: 'Básico',
      title: 'Instalación, SmartScreen y Pantalla Extendida (HDMI)',
      summary:
        'Aprende a instalar Vision ICLVD en Windows 10/11, configurar el proyector como pantalla secundaria y lanzar tu primera proyección en vivo.',
      videoEmbedUrl: '',
      steps: [
        'Descarga el instalador oficial desde el botón superior y ejecútalo con doble clic.',
        'Si Windows muestra la ventana azul «Windows protegió su PC», haz clic en «Más información» y luego en «Ejecutar de todas formas».',
        'Conecta el cable HDMI del proyector antes de abrir el programa y presiona las teclas Windows + P → elige «Extender».',
        'Abre Vision ICLVD y haz clic en el botón «Proyector» en la barra superior: la ventana de proyección se ubicará automáticamente en la pantalla del auditorio.',
      ],
    },
    {
      id: 'mensajes-biblia',
      category: 'Palabra y Mensajes',
      duration: '2 min',
      level: 'Básico',
      title: 'Búsqueda instantánea en 1.183 Mensajes y Biblia Bilingüe',
      summary:
        'Encuentra cualquier cita bíblica o párrafo de los 1.183 mensajes únicos en milisegundos sin conexión a Internet y proyéctalo con estilo limpio.',
      videoEmbedUrl: '',
      steps: [
        'Abre la pestaña «Biblia» para buscar por libro, capítulo y versículo (ejemplo: Juan 3:16) o por palabras clave.',
        'Cambia a la pestaña «Mensajes» y escribe cualquier frase exacta o tema en el buscador FTS5: los resultados aparecen al instante sobre los ~178.000 párrafos locales.',
        'Haz clic en el versículo o párrafo deseado para enviarlo a la pantalla del proyector o agrégalo a la Lista de Culto para tenerlo preparado.',
      ],
    },
    {
      id: 'ecosistema-wifi',
      category: 'Red Local WiFi',
      duration: '4 min',
      level: 'Intermedio',
      title: 'Control Remoto, Atril de Músicos y Portal del Pastor por WiFi',
      summary:
        'Conecta celulares, tablets y la laptop del pastor en la misma red WiFi de la iglesia sin instalar ninguna aplicación adicional.',
      videoEmbedUrl: '',
      steps: [
        'Haz clic en «WiFi / Remoto» en la barra superior de Vision ICLVD y activa el servidor local (acepta el permiso del Firewall de Windows en Red Privada la primera vez).',
        'Escanea el código QR correspondiente desde el navegador de cualquier celular o tablet conectada al mismo WiFi.',
        'Para músicos: abre el QR de «Atril / Monitor» y toca el botón de Pantalla Completa para ver letras gigantes con acordes sin que se apague la pantalla.',
        'Para el predicador: comparte el QR del «Portal del Pastor» (/pastor) para que busque versículos o citas de mensajes y los envíe directo a la Lista de Culto en cabina.',
      ],
    },
    {
      id: 'multimedia-resumen',
      category: 'Producción',
      duration: '3 min',
      level: 'Intermedio',
      title: 'Fondos Smart Blur, Videos en Bucle y Resumen PDF del Culto',
      summary:
        'Elimina los bordes negros en fotos verticales, usa fondos animados en bucle y genera el resumen automático del servicio listo para WhatsApp.',
      videoEmbedUrl: '',
      steps: [
        'En la sección «Multimedia», arrastra y suelta tus fotos o videos (.mp4 / .webm) directamente desde tu computadora, o usa «Explorar Fondos Online HD».',
        'Activa el modo «Smart Blur Fill» o «Cubrir 16:9» para que cualquier imagen llene la pantalla con nitidez y sin franjas negras.',
        'Usa el ícono de chincheta para «Fijar Fondo Predeterminado» y mantener la misma estética durante todo el servicio.',
        'Al finalizar el culto, abre «Resumen PDF» en la barra superior para exportar el reporte en PDF A4 o copiar el resumen formateado para el grupo de WhatsApp de la iglesia.',
      ],
    },
  ],
};
