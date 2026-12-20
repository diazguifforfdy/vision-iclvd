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
