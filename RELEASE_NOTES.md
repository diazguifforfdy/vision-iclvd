## Vision ICLVD v1.0.10 — Nuevo Modo Visión Grey (Pastor / Estudio)

- **Visión Grey (Modo dedicado al Pastor):**
  - Nuevo interruptor **`Grey` / `Cabina`** en la parte inferior de la barra lateral izquierda (persistido en `localStorage`).
  - Al activar **`Visión Grey`**, se ocultan las herramientas técnicas (*Canciones*, *Media*, *Plan*, *Atril*, *Alertas*, *Copiloto IA*, *Blackout* y *Vista Previa*) dejando una interfaz limpia y enfocada en **Biblia**, **Mensajes** (*William Branham* + *Oscar Galdona*), **Orden del Sermón** y **Chat con Cabina**.
- **Exportar / Importar Sermón (`.vision-culto.json`):**
  - Nuevos botones **`Enviar` / `Exp.`** e **`Imp.`** en el panel derecho para preparar el estudio desde casa, enviarlo por WhatsApp o USB y cargarlo en Cabina en 1 clic.

---

## Vision ICLVD v1.0.9 — Nueva Colección Separada: Oscar Galdona (81 Sermones)

- **Mensajes / Folletos — Oscar Galdona (colección independiente):**
  - Nuevo selector superior **`William Branham`** | **`Oscar Galdona`** dentro de la sección de Mensajes para mantener ambas bibliotecas completamente separadas.
  - **81 sermones completos** y **14,136 párrafos limpios**, extraídos y reordenados automáticamente desde sus folletos de impresión (2-en-1).
  - Mismas herramientas que los demás folletos: búsqueda instantánea por título y contenido con resaltado `[[...]]`, filtro dinámico por año, salto automático al párrafo exacto, proyección, Lista de Culto y Lectura Continua.
  - Carga diferida en chunk independiente para no afectar el tiempo de inicio de Vision ICLVD.
  - Excluidos 2 PDFs escaneados sin texto (`DADLE VOSOTROS DE COMER.pdf` y `TESTIMONIO DE UNA MONJA_.pdf`).

---

## Vision ICLVD v1.0.8 — Deepgram Streaming (Tiempo Real), Atril / Músicos, Bucle en Mensajes y Pulido General

- **IA en Vivo — Deepgram Streaming (estilo Zoom):**
  - Nuevo motor **`Deepgram Streaming (Tiempo Real · tipo Zoom)`** por WebSocket PCM16 `16 kHz` con puntuación automática, texto provisional en vivo, `KeepAlive` cada `8 s` y respaldo automático a **Whisper Local**.
  - Corregido el bucle de peticiones `HTTP 429` cuando se activaba el fallback de Whisper Cloud a Local, y añadido el argumento de chunks correcto en `resampleTo16k([input], ...)`.
- **Nueva sección `Atril / Músicos` (sin duplicar canciones):**
  - Conectada directamente a la biblioteca de **Alabanzas** (cualquier cambio de acordes/tono se sincroniza al instante con la proyección).
  - Incluye **Transposición (`−1 / 0 / +1`)**, notación **`C D E` / `Do Re`**, **Escala Diatónica (`I–VII`)**, **Pads de Adoración** (movidos desde Avisos) y **Metrónomo + Tap Tempo 100% offline**.
- **Alabanzas & Proyector:**
  - Al pulsar **`Guardar cambios`**, la alabanza seleccionada se actualiza al instante sin tener que cambiar a otra y volver.
  - `Editar Alabanza` ya **no se cierra** al hacer clic fuera (solo con **`✕`** o **`Cancelar`**).
  - Nuevos botones de exportación: **PDF** (imprimir), **WhatsApp** (letra limpia preservando `[Coro]`/`[Bis]`) y **JSON**.
  - Ajuste automático de tamaño de letra optimizado para aprovechar mejor la pantalla sin desbordar.
- **Mensajes, Biblia y Avisos:**
  - Resaltado amarillo limitado a **palabra completa** (adiós `"en"` dentro de *"Señor"*) y limpieza automática al vaciar el buscador.
  - **Lectura Continua en Bucle real** para párrafos seleccionados (checkboxes por párrafo + título discreto del folleto activo).
  - **`Avisos & Pre-Culto`** más limpio (sin cronómetro duplicado ni tarjeta redundante de chat) y **`TEMA / PUNTOS`** movido como modal dedicado dentro de **Biblia**.

---

## Vision ICLVD v1.0.7 — Transcripción Cloud Fluida (8–12 s) y Auditoría de Seguridad/Estabilidad

- **IA en Vivo (Whisper Cloud / Groq):**
  - Ventanas de envío ajustadas a **8 s – 12 s** para transcribir oraciones completas de forma más fluida y evitar errores **`HTTP 429`** por exceso de peticiones por minuto en Groq.
- **Seguridad del Proxy Cloud (`cloud/ai-proxy/worker.js`):**
  - Lista blanca estricta en `targetLang`, validación real de `file.size`, soporte CORS/`OPTIONS`, conteo de bytes UTF-8, `clientId` por hash SHA-256 y mejor manejo de errores.
- **Estabilidad y UI/UX en módulos nuevos:**
  - **`traducir-ui.html`:** polling no solapado con timeout y backoff, re-render inmediato al cambiar idioma, `localStorage` seguro y mejoras móviles/ARIA.
  - **`WorshipPadPlayer`:** limitador (`DynamicsCompressorNode`) contra clipping en cambios rápidos de tono y limpieza completa de nodos/timers Web Audio.
  - **`ChatIntercomView` & `WorshipSyncPanel`:** prevención de doble envío, auto-scroll inteligente, sincronización de licencia Pro en vivo y campo de notas en Especiales.
  - **`proLicense.js`:** override opcional de URL de proxy vía variable de entorno.

---

## Vision ICLVD v1.0.6 — Transcripción IA más limpia, fallback instantáneo 429 y ayuda ManyCam

- **Asistente IA en Vivo (Alabanzas / Biblia / Mensajes):**
  - Nuevo **filtro anti-alucinaciones** de Whisper (`cleanWhisperHallucinations`) que elimina frases inventadas durante música o silencio (*"gracias por ver el video"*, *"suscríbete al canal"*, *"música"*, `>> Y`, `[Música]`), mejorando la precisión de las sugerencias en vivo.
  - **Salto inmediato a Whisper Local ante `HTTP 429`:** si Groq o el proxy alcanzan el límite por minuto durante la alabanza o predicación, el sistema cambia al instante al modo offline sin esperar un segundo fallo ni interrumpir el culto.
- **Stream Overlay (ManyCam / OBS):**
  - Nuevos botones rápidos en **Consola de Servicio** para copiar la **URL local (`127.0.0.1`)** y el **CSS transparente** listo para pegar en ManyCam.

---

## Vision ICLVD v1.0.5 — Mensajería WiFi, Pads Offline, Escala & Grados, Especiales y Vision Pro

- **Mensajes (FTS5):**
  - Corregido el salto automático (`scrollIntoView`) al párrafo exacto seleccionado desde la búsqueda.
- **Mensajería Interna WiFi:**
  - Nueva sección dedicada en la barra lateral izquierda (`ChatIntercomView`) con canales `Todos`, `Músicos` y `Pastor`, contador de no leídos y notificación flotante (toast) en el monitor del operador.
- **Alabanzas & Música:**
  - **Tabla de Escala Diatónica & Grados (`I–VII`)** en cifrado americano y latino dentro de `Editar Alabanza & Acordes`.
  - **Exportar / Importar alabanzas con acordes** en formato portable `.vision-song.json` (100% offline para compartir por WhatsApp o USB).
  - **Texturas · Pads de Adoración** en los 12 tonos (`C`–`B`) con crossfade suave automático (Web Audio API, 100% offline).
- **Plan de Servicio:**
  - Nuevo panel desplegable **Especiales & Equipo** con confirmaciones (`Pendiente` / `Confirmado` / `No puede`) y botón **Copiar para WhatsApp**.
- **Vision Pro & Traducción en Vivo:**
  - Tarjeta **Licencia Vision Pro** en Ajustes con el proxy Cloudflare Worker preconfigurado automáticamente.
  - Nuevo endpoint `POST /api/ai/translate` y visor móvil `/traducir` listos para traducción en vivo.
- **CI/CD:**
  - Releases enfocados exclusivamente en **Windows (`.exe`)** y **macOS (`.dmg`)**.

---

## Vision ICLVD v1.0.4 — Seguridad, Estabilidad, Modularización e IA Híbrida Multi-Proveedor

- **Seguridad y Servidor Remoto LAN:**
  - PIN obligatorio en todos los endpoints `/api/*` cuando está activo, bloqueo automático tras 5 intentos fallidos (`429`), comparación en tiempo constante (`crypto.timingSafeEqual`) y CORS restringido al mismo origen.
  - Endurecimiento de ventanas Electron (`setWindowOpenHandler`, `will-navigate`), protección SSRF y límite real de bytes en descargas online.
- **Estabilidad y Rendimiento:**
  - Streaming real en `iclvd-img` y descargas de video (sin cargar 150 MB en RAM), caché en memoria de UIs remotas, limpieza de clientes SSE muertos, `clearTimeout` en el worker SQLite y log persistente en `userData/logs/error.log`.
- **UI/UX y Accesibilidad:**
  - Zoom habilitado en móviles, confirmación de doble toque en `Blackout`, botón de chat reubicado en `/pastor`, cierre de modales con `Escape`, atributos ARIA, `:focus-visible` y soporte `prefers-reduced-motion`.
- **Arquitectura Modular y CI/CD:**
  - `main.js` reducido casi a la mitad con 6 módulos en `electron/` (`fileOps`, `onlineMedia`, `youtubeLyrics`, `projector`, `updater`, `backup`, `aiAssistant`) y utilidades compartidas en `remote-common.js`.
  - Instalador más limpio (sin duplicar `assets/images` y `assets/songs`) y publicación de release protegida (`if: success()`).
- **IA Híbrida Continua y Multi-Proveedor:**
  - Cola FIFO en Whisper Local, ventanas naturales (`2.2–6.0 s` voz / `2.6–7.0 s` mixto), `maxNewTokens: 180`, párrafos continuos en la bitácora y exportación completa para WhatsApp.
  - Glosario bíblico en STT, fallback automático **Cloud → Whisper Local**, enrutador multi-proveedor (**Google Gemini / Groq / OpenAI**), botón **"Generar Resumen con IA"** y proxy seguro Cloudflare Worker (`cloud/ai-proxy/`) listo para Vision Pro.

---

## Vision ICLVD v1.0.3 — Lectura, Calendario, Remoto y Audio compartido

- Lectura Continua: control de fuente A−/A+, persistencia, pausa suave ante movimiento manual.
- Mensajes: salto y resaltado del párrafo exacto desde búsqueda FTS5.
- Remoto en segundo plano (sin cambiar de pestaña) y `remote-ui` responsivo (2 columnas ≥ 900px).
- Calendario mensual de cultos con historial, edición y clonación.
- Detector de voz pasivo (Zoom/ManyCam), avisos de saturación/silencio y Auto-Culto difuso con anti-salto.
- Fix: `modoBilingue is not defined`.

---

## Vision ICLVD v1.0.2 — Corrección de inicio + Mejoras de v1.0.1

### Corrección incluida
- Corregido el error de renderizado al iniciar (`modoBilingue is not defined`) originado por una dependencia huérfana en el Copiloto IA.

### Novedades destacadas
- **Fondos Offline y Salida Rápida en YouTube:**
  - Prioridad para archivos locales, bucle continuo sin audio en videos MP4/WebM/MOV locales y Ambientes Dinámicos 100% offline.
  - Normalización de enlaces/IDs de YouTube y salida rápida (abrir en navegador externo o cambiar a ambiente local) ante Error 153 sin bloquear la vista previa.
- **Extracción en Cascada en Nueva Alabanza:**
  - Extracción automática por etapas: subtítulos/transcripción CC → letra limpiada desde la descripción → búsqueda por título.
  - Transcripción de audio local en segundo plano (Web Worker con separación vocal opcional) y limpieza de WhatsApp sin congelar la interfaz ni borrar texto previo.
- **Mensajes, Biblia y Copiloto IA (Solo ES):**
  - Persistencia de sesión en Mensajes (folleto, filtros, párrafo En Vivo y posición de scroll) con acceso rápido al párrafo activo.
  - Detección bíblica automática del Copiloto IA restringida a Español (Solo ES) con protección de `12 s` frente a cambios manuales e interfaz de Biblia más limpia y discreta.
- **Remoto WiFi y Portal del Pastor (`/pastor`):**
  - Búsqueda rápida de alabanzas y Biblia en red local, indicadores claros de **En Vivo / Siguiente**, limpieza de numeración suelta en estrofas, confirmación visual en envíos, limpieza en notas y nuevos atajos en el Chat Interno.
