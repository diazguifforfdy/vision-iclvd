// Servidor local WiFi para Control Remoto (Celular/Tablet) y Stage Display (Atril de Músicos).
// 100% offline sobre la red LAN local: sin nube, sin apps de tiendas, baja latencia vía SSE + REST.

const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 60 * 1000;

const ALLOWED_COMMANDS = new Set([
  'next',
  'prev',
  'select-slide',
  'select-setlist',
  'toggle-blackout',
  'toggle-text',
  'clear',
  'alert-show',
  'alert-hide',
  'timer-start',
  'timer-pause',
  'timer-reset',
  'add-to-setlist',
  'pastor-project',
  'remote-select-song',
  'remote-project-bible',
]);

function normalizeSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLocalIPv4Addresses() {
  const nets = os.networkInterfaces();
  const candidates = [];

  for (const [name, list] of Object.entries(nets)) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue;
      // Prioriza direcciones de red local típicas (WiFi/LAN) sobre adaptadores virtuales
      const lower = name.toLowerCase();
      let priority = 2;
      if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan') || lower.includes('en0')) {
        priority = 0;
      } else if (lower.includes('eth') || lower.includes('lan') || lower.includes('ethernet')) {
        priority = 1;
      } else if (lower.includes('docker') || lower.includes('veth') || lower.includes('vmware') || lower.includes('virtual') || lower.includes('wsl')) {
        priority = 5;
      }
      candidates.push({ name, address: info.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

class RemoteServer {
  constructor({ onCommand, onClientsChange, onChatMessage, onPrayer, queryMensajes, queryBible } = {}) {
    this.server = null;
    this.running = false;
    this.port = 3550;
    this.pin = '';
    this.onCommand = typeof onCommand === 'function' ? onCommand : () => {};
    this.onClientsChange = typeof onClientsChange === 'function' ? onClientsChange : () => {};
    this.onChatMessage = typeof onChatMessage === 'function' ? onChatMessage : () => {};
    this.onPrayer = typeof onPrayer === 'function' ? onPrayer : () => {};
    this.queryMensajes = typeof queryMensajes === 'function' ? queryMensajes : null;
    this.queryBible = typeof queryBible === 'function' ? queryBible : null;
    this.clients = new Map(); // clientId -> { id, res, ip, role, device, connectedAt }
    this.nextClientId = 1;
    this.pinAttempts = new Map(); // ip -> { count, lockedUntil }
    this.htmlCache = new Map(); // filename -> cached HTML string (producción)
    this.chatMessages = []; // Mensajes internos en red local (nunca se proyectan al público)
    this.prayers = []; // Peticiones de oración recibidas desde cabina, WhatsApp, Zoom o diáconos por WiFi
    this.songsCatalog = []; // Índice ligero en memoria para búsqueda rápida de alabanzas en red local
    this.latestState = {
      texto: 'Dios te bendiga, eres Bienvenido',
      textoConAcordes: 'Dios te bendiga, eres Bienvenido',
      titulo: '',
      tonoActual: '',
      etiquetaSeccion: '',
      siguienteTexto: '',
      siguienteEtiqueta: '',
      isBlackout: false,
      showText: true,
      alertaEmergencia: { visible: false, texto: '' },
      slides: [],
      activeSlideIndex: -1,
      setlist: [],
      planServicio: { horaInicio: '19:00', nombreServicio: 'Servicio General', notasGenerales: '' },
      stageTimer: { running: false, durationSec: 1800, remainingSec: 1800, label: 'Predicación', endsAt: null },
    };
    this.keepAliveTimer = null;
  }

  updateSongsCatalog(list) {
    if (!Array.isArray(list)) {
      this.songsCatalog = [];
      return;
    }
    this.songsCatalog = list.map((s) => {
      const titulo = String(s?.titulo || '').trim();
      const autor = String(s?.autor || '').trim();
      const preview = String(s?.preview || '').trim();
      return {
        id: s?.id ?? titulo,
        titulo,
        autor,
        tono: String(s?.tono || '').trim(),
        himnario: String(s?.himnario || '').trim(),
        preview,
        _normTitle: normalizeSearchText(titulo),
        _normAll: normalizeSearchText(`${titulo} ${autor} ${preview}`),
      };
    });
  }

  searchSongs(rawQuery, limit = 25) {
    const q = normalizeSearchText(rawQuery);
    if (!q) {
      return this.songsCatalog.slice(0, limit).map(({ _normTitle, _normAll, ...rest }) => rest);
    }
    const tokens = q.split(' ').filter(Boolean);
    const matches = [];
    for (const song of this.songsCatalog) {
      let score = 0;
      if (song._normTitle === q) score = 100;
      else if (song._normTitle.startsWith(q)) score = 80;
      else if (song._normTitle.includes(q)) score = 60;
      else if (tokens.every((t) => song._normAll.includes(t))) score = 35;
      if (score > 0) {
        matches.push({ score, song });
      }
    }
    matches.sort((a, b) => b.score - a.score || a.song.titulo.localeCompare(b.song.titulo, 'es'));
    return matches.slice(0, limit).map(({ song: { _normTitle, _normAll, ...rest } }) => rest);
  }

  addPrayer({ nombre = 'Hermano/a', categoria = 'General', texto = '', origen = 'WiFi' } = {}) {
    const cleanText = String(texto || '').trim().slice(0, 600);
    if (!cleanText) return null;
    const now = Date.now();
    const item = {
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      ts: now,
      hora: new Date(now).toTimeString().slice(0, 5),
      nombre: String(nombre || 'Hermano/a').trim().slice(0, 80) || 'Hermano/a',
      categoria: String(categoria || 'General').trim().slice(0, 40) || 'General',
      texto: cleanText,
      origen: String(origen || 'WiFi').trim().slice(0, 30) || 'WiFi',
      impresa: false,
      orada: false,
    };
    this.prayers.unshift(item);
    if (this.prayers.length > 200) {
      this.prayers = this.prayers.slice(0, 200);
    }
    this._broadcast('prayer', item);
    this.onPrayer(item);
    return item;
  }

  updatePrayer(id, patch = {}) {
    let found = false;
    this.prayers = this.prayers.map((p) => {
      if (p.id !== id) return p;
      found = true;
      return {
        ...p,
        ...(patch.impresa !== undefined ? { impresa: Boolean(patch.impresa) } : {}),
        ...(patch.orada !== undefined ? { orada: Boolean(patch.orada) } : {}),
        ...(patch.nombre !== undefined ? { nombre: String(patch.nombre).trim().slice(0, 80) } : {}),
        ...(patch.categoria !== undefined ? { categoria: String(patch.categoria).trim().slice(0, 40) } : {}),
        ...(patch.texto !== undefined ? { texto: String(patch.texto).trim().slice(0, 600) } : {}),
      };
    });
    if (found) this._broadcast('prayers_list', this.prayers);
    return found;
  }

  clearPrayers() {
    this.prayers = [];
    this._broadcast('prayers_list', []);
  }

  addChatMessage({ from = 'Cabina', fromRole = 'cabina', channel = 'todos', text = '' } = {}) {
    const cleanText = String(text || '').trim().slice(0, 360);
    if (!cleanText) return null;
    const allowedChannels = new Set(['todos', 'musicos', 'pastor', 'cabina']);
    const safeChannel = allowedChannels.has(channel) ? channel : 'todos';
    const now = Date.now();
    const msg = {
      id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
      ts: now,
      hora: new Date(now).toTimeString().slice(0, 5),
      from: String(from || 'Equipo').trim().slice(0, 36),
      fromRole: String(fromRole || 'cabina').slice(0, 20),
      channel: safeChannel,
      text: cleanText,
    };
    this.chatMessages.push(msg);
    if (this.chatMessages.length > 120) {
      this.chatMessages = this.chatMessages.slice(-120);
    }
    this._broadcast('chat', msg);
    this.onChatMessage(msg);
    return msg;
  }

  clearChatMessages() {
    this.chatMessages = [];
    this._broadcast('chat_history', []);
  }

  _readUiHtml(filename = 'remote-ui.html') {
    if (this.htmlCache.has(filename)) {
      return this.htmlCache.get(filename);
    }
    const htmlPath = path.join(__dirname, filename);
    const html = fs.readFileSync(htmlPath, 'utf8');
    this.htmlCache.set(filename, html);
    return html;
  }

  _purgeExpiredPinAttempts(now = Date.now()) {
    for (const [ip, record] of this.pinAttempts.entries()) {
      if (record.lockedUntil && record.lockedUntil <= now) {
        this.pinAttempts.delete(ip);
      } else if (!record.lockedUntil && now - (record.lastAt || 0) > PIN_LOCKOUT_MS) {
        this.pinAttempts.delete(ip);
      }
    }
  }

  _readJsonBody(req, res, maxBytes, onParsed) {
    let body = '';
    let byteLength = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      byteLength += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      if (byteLength > maxBytes) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Payload demasiado grande.' }));
        req.destroy();
        return;
      }
      body += chunk;
    });

    req.on('end', () => {
      if (aborted) return;
      let parsed;
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'JSON inválido.' }));
        return;
      }
      onParsed(parsed);
    });

    req.on('error', () => {
      aborted = true;
    });
  }

  _notifyClientsChange() {
    const list = Array.from(this.clients.values()).map((c) => ({
      id: c.id,
      ip: c.ip,
      role: c.role,
      device: c.device,
      connectedAt: c.connectedAt,
    }));
    this.onClientsChange(list);
  }

  _broadcast(eventName, data) {
    if (!this.running || this.clients.size === 0) return;
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    let removed = false;
    for (const [id, client] of this.clients.entries()) {
      try {
        client.res.write(payload);
      } catch {
        this.clients.delete(id);
        removed = true;
      }
    }
    if (removed) this._notifyClientsChange();
  }

  updateState(partialState) {
    if (!partialState || typeof partialState !== 'object') return;
    this.latestState = { ...this.latestState, ...partialState };
    this._broadcast('state', { ...this.latestState, pinRequired: Boolean(this.pin) });
  }

  setPin(pin) {
    this.pin = String(pin || '').replace(/\D/g, '').slice(0, 6);
    this.pinAttempts.clear();
    this._broadcast('state', { ...this.latestState, pinRequired: Boolean(this.pin) });
  }

  _getClientIp(req) {
    return String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'LAN';
  }

  _verifyPinRequest(req, res, urlObj) {
    if (!this.pin) return true;
    const ip = this._getClientIp(req);
    const now = Date.now();
    const record = this.pinAttempts.get(ip);
    if (record && record.lockedUntil > now) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Demasiados intentos. Intenta de nuevo en un minuto.', pinRequired: true }));
      return false;
    }

    const sentPin = String(req.headers['x-iclvd-pin'] || urlObj?.searchParams?.get('pin') || '').trim();
    const a = Buffer.from(sentPin, 'utf8');
    const b = Buffer.from(this.pin, 'utf8');
    const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (matches) {
      if (record) this.pinAttempts.delete(ip);
      return true;
    }

    if (this.pinAttempts.size > 500) {
      this._purgeExpiredPinAttempts(now);
    }
    const nextCount = (record && record.lockedUntil > 0 && record.lockedUntil <= now ? 0 : record?.count || 0) + 1;
    this.pinAttempts.set(ip, {
      count: nextCount,
      lockedUntil: nextCount >= PIN_MAX_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0,
      lastAt: now,
    });
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'PIN incorrecto o requerido.', pinRequired: true }));
    return false;
  }

  async getStatus() {
    const ips = getLocalIPv4Addresses();
    const primaryIp = ips[0]?.address || '127.0.0.1';
    const remoteUrl = `http://${primaryIp}:${this.port}/`;
    const stageUrl = `http://${primaryIp}:${this.port}/?mode=stage`;
    const atrilUrl = `http://${primaryIp}:${this.port}/?mode=atril`;
    const pastorUrl = `http://${primaryIp}:${this.port}/pastor`;
    const streamOverlayUrl = `http://${primaryIp}:${this.port}/stream-overlay`;

    let qrRemoteSvg = '';
    let qrStageSvg = '';
    let qrPastorSvg = '';
    if (this.running) {
      const qrOpts = {
        type: 'svg',
        margin: 1,
        width: 170,
        color: { dark: '#0f172a', light: '#ffffff' },
      };
      try {
        [qrRemoteSvg, qrStageSvg, qrPastorSvg] = await Promise.all([
          QRCode.toString(remoteUrl, qrOpts),
          QRCode.toString(stageUrl, qrOpts),
          QRCode.toString(pastorUrl, qrOpts),
        ]);
      } catch (err) {
        console.warn('[remote-server] error generando QR:', err?.message || err);
      }
    }

    return {
      running: this.running,
      port: this.port,
      pin: this.pin,
      pinRequired: Boolean(this.pin),
      primaryIp,
      addresses: ips,
      remoteUrl,
      stageUrl,
      atrilUrl,
      pastorUrl,
      streamOverlayUrl,
      qrRemoteSvg,
      qrStageSvg,
      qrPastorSvg,
      clients: Array.from(this.clients.values()).map((c) => ({
        id: c.id,
        ip: c.ip,
        role: c.role,
        device: c.device,
        connectedAt: c.connectedAt,
      })),
    };
  }

  _parseDeviceLabel(ua = '') {
    const s = String(ua);
    if (/iPad/i.test(s)) return 'iPad';
    if (/iPhone/i.test(s)) return 'iPhone';
    if (/Android/i.test(s)) return /Mobile/i.test(s) ? 'Android Móvil' : 'Android Tablet';
    if (/Windows/i.test(s)) return 'Windows';
    if (/Macintosh/i.test(s)) return 'Mac';
    return 'Dispositivo Web';
  }

  async start({ port = 3550, pin = '' } = {}) {
    if (this.running) {
      if (pin !== undefined) this.setPin(pin);
      return this.getStatus();
    }

    this.port = Math.max(1024, Math.min(65535, Number(port) || 3550));
    this.pin = String(pin || '').replace(/\D/g, '').slice(0, 6);

    const server = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;

      // CORS restringido: solo mismo origen (las UIs se sirven desde este mismo servidor)
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-ICLVD-Pin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // Exigir PIN (con rate limiting y comparación constante) en todos los endpoints /api/* cuando esté configurado
      if (pathname.startsWith('/api/')) {
        if (!this._verifyPinRequest(req, res, urlObj)) {
          return;
        }
      }

      // 1) App web móvil (Control Remoto + Plan de Servicio + Stage Display + Atril Pantalla Completa)
      if (req.method === 'GET' && (pathname === '/' || pathname === '/remote' || pathname === '/stage' || pathname === '/atril')) {
        try {
          const html = this._readUiHtml('remote-ui.html');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Error cargando interfaz remota: ' + (err.message || err));
        }
        return;
      }

      // 1e) Visor móvil de Traducción en Vivo (Vision Pro)
      if (req.method === 'GET' && pathname === '/traducir') {
        try {
          const html = this._readUiHtml('traducir-ui.html');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Error cargando Traducción en Vivo: ' + (err.message || err));
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/translations') {
        this._sendJson(res, 200, { ok: true, items: this.translationFeed || [] });
        return;
      }

      // 1b) Portal del Pastor (revisión remota de Mensajes, Biblia y agregar al Orden del Servicio)
      if (req.method === 'GET' && pathname === '/pastor') {
        try {
          const html = this._readUiHtml('pastor-ui.html');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Error cargando Portal del Pastor: ' + (err.message || err));
        }
        return;
      }

      // 1c) Salida Transparente de Transmisión (OBS Studio / ManyCam / vMix / Zoom Lower Thirds)
      if (req.method === 'GET' && pathname === '/stream-overlay') {
        try {
          const html = this._readUiHtml('stream-overlay.html');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Error cargando Stream Overlay: ' + (err.message || err));
        }
        return;
      }

      // 1d) Utilidades compartidas JS para las interfaces remotas
      if (req.method === 'GET' && pathname === '/remote-common.js') {
        try {
          const js = this._readUiHtml('remote-common.js');
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
          res.end(js);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Error cargando remote-common.js: ' + (err.message || err));
        }
        return;
      }

      // 2) Manifest PWA para instalar como acceso directo en móvil/tablet
      if (req.method === 'GET' && pathname === '/manifest.json') {
        const manifest = {
          name: 'Vision ICLVD Remoto & Atril',
          short_name: 'Vision ICLVD',
          start_url: '/',
          display: 'standalone',
          background_color: '#070a0f',
          theme_color: '#059669',
        };
        res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
        res.end(JSON.stringify(manifest));
        return;
      }

      // 3) Snapshot inicial JSON
      if (req.method === 'GET' && pathname === '/api/state') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ...this.latestState, pinRequired: Boolean(this.pin) }));
        return;
      }

      // 3b) API de Mensajes para el Portal del Pastor
      if (req.method === 'GET' && pathname.startsWith('/api/mensajes/')) {
        if (!this.queryMensajes) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ items: [], error: 'Base de mensajes no conectada.' }));
          return;
        }
        try {
          if (pathname === '/api/mensajes/list') {
            const anio = urlObj.searchParams.get('anio') || '';
            const items = await this.queryMensajes('lista', anio);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ items: Array.isArray(items) ? items : [] }));
            return;
          }
          if (pathname === '/api/mensajes/search') {
            const q = urlObj.searchParams.get('q') || '';
            const items = await this.queryMensajes('buscar', q);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ items: Array.isArray(items) ? items : [] }));
            return;
          }
          if (pathname === '/api/mensajes/content') {
            const id = Number(urlObj.searchParams.get('id'));
            const data = await this.queryMensajes('contenido', id);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(data || { mensaje: null, parrafos: [] }));
            return;
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ items: [], error: err?.message || String(err) }));
          return;
        }
      }

      // 3c) API de Biblia para el Portal del Pastor
      if (req.method === 'GET' && pathname.startsWith('/api/biblia/')) {
        if (!this.queryBible) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ books: [], items: [], verses: [] }));
          return;
        }
        try {
          if (pathname === '/api/biblia/books') {
            const books = await this.queryBible('books');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ books }));
            return;
          }
          if (pathname === '/api/biblia/chapter') {
            const book = urlObj.searchParams.get('book') || '';
            const chapter = Number(urlObj.searchParams.get('chapter')) || 1;
            const verses = await this.queryBible('chapter', { book, chapter });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ verses }));
            return;
          }
          if (pathname === '/api/biblia/search') {
            const q = urlObj.searchParams.get('q') || '';
            const items = await this.queryBible('search', { q });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ items }));
            return;
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err?.message || String(err) }));
          return;
        }
      }

      // 3d) API ligera de búsqueda de Alabanzas en red local (Control Remoto y Portal del Pastor)
      if (req.method === 'GET' && pathname === '/api/songs/search') {
        const q = urlObj.searchParams.get('q') || '';
        const limit = Math.max(1, Math.min(50, Number(urlObj.searchParams.get('limit')) || 25));
        const items = this.searchSongs(q, limit);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ items, total: this.songsCatalog.length }));
        return;
      }

      // 4) Stream SSE en tiempo real
      if (req.method === 'GET' && pathname === '/api/events') {
        const rawRole = urlObj.searchParams.get('role');
        const role =
          rawRole === 'stage'
            ? 'Músico / Atril'
            : rawRole === 'atril'
            ? 'Pantalla Atril'
            : rawRole === 'pastor'
            ? 'Portal Pastor'
            : rawRole === 'overlay'
            ? 'OBS / Transmisión'
            : 'Control Remoto';
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write('\n');

        const id = this.nextClientId++;
        const rawIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
        const client = {
          id,
          res,
          ip: rawIp || 'LAN',
          role,
          device: this._parseDeviceLabel(req.headers['user-agent']),
          connectedAt: Date.now(),
        };
        this.clients.set(id, client);
        this._notifyClientsChange();

        // Envía estado inicial, historial del chat interno y peticiones de oración de inmediato
        res.write(`event: state\ndata: ${JSON.stringify({ ...this.latestState, pinRequired: Boolean(this.pin) })}\n\n`);
        res.write(`event: chat_history\ndata: ${JSON.stringify(this.chatMessages)}\n\n`);
        res.write(`event: prayers_list\ndata: ${JSON.stringify(this.prayers)}\n\n`);

        const cleanupClient = () => {
          if (this.clients.delete(id)) {
            this._notifyClientsChange();
          }
        };
        req.on('close', cleanupClient);
        req.on('error', cleanupClient);
        res.on('error', cleanupClient);
        return;
      }

      // 4b) Chat Interno en Red Local (Cabina <-> Músicos <-> Pastor, jamás se proyecta al público)
      if (req.method === 'GET' && pathname === '/api/chat') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ messages: this.chatMessages }));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/chat') {
        this._readJsonBody(req, res, 16384, (parsed) => {
          const msg = this.addChatMessage(parsed);
          if (!msg) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Mensaje vacío.' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, message: msg }));
        });
        return;
      }

      // 4c) Peticiones de Oración en Red Local (Diáconos / Ujieres / Portal del Pastor -> Cabina)
      if (req.method === 'GET' && pathname === '/api/prayers') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ prayers: this.prayers }));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/prayers') {
        this._readJsonBody(req, res, 16384, (parsed) => {
          const item = this.addPrayer({
            nombre: parsed.nombre,
            categoria: parsed.categoria,
            texto: parsed.texto,
            origen: parsed.origen || 'WiFi Móvil',
          });
          if (!item) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Escribe el motivo de oración.' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, prayer: item }));
        });
        return;
      }

      // 5) Comandos desde el celular/tablet/pastor hacia Vision ICLVD
      if (req.method === 'POST' && pathname === '/api/command') {
        this._readJsonBody(req, res, 65536, (parsed) => {
          const action = String(parsed.action || '');
          if (!ALLOWED_COMMANDS.has(action)) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Comando no permitido.' }));
            return;
          }
          try {
            this.onCommand({ action, payload: parsed.payload ?? null });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Error ejecutando comando.' }));
          }
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
    });

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.port, '0.0.0.0', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    this.server = server;
    this.running = true;
    this.keepAliveTimer = setInterval(() => {
      this._purgeExpiredPinAttempts();
      let removed = false;
      for (const [id, client] of this.clients.entries()) {
        try {
          client.res.write(': ping\n\n');
        } catch {
          this.clients.delete(id);
          removed = true;
        }
      }
      if (removed) this._notifyClientsChange();
    }, 15000);

    return this.getStatus();
  }

  async stop() {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    for (const client of this.clients.values()) {
      try { client.res.end(); } catch {}
    }
    this.clients.clear();
    this._notifyClientsChange();

    if (this.server) {
      await new Promise((resolve) => {
        this.server.close(() => resolve());
      });
      this.server = null;
    }
    this.running = false;
    return this.getStatus();
  }
}

module.exports = { RemoteServer, getLocalIPv4Addresses };
