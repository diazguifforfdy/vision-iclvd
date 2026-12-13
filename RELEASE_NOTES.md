## Vision ICLVD v1.0.0 — Lectura Continua de Folletos, Persistencia Segura en Actualizaciones y Copiloto IA Offline

### Novedades destacadas
- **Modo Alternativo de Lectura Continua (Mensajes / Folletos):**
  - Desplazamiento vertical continuo y suave (GPU `translate3d`, ligero para PCs básicos) pensado para lecturas prolongadas sin afectar la proyección normal por diapositivas.
  - Barra flotante de control con **Play/Pausa (`Espacio`)**, ajuste de **velocidad (`0.3×`–`3.1×`)**, intervención manual (**Subir/Bajar**, **Ir aquí**, **Ir a párr.** y rueda del mouse) y salida inmediata a **Modo Normal (`Esc`)**.
- **Persistencia Segura y Fusión No Destructiva al Actualizar:**
  - Los datos propios de cada PC (alabanzas creadas, correcciones en himnarios nativos e imágenes locales) se guardan en la ruta persistente externa (`userData`), fuera de la carpeta de instalación.
  - Al actualizar, prevalecen los cambios locales y se suman únicamente las novedades base sin sobrescribir ni generar respaldos acumulativos por versión.
- **Copiloto IA Offline + Índice Local Normalizado:**
  - Captura PCM `16 kHz` de baja latencia, perfiles DSP en caliente (**Voz sin ruido** vs. **Alabanza / Mixto**), adaptación automática según equipo e índice local auto-actualizable en segundo plano.
