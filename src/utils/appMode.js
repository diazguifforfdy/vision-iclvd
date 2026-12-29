// Modo de operación de Vision:
// - 'cabina' : Vision ICLVD completo (proyección, audio IA, atril, multimedia, alertas)
// - 'grey'   : Visión Grey (modo limpio dedicado al Pastor: Biblia, Folletos, Bosquejo/Lista de Culto y Chat con Cabina)

export const APP_MODES = {
  CABINA: 'cabina',
  GREY: 'grey',
};

const MODE_KEY = 'vision_app_mode_v1';
export const SERMON_PACK_FORMAT = 'vision-grey-sermon-pack';

export function getAppMode() {
  try {
    const val = window.localStorage.getItem(MODE_KEY);
    return val === APP_MODES.GREY ? APP_MODES.GREY : APP_MODES.CABINA;
  } catch {
    return APP_MODES.CABINA;
  }
}

export function setAppMode(mode) {
  const next = mode === APP_MODES.GREY ? APP_MODES.GREY : APP_MODES.CABINA;
  try {
    window.localStorage.setItem(MODE_KEY, next);
  } catch {
    /* ignore */
  }
  return next;
}

export function buildSermonPack(listaCulto = [], planServicio = {}) {
  const items = Array.isArray(listaCulto) ? listaCulto : [];
  return {
    format: SERMON_PACK_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    source: 'Visión Grey',
    titulo: String(planServicio?.titulo || 'Orden de Culto / Sermón').trim(),
    predicador: String(planServicio?.predicador || '').trim(),
    fecha: String(planServicio?.fecha || '').trim(),
    items,
  };
}

export function parseSermonPack(rawJsonOrObj) {
  let obj = rawJsonOrObj;
  if (typeof rawJsonOrObj === 'string') {
    try {
      obj = JSON.parse(rawJsonOrObj);
    } catch {
      return { ok: false, error: 'El archivo no tiene formato JSON válido.' };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ok: false, error: 'Contenido inválido.' };
  }
  const items = Array.isArray(obj.items) ? obj.items : Array.isArray(obj) ? obj : null;
  if (!items || items.length === 0) {
    return { ok: false, error: 'El archivo no contiene elementos para la Lista de Culto.' };
  }
  return {
    ok: true,
    items,
    titulo: String(obj.titulo || '').trim(),
    predicador: String(obj.predicador || '').trim(),
    fecha: String(obj.fecha || '').trim(),
  };
}

export function downloadSermonPackJson(listaCulto = [], planServicio = {}) {
  if (!Array.isArray(listaCulto) || listaCulto.length === 0) return false;
  const pack = buildSermonPack(listaCulto, planServicio);
  const datePart = pack.fecha || new Date().toISOString().slice(0, 10);
  const slug = String(pack.titulo || 'sermon')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'sermon';

  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${datePart}-${slug}.vision-culto.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}
