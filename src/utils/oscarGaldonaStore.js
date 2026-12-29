// Adaptador en memoria (con carga diferida) para la colección separada de Oscar Galdona.
// Expone la misma interfaz que window.electronAPI.mensajes (lista, buscar, contenido)
// para reutilizar al 100% el lector, buscador, resaltados, proyección y Lectura Continua.

let cachePromise = null;
let cachedIndex = null;

function normFold(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

async function loadDataset() {
  if (cachedIndex) return cachedIndex;
  if (!cachePromise) {
    cachePromise = import('../data/oscar_galdona.json').then((mod) => {
      const list = Array.isArray(mod?.default) ? mod.default : [];
      const byId = new Map();
      const yearsSet = new Set();

      const prepared = list.map((m) => {
        const year = /^\d{4}/.test(m.fecha || '') ? m.fecha.slice(0, 4) : '';
        if (year) yearsSet.add(year);
        const foldedTitle = normFold(m.titulo);
        const foldedCode = normFold(m.codigo);
        const foldedPars = (m.parrafos || []).map((t) => normFold(t));
        const item = {
          ...m,
          year,
          foldedTitle,
          foldedCode,
          foldedPars,
        };
        byId.set(m.id, item);
        return item;
      });

      const years = Array.from(yearsSet).sort();
      cachedIndex = { list: prepared, byId, years };
      return cachedIndex;
    }).catch((err) => {
      cachePromise = null;
      throw err;
    });
  }
  return cachePromise;
}

function buildSnippet(text, terms) {
  const raw = String(text || '');
  const folded = normFold(raw);
  let hitPos = -1;
  let hitLen = 0;
  for (const term of terms) {
    const idx = folded.indexOf(term);
    if (idx !== -1 && (hitPos === -1 || idx < hitPos)) {
      hitPos = idx;
      hitLen = term.length;
    }
  }
  const start = hitPos > 60 ? hitPos - 60 : 0;
  const end = Math.min(raw.length, (hitPos !== -1 ? hitPos + hitLen : 0) + 110);
  let slice = raw.slice(start, end);
  for (const term of terms) {
    if (term.length < 2) continue;
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      slice = slice.replace(new RegExp(`(${esc})`, 'gi'), '[[$1]]');
    } catch {
      /* ignore */
    }
  }
  return `${start > 0 ? '...' : ''}${slice}${end < raw.length ? '...' : ''}`;
}

export const oscarGaldonaApi = {
  async lista(anio = null) {
    const { list } = await loadDataset();
    const yearStr = anio ? String(anio) : '';
    const filtered = yearStr ? list.filter((m) => m.year === yearStr) : list;
    return filtered.map(({ id, codigo, titulo, fecha, lugar, fuente }) => ({
      id,
      codigo,
      titulo,
      fecha,
      lugar,
      fuente,
    }));
  },

  async buscar(termino = '') {
    const q = String(termino || '').trim();
    if (!q) return [];
    const { list } = await loadDataset();
    const foldedQ = normFold(q);
    const terms = foldedQ.split(/\s+/).filter((t) => t.length >= 2).slice(0, 10);
    if (!terms.length) return [];

    // 1) Coincidencias por título o código (prioridad)
    const titulos = [];
    for (const m of list) {
      if (m.foldedTitle.includes(foldedQ) || m.foldedCode.includes(foldedQ)) {
        titulos.push({
          id: m.id,
          codigo: m.codigo,
          titulo: m.titulo,
          fecha: m.fecha,
          lugar: m.lugar,
          fuente: m.fuente,
          tipo: 'mensaje_titulo',
        });
        if (titulos.length >= 15) break;
      }
    }

    // 2) Coincidencias por contenido en párrafos
    const parrafos = [];
    for (const m of list) {
      for (let i = 0; i < m.foldedPars.length; i += 1) {
        const fp = m.foldedPars[i];
        let matched = fp.includes(foldedQ);
        if (!matched) {
          matched = terms.every((t) => fp.includes(t));
        }
        if (matched) {
          const texto = m.parrafos[i];
          parrafos.push({
            titulo: m.titulo,
            fecha: m.fecha,
            codigo: m.codigo,
            mensaje_id: m.id,
            numero: i + 1,
            texto_completo: texto,
            snippet: buildSnippet(texto, terms),
            fuente: m.fuente,
            tipo: 'parrafo',
          });
          if (parrafos.length >= 40) break;
        }
      }
      if (parrafos.length >= 40) break;
    }

    return [...titulos, ...parrafos];
  },

  async contenido(mensajeId) {
    const { byId } = await loadDataset();
    const m = byId.get(mensajeId);
    if (!m) return { error: 'Mensaje no encontrado en la colección de Oscar Galdona.' };
    return {
      mensaje: {
        id: m.id,
        codigo: m.codigo,
        titulo: m.titulo,
        fecha: m.fecha,
        lugar: m.lugar,
        fuente: m.fuente,
      },
      parrafos: (m.parrafos || []).map((texto, idx) => ({
        numero: idx + 1,
        texto,
      })),
    };
  },

  async getYears() {
    const { years } = await loadDataset();
    return years;
  },
};
