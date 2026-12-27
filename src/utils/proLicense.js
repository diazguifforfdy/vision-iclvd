// Utilidades de licencia Vision Pro (el proxy Cloudflare valida el token en servidor).
export const VISION_PRO_PROXY_BASE =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_VISION_PRO_PROXY_BASE) ||
  'https://vision-iclvd-ai-proxy.diazguiffor.workers.dev';
export const VISION_PRO_TRANSCRIBE_URL = `${VISION_PRO_PROXY_BASE}/api/ai/transcribe`;
export const VISION_PRO_SUMMARIZE_URL = `${VISION_PRO_PROXY_BASE}/api/ai/summarize`;
export const VISION_PRO_TRANSLATE_URL = `${VISION_PRO_PROXY_BASE}/api/ai/translate`;

const STORAGE_KEY = 'vision_pro_license_token';

export function getProLicenseToken() {
  try {
    return (window.localStorage.getItem(STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setProLicenseToken(token) {
  try {
    const clean = String(token || '').trim();
    if (clean) {
      window.localStorage.setItem(STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent('vision-pro-license-changed', { detail: { active: Boolean(clean) } }));
    return clean;
  } catch {
    return '';
  }
}

export function clearProLicenseToken() {
  return setProLicenseToken('');
}

export function isProLicenseConfigured() {
  return Boolean(getProLicenseToken());
}
