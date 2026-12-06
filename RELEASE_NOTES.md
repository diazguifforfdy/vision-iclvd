## Vision ICLVD v1.8.1 — Corrección en Biblia + Whisper IA Local Integrado, Letras Más Grandes y Pexels & Unsplash

### Corrección en v1.8.1
- **Biblia:** Corregido el error de renderizado (`List is not defined`) al abrir la sección Biblia (faltaba la importación del ícono `List` para el botón `Cap / Vers`), añadiendo además una prueba automática de integridad JSX en toda la aplicación.

### Novedades incluidas de la serie v1.8
- **Whisper IA Local Integrado (Offline · Consola USB / Zoom · Sin claves):**
  - El asistente de audio inicia directamente con **Whisper IA Integrado** dentro de Vision ICLVD, sin errores de red de Web Speech ni necesidad de API Keys, y mejora el piloto automático en estrofas con números romanos (`I`, `II`, `III`, `IV`).
- **Letras Más Grandes y Limpias en Proyector:**
  - En alabanzas se oculta el título superior y la etiqueta superior sobre el canto para maximizar el tamaño de letra (conservando encabezados en **Biblia**, **Mensajes** y **Sermón**).
- **Pexels + Unsplash + Catálogo Limpio (sin Pixabay ni Flickr):**
  - Búsqueda de fotos HD, videos en bucle y mapas bíblicos con palabras separadas por coma (`biblia, luz`).
- **Biblia en 2 Columnas + Cuadrícula Numérica:**
  - **Antiguo Testamento | Nuevo Testamento** lado a lado, cuadrícula rápida de **Capítulos y Versículos** en 2 clics y salto directo escribiendo la cita (`Juan 3:16` + `Enter`).
