// Helpers puros para Deepgram Streaming en tiempo real (WebSocket PCM16 16kHz, estilo Zoom).

export function buildDeepgramStreamUrl({ model = 'nova-2', language = 'es' } = {}) {
  const params = new URLSearchParams({
    model: String(model || 'nova-2'),
    language: String(language || 'es'),
    smart_format: 'true',
    punctuate: 'true',
    interim_results: 'true',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    endpointing: '400',
  });
  return `wss://api.deepgram.com/v1/listen?${params.toString()}`;
}

export function float32ToInt16PCM(float32Input) {
  if (!float32Input || !float32Input.length) return new Int16Array(0);
  const out = new Int16Array(float32Input.length);
  for (let i = 0; i < float32Input.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32Input[i] || 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function parseDeepgramMessage(rawData) {
  try {
    const msg = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    const alt = msg?.channel?.alternatives?.[0];
    const text = String(alt?.transcript || '').replace(/\s+/g, ' ').trim();
    return {
      text,
      isFinal: Boolean(msg?.is_final),
      speechFinal: Boolean(msg?.speech_final),
    };
  } catch {
    return { text: '', isFinal: false, speechFinal: false };
  }
}
