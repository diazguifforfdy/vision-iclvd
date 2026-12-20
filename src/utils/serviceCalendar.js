// Persistencia local y utilidades del Calendario Visual de Cultos (offline-first)
export const SERVICE_CALENDAR_KEY = 'iclvd_service_calendar_v1';

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const WEEKDAY_NAMES_ES = [
  'Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado',
];

export const WEEKDAY_SHORT_MONDAY_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function makeItemId(prefix = 'cal') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeTitleKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatLocalDateISO(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDateISO(dateISO) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateISO || '').trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

export function formatLongDateEs(dateISO) {
  const d = parseLocalDateISO(dateISO);
  const weekday = WEEKDAY_NAMES_ES[d.getDay()] || '';
  const month = (MONTH_NAMES_ES[d.getMonth()] || '').toLowerCase();
  return `${weekday} ${d.getDate()} de ${month} de ${d.getFullYear()}`;
}

export function buildMonthGrid(year, monthIndex0, todayISO = formatLocalDateISO()) {
  const safeYear = Number.isFinite(Number(year)) ? Number(year) : new Date().getFullYear();
  const safeMonth = Math.max(0, Math.min(11, Number(monthIndex0) || 0));
  const firstDay = new Date(safeYear, safeMonth, 1, 12, 0, 0);
  // Convierte Domingo(0)..Sábado(6) a Lunes(0)..Domingo(6)
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(safeYear, safeMonth + 1, 0, 12, 0, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells = [];
  for (let i = 0; i < totalCells; i += 1) {
    const cellDate = new Date(safeYear, safeMonth, 1 - startOffset + i, 12, 0, 0);
    const dateISO = formatLocalDateISO(cellDate);
    cells.push({
      dateISO,
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === safeMonth && cellDate.getFullYear() === safeYear,
      isToday: dateISO === todayISO,
    });
  }

  return {
    year: safeYear,
    month: safeMonth,
    monthLabel: `${MONTH_NAMES_ES[safeMonth]} ${safeYear}`,
    cells,
  };
}

export function createEmptyCalendarDay(dateISO) {
  return {
    fecha: String(dateISO || formatLocalDateISO()),
    horaInicio: '19:00',
    tipoCulto: 'Culto General',
    predicador: '',
    notas: '',
    actividades: [],
    alabanzas: [],
    updatedAt: Date.now(),
  };
}

export function normalizeCalendarDay(dateISO, raw = {}) {
  const base = createEmptyCalendarDay(dateISO);
  if (!raw || typeof raw !== 'object') return base;
  const actividades = Array.isArray(raw.actividades)
    ? raw.actividades
        .filter((a) => a && String(a.titulo || '').trim())
        .map((a, idx) => ({
          id: a.id || makeItemId(`act-${idx}`),
          tipo: a.tipo || 'evento',
          titulo: String(a.titulo).trim(),
          subtitulo: String(a.subtitulo || ''),
          duracionMin: Math.max(1, Number(a.duracionMin) || 10),
          responsable: String(a.responsable || ''),
          notas: String(a.notas || ''),
          book: a.book || '',
          chapter: a.chapter || null,
          verse: a.verse || null,
          texto: a.texto || '',
        }))
    : [];

  const alabanzas = Array.isArray(raw.alabanzas)
    ? raw.alabanzas
        .filter((s) => s && String(s.titulo || '').trim())
        .map((s, idx) => ({
          id: s.id || makeItemId(`sng-${idx}`),
          songId: s.songId ?? null,
          titulo: String(s.titulo).trim(),
          autor: String(s.autor || ''),
          tono: String(s.tono || ''),
          notas: String(s.notas || ''),
          cantadaEnVivo: Boolean(s.cantadaEnVivo),
        }))
    : [];

  return {
    fecha: String(dateISO || raw.fecha || base.fecha),
    horaInicio: String(raw.horaInicio || '19:00'),
    tipoCulto: String(raw.tipoCulto || 'Culto General'),
    predicador: String(raw.predicador || ''),
    notas: String(raw.notas || ''),
    actividades,
    alabanzas,
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function loadServiceCalendar(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SERVICE_CALENDAR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [k, val] of Object.entries(parsed)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && val && typeof val === 'object') {
        out[k] = normalizeCalendarDay(k, val);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveServiceCalendar(calendarMap, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(SERVICE_CALENDAR_KEY, JSON.stringify(calendarMap || {}));
  } catch {
    /* almacenamiento local no disponible */
  }
}

export function upsertCalendarDay(calendarMap, dateISO, dayData, storage) {
  const normalized = normalizeCalendarDay(dateISO, { ...dayData, updatedAt: Date.now() });
  const next = { ...(calendarMap || {}), [dateISO]: normalized };
  saveServiceCalendar(next, storage);
  return next;
}

export function deleteCalendarDay(calendarMap, dateISO, storage) {
  const next = { ...(calendarMap || {}) };
  delete next[dateISO];
  saveServiceCalendar(next, storage);
  return next;
}

export function buildDayFromActiveService({
  dateISO = formatLocalDateISO(),
  planServicio = {},
  listaCulto = [],
  bitacoraCulto = null,
  existingDay = null,
} = {}) {
  const base = existingDay ? normalizeCalendarDay(dateISO, existingDay) : createEmptyCalendarDay(dateISO);
  const actividadesFromSetlist = [];
  const songsMap = new Map();

  for (const prevSong of base.alabanzas) {
    const key = normalizeTitleKey(prevSong.titulo);
    if (key) songsMap.set(key, { ...prevSong });
  }

  for (const item of Array.isArray(listaCulto) ? listaCulto : []) {
    if (!item || !String(item.titulo || '').trim()) continue;
    if (item.tipo === 'alabanza') {
      const songObj = item.data?.cancion || {};
      const title = String(item.titulo || songObj.titulo || '').trim();
      const key = normalizeTitleKey(title);
      if (!key) continue;
      const existing = songsMap.get(key);
      songsMap.set(key, {
        id: existing?.id || makeItemId('sng'),
        songId: songObj.id ?? item.songId ?? existing?.songId ?? null,
        titulo: title,
        autor: String(songObj.autor || item.subtitulo || existing?.autor || ''),
        tono: String(songObj.tono || existing?.tono || ''),
        notas: String(item.notas || existing?.notas || ''),
        cantadaEnVivo: Boolean(existing?.cantadaEnVivo),
      });
    } else {
      actividadesFromSetlist.push({
        id: makeItemId('act'),
        tipo: item.tipo || 'evento',
        titulo: String(item.titulo).trim(),
        subtitulo: String(item.subtitulo || ''),
        duracionMin: Math.max(1, Number(item.duracionMin) || 10),
        responsable: String(item.responsable || ''),
        notas: String(item.notas || ''),
        book: item.data?.libro || item.book || '',
        chapter: item.data?.capitulo || item.chapter || null,
        verse: item.data?.versiculo || item.verse || null,
        texto: item.data?.texto || item.texto || '',
      });
    }
  }

  // Fusiona también las alabanzas realmente proyectadas en la bitácora del culto de esa fecha
  if (bitacoraCulto && Array.isArray(bitacoraCulto.eventos)) {
    for (const ev of bitacoraCulto.eventos) {
      if (ev?.categoria !== 'alabanza' || !String(ev.titulo || '').trim()) continue;
      const title = String(ev.titulo).trim();
      const key = normalizeTitleKey(title);
      if (!key) continue;
      const existing = songsMap.get(key);
      songsMap.set(key, {
        id: existing?.id || makeItemId('sng'),
        songId: existing?.songId ?? null,
        titulo: title,
        autor: existing?.autor || '',
        tono: String(ev.tono || existing?.tono || ''),
        notas: existing?.notas || '',
        cantadaEnVivo: true,
      });
    }
  }

  return normalizeCalendarDay(dateISO, {
    fecha: dateISO,
    horaInicio: planServicio?.horaInicio || base.horaInicio || '19:00',
    tipoCulto: planServicio?.nombreServicio || base.tipoCulto || 'Culto General',
    predicador: planServicio?.predicador || base.predicador || '',
    notas: planServicio?.notasGenerales || base.notas || '',
    actividades: actividadesFromSetlist.length > 0 ? actividadesFromSetlist : base.actividades,
    alabanzas: Array.from(songsMap.values()),
    updatedAt: Date.now(),
  });
}

export function cloneCalendarDay(calendarMap, sourceDateISO, targetDateISO, { mode = 'todo', storage } = {}) {
  const src = calendarMap?.[sourceDateISO];
  if (!src || !targetDateISO) return calendarMap || {};
  const existingTarget = calendarMap?.[targetDateISO]
    ? normalizeCalendarDay(targetDateISO, calendarMap[targetDateISO])
    : createEmptyCalendarDay(targetDateISO);

  const clonedSongs = (src.alabanzas || []).map((s, idx) => ({
    ...s,
    id: makeItemId(`sng-${idx}`),
    cantadaEnVivo: false,
  }));

  let nextDay;
  if (mode === 'alabanzas') {
    const merged = new Map();
    for (const s of [...existingTarget.alabanzas, ...clonedSongs]) {
      const k = normalizeTitleKey(s.titulo);
      if (k && !merged.has(k)) merged.set(k, s);
    }
    nextDay = normalizeCalendarDay(targetDateISO, {
      ...existingTarget,
      alabanzas: Array.from(merged.values()),
    });
  } else {
    const clonedActs = (src.actividades || []).map((a, idx) => ({
      ...a,
      id: makeItemId(`act-${idx}`),
    }));
    nextDay = normalizeCalendarDay(targetDateISO, {
      fecha: targetDateISO,
      horaInicio: src.horaInicio,
      tipoCulto: src.tipoCulto,
      predicador: src.predicador,
      notas: src.notas,
      actividades: clonedActs,
      alabanzas: clonedSongs,
    });
  }

  return upsertCalendarDay(calendarMap, targetDateISO, nextDay, storage);
}

export function convertDayToServiceItems(dayRecord, allSongs = [], { songsOnly = false } = {}) {
  if (!dayRecord) return { planPatch: {}, items: [] };
  const catalog = Array.isArray(allSongs) ? allSongs : [];
  const findSong = (entry) => {
    if (!entry) return null;
    if (entry.songId != null) {
      const byId = catalog.find((s) => String(s.id) === String(entry.songId));
      if (byId) return byId;
    }
    const targetKey = normalizeTitleKey(entry.titulo);
    return catalog.find((s) => normalizeTitleKey(s.titulo || s.ti) === targetKey) || null;
  };

  const songItems = (dayRecord.alabanzas || []).map((s, idx) => {
    const matched = findSong(s);
    return {
      id: makeItemId(`set-sng-${idx}`),
      tipo: 'alabanza',
      titulo: matched?.titulo || s.titulo,
      subtitulo: matched?.autor || s.autor || (s.tono ? `Tono ${s.tono}` : 'Alabanza'),
      duracionMin: 5,
      responsable: 'Alabanza',
      notas: s.notas || '',
      data: matched ? { cancion: matched } : undefined,
    };
  });

  if (songsOnly) {
    return { planPatch: {}, items: songItems };
  }

  const activityItems = (dayRecord.actividades || []).map((a, idx) => ({
    id: makeItemId(`set-act-${idx}`),
    tipo: a.tipo || 'evento',
    titulo: a.titulo,
    subtitulo: a.subtitulo || a.responsable || 'Segmento del servicio',
    duracionMin: Math.max(1, Number(a.duracionMin) || 10),
    responsable: a.responsable || '',
    notas: a.notas || '',
    book: a.book || '',
    chapter: a.chapter || null,
    verse: a.verse || null,
    texto: a.texto || '',
    data: a.texto
      ? {
          libro: a.book,
          capitulo: a.chapter,
          versiculo: a.verse,
          texto: a.texto,
          tituloProyectado: a.titulo,
        }
      : undefined,
  }));

  return {
    planPatch: {
      horaInicio: dayRecord.horaInicio || '19:00',
      nombreServicio: dayRecord.tipoCulto || 'Servicio General',
      predicador: dayRecord.predicador || '',
      notasGenerales: dayRecord.notas || '',
    },
    items: [...songItems, ...activityItems],
  };
}
