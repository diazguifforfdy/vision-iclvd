## Vision ICLVD v1.9.2 — Motor de Voz en Vivo Optimizado, Perfiles DSP en Caliente y Adaptación Automática por Equipo

### Novedades destacadas
- **Motor de Voz en Vivo de Menor Latencia (100% Offline):**
  - Captura `AudioContext` interactiva a `16 kHz` con bloques cortos (`2048` muestras), recorte automático de silencios en bordes, traslape de `260–320 ms` en cortes largos para no partir nombres de libros bíblicos y análisis inmediato (`0 ms` de espera) al cerrar cada frase.
  - Decodificación *greedy* directa de una sola pasada con SIMD en ONNX WASM, normalización suave de voces bajas de consola USB/púlpito, descarte instantáneo de silencio y filtro de alucinaciones residuales, más pre-calentamiento silencioso cuando el modelo ya está en caché local.
- **Perfiles de Escucha Diferenciados con Cambio en Caliente:**
  - **Voz / Predicación (`Voz (Sin ruido)`):** Supresión de ruido/eco + filtro paso-banda vocal (`95–7600 Hz`) + compresor dinámico vocal y ventana rápida (`0.9s–2.3s`).
  - **Alabanza / Culto Mixto (`Alabanza / Mixto`):** Audio abierto sin supresión ni compresión dura (`1.65s–3.4s`), conmutable en caliente mientras escucha.
- **Adaptación Ligera Automática según Equipo (`Auto`):**
  - Selecciona `whisper-tiny` en equipos básicos (`<= 4` hilos / `<= 4 GB` RAM) y `whisper-base` en equipos medios/avanzados, ajustando dinámicamente la ventana según la velocidad real (RTF) y mostrando el indicador `Auto→TINY/BASE · ⚡ ms`.
