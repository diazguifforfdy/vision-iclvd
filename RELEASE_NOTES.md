## Vision ICLVD v1.9.3 — Índice Local Normalizado y Auto-Actualizable para Copiloto IA

### Novedades destacadas
- **Índice Local Unificado de Consulta Instantánea (< 1 ms, 100% Offline):**
  - **Biblia normalizada:** Mapa `O(1)` por libro/capítulo, índice invertido de tokens para lectura bíblica en vivo y matchers precompilados sin duplicar versículos en memoria.
  - **Alabanzas incrementales:** Índice invertido con firma por canción que re-indexa solo los cantos modificados o agregados y consulta siempre el catálogo completo.
  - **Folletos / Mensajes:** Detección instantánea de títulos y códigos hablados (`63-0324E`, etc.) + caché LRU de consultas FTS5 sobre `mensajes.db`.
  - **Vocabulario doctrinal y bíblico:** Ajuste fonético ligero de errores frecuentes de transcripción ASR y ponderación de temas del sermón.
- **Auto-Actualización en Segundo Plano:**
  - Construcción no bloqueante al iniciar y resincronización automática al crear, editar o importar alabanzas, Biblia o `mensajes.db`, con indicador de estado en **Ajustes IA**.
