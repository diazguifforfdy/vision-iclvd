// Proceso worker aislado para consultas a data/mensajes.db.
// Usa SQLite compilado a WebAssembly (@sqlite.org/sqlite-wasm): no hay binario
// nativo, por lo que no puede provocar segfault (0xC0000005) en Windows/Electron.

const fs = require('fs');
const path = require('path');

let sqlite3 = null;
let db = null;
let wasmBufferPtr = null;
let openPromise = null;
let ftsIsExternalContent = false;

// Normaliza el mensaje: en el worker el evento puede venir como { data, ports }.
function unwrap(m) {
  if (m && typeof m === 'object' && 'data' in m && !('type' in m)) return m.data;
  return m;
}

async function doOpenDb() {
  const mod = await import('@sqlite.org/sqlite-wasm');
  sqlite3 = await mod.default();

  const dbPath = process.env.ICLVD_DB_PATH || path.join(__dirname, 'data', 'mensajes.db');
  if (!fs.existsSync(dbPath)) {
    throw new Error('No se encontró data/mensajes.db. Ejecuta "npm run crear-db".');
  }

  // Copia el archivo a memoria WASM. Con SQLITE_DESERIALIZE_READONLY, SQLite
  // usa ese buffer directamente, así que NO lo liberamos.
  const u8 = new Uint8Array(fs.readFileSync(dbPath));
  wasmBufferPtr = sqlite3.wasm.allocFromTypedArray(u8);

  db = new sqlite3.oo1.DB();
  const rc = sqlite3.capi.sqlite3_deserialize(
    db.pointer,
    'main',
    wasmBufferPtr,
    u8.length,
    u8.length,
    sqlite3.capi.SQLITE_DESERIALIZE_READONLY
  );
  if (rc !== 0) {
    throw new Error('No se pudo abrir data/mensajes.db (código SQLite ' + rc + ').');
  }

  // Auto-detecta si parrafos_fts usa contenido externo (esquema compacto v1.3+) o columnas embebidas (legacy)
  try {
    const cols = db.selectObjects('PRAGMA table_info(parrafos_fts)');
    const colNames = new Set(cols.map((c) => c.name));
    ftsIsExternalContent = !colNames.has('mensaje_id');
  } catch {
    ftsIsExternalContent = false;
  }

  const v = db.selectObject('SELECT sqlite_version() AS v');
  console.log('[mensajes-worker] base de datos abierta (WASM):', dbPath);
  console.log('[mensajes-worker] SQLite', v.v, '| ftsCompact:', ftsIsExternalContent, '| conexión OK');
}

function openDb() {
  if (db) return Promise.resolve();
  if (!openPromise) {
    openPromise = doOpenDb().catch((err) => {
      openPromise = null; // permite reintentar
      throw err;
    });
  }
  return openPromise;
}

// Sanitiza un término de usuario para consultas SQLite FTS5.
// Evita errores de sintaxis con signos (-, :, ", *, (, )) o palabras reservadas (AND, OR, NOT, NEAR).
function sanitizarConsultaFTS5(termino) {
  const limpio = String(termino || '')
    .replace(/["*^():;{}[\]\\/|+~`!@#$%&=?<>.,¿¡—–-]+/g, ' ')
    .trim();
  if (!limpio) return '';
  const tokens = limpio
    .split(/\s+/)
    .filter((tok) => tok.length >= 2)
    .slice(0, 12);
  if (!tokens.length) return '';
  // Entrecomilla cada palabra y permite coincidencia por prefijo para palabras >= 3 letras
  return tokens
    .map((tok) => {
      const escaped = tok.replace(/"/g, '""');
      return tok.length >= 3 ? `"${escaped}"*` : `"${escaped}"`;
    })
    .join(' ');
}

function handle(op, payload) {
  if (op === 'buscar') {
    const t = String(payload || '').trim();
    if (!t) return [];

    // 1) Coincidencias por TÍTULO o CÓDIGO (prioridad): abren el sermón completo
    const titulos = db.selectObjects(
      "SELECT id, codigo, titulo, fecha, lugar, fuente, 'mensaje_titulo' AS tipo FROM mensajes WHERE titulo LIKE '%' || ? || '%' COLLATE NOCASE OR codigo LIKE '%' || ? || '%' COLLATE NOCASE ORDER BY fecha LIMIT 15",
      [t, t]
    );

    // 2) Coincidencias por CONTENIDO (FTS5): ordenadas por relevancia real (bm25) + texto completo
    const ftsQuery = sanitizarConsultaFTS5(t);
    let parrafos = [];
    if (ftsQuery) {
      try {
        if (ftsIsExternalContent) {
          parrafos = db.selectObjects(
            "SELECT m.titulo, m.fecha, m.codigo, p.mensaje_id, p.numero, p.texto AS texto_completo, snippet(parrafos_fts, 0, '[[', ']]', '...', 22) AS snippet, m.fuente AS fuente, 'parrafo' AS tipo FROM parrafos_fts JOIN parrafos AS p ON p.id = parrafos_fts.rowid JOIN mensajes AS m ON m.id = p.mensaje_id WHERE parrafos_fts MATCH ? ORDER BY bm25(parrafos_fts) LIMIT 25",
            ftsQuery
          );
        } else {
          parrafos = db.selectObjects(
            "SELECT pf.titulo, pf.fecha, pf.codigo, pf.mensaje_id, pf.numero, COALESCE(p.texto, '') AS texto_completo, snippet(parrafos_fts, 0, '[[', ']]', '...', 22) AS snippet, m.fuente AS fuente, 'parrafo' AS tipo FROM parrafos_fts AS pf LEFT JOIN parrafos AS p ON p.mensaje_id = pf.mensaje_id AND p.numero = pf.numero LEFT JOIN mensajes AS m ON m.id = pf.mensaje_id WHERE parrafos_fts MATCH ? ORDER BY bm25(parrafos_fts) LIMIT 25",
            ftsQuery
          );
        }
      } catch (ftsErr) {
        // Fallback seguro si el término aún causa problema en FTS5
        console.warn('[mensajes-worker] FTS5 fallback:', ftsErr.message || ftsErr);
        parrafos = [];
      }
    }

    return titulos.concat(parrafos);
  }

  if (op === 'contenido') {
    const mensaje = db.selectObject('SELECT id, codigo, titulo, fecha, lugar, fuente FROM mensajes WHERE id = ?', payload);
    if (!mensaje) return null;
    const parrafos = db.selectObjects('SELECT numero, texto FROM parrafos WHERE mensaje_id = ? ORDER BY numero', payload);
    return { mensaje, parrafos };
  }

  if (op === 'lista') {
    const anio = payload;
    if (anio != null && anio !== '' && anio !== 'all') {
      return db.selectObjects('SELECT id, codigo, titulo, fecha, lugar, fuente FROM mensajes WHERE anio = ? ORDER BY fecha', Number(anio));
    }
    return db.selectObjects('SELECT id, codigo, titulo, fecha, lugar, fuente FROM mensajes ORDER BY fecha');
  }

  throw new Error('Operación desconocida: ' + op);
}

if (process.parentPort) {
  process.parentPort.on('message', (e) => {
    const msg = unwrap(e);
    if (!msg || typeof msg !== 'object' || msg.type !== 'request') return;
    openDb()
      .then(() => {
        try {
          const data = handle(msg.op, msg.payload);
          process.parentPort.postMessage({ type: 'result', id: msg.id, ok: true, data });
        } catch (err) {
          console.error(`[mensajes-worker] error en la consulta "${msg.op}":`, err.message || err);
          process.parentPort.postMessage({ type: 'result', id: msg.id, ok: false, error: err.message || String(err) });
        }
      })
      .catch((err) => {
        console.error('[mensajes-worker] error al abrir la base:', err.message || err);
        process.parentPort.postMessage({ type: 'result', id: msg.id, ok: false, error: err.message || String(err) });
      });
  });

  // Inicializar la base y avisar al principal cuando esté listo
  openDb()
    .then(() => {
      process.parentPort.postMessage({ type: 'ready' });
      console.log('[mensajes-worker] listo para recibir peticiones');
    })
    .catch((err) => {
      console.error('[mensajes-worker] error al abrir la base:', err.message || err);
      process.parentPort.postMessage({ type: 'ready', error: err.message || String(err) });
    });
}
