// Utilidades compartidas para las interfaces web remotas de Vision ICLVD
// (remote-ui.html, pastor-ui.html, stream-overlay.html).
// Cero dependencias externas, compatible con navegadores móviles y OBS Browser Source.
(function (global) {
  const PIN_STORAGE_KEY = 'iclvd_remote_pin';

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function getStoredPin() {
    try {
      return localStorage.getItem(PIN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }

  function setStoredPin(pin) {
    try {
      if (pin) localStorage.setItem(PIN_STORAGE_KEY, String(pin));
      else localStorage.removeItem(PIN_STORAGE_KEY);
    } catch {}
  }

  function buildAuthHeaders(extraHeaders) {
    const headers = Object.assign({}, extraHeaders || {});
    const pin = getStoredPin();
    if (pin) headers['X-ICLVD-Pin'] = pin;
    return headers;
  }

  function showToast(msg, durationMs) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      el.style.display = 'none';
    }, durationMs || 2400);
  }

  function flashBtnConfirm(btn, confirmLabel, durationMs) {
    if (!btn) return;
    const origText = btn.dataset.origText || btn.textContent;
    btn.dataset.origText = origText;
    btn.textContent = confirmLabel;
    btn.style.background = 'rgba(16,185,129,0.28)';
    btn.style.borderColor = 'rgba(52,211,153,0.6)';
    btn.style.color = '#ecfdf5';
    clearTimeout(btn._confirmTimer);
    btn._confirmTimer = setTimeout(function () {
      btn.textContent = origText;
      btn.style.background = '';
      btn.style.borderColor = '';
      btn.style.color = '';
    }, durationMs || 1800);
  }

  function connectSse(options) {
    const opts = options || {};
    const role = encodeURIComponent(opts.role || 'remote');
    const pin = opts.pin !== undefined ? opts.pin : getStoredPin();
    const retryMs = Number(opts.retryMs) || 2500;
    const qs = pin ? '?role=' + role + '&pin=' + encodeURIComponent(pin) : '?role=' + role;
    const es = new EventSource('/api/events' + qs);
    const events = opts.events || {};
    Object.keys(events).forEach(function (name) {
      if (typeof events[name] === 'function') {
        es.addEventListener(name, events[name]);
      }
    });
    if (typeof opts.onError === 'function') {
      es.onerror = function () {
        opts.onError(es);
      };
    } else {
      es.onerror = function () {
        es.close();
        setTimeout(function () {
          connectSse(opts);
        }, retryMs);
      };
    }
    return es;
  }

  global.ICLVDCommon = {
    PIN_STORAGE_KEY,
    escapeHtml,
    getStoredPin,
    setStoredPin,
    buildAuthHeaders,
    showToast,
    flashBtnConfirm,
    connectSse,
  };
})(window);
