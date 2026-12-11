import { pipeline, env } from '@xenova/transformers';

// Configuración 100% WebAssembly / Cache API (offline tras la primera carga, sin binarios nativos)
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.simd = true;
  const workerSelf = typeof self !== 'undefined' ? self : null;
  const canUseThreads =
    typeof SharedArrayBuffer !== 'undefined' && Boolean(workerSelf?.crossOriginIsolated);
  const cores = Number(workerSelf?.navigator?.hardwareConcurrency) || 2;
  env.backends.onnx.wasm.numThreads = canUseThreads
    ? Math.min(4, Math.max(1, cores - 1))
    : 1;
}

const DEFAULT_MODEL = 'Xenova/whisper-tiny';
let transcriberPromise = null;
let loadedModelId = null;

// Alucinaciones típicas de Whisper cuando entra aire o silencio residual
export const HALLUCINATION_RE =
  /^(?:subt[ií]tulos?\s+(?:realizados?|por|de)\b.*|amara\.org.*|gracias\s+por\s+ver.*|suscr[ií]bete.*|¡?gracias!?|\.+)$/i;

export function prepareSpeechPcm(rawPcm) {
  let peak = 0;
  for (let i = 0; i < rawPcm.length; i += 2) {
    const abs = Math.abs(rawPcm[i]);
    if (abs > peak) peak = abs;
  }
  // Descarta silencio casi puro sin ejecutar inferencia ONNX
  if (peak < 0.004) return null;

  // Normalización suave cuando la voz entra baja desde consola USB o micrófono lejano
  if (peak >= 0.012 && peak < 0.35) {
    const gain = Math.min(3.2, 0.62 / peak);
    const out = new Float32Array(rawPcm.length);
    for (let i = 0; i < rawPcm.length; i += 1) {
      const v = rawPcm[i] * gain;
      out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return out;
  }
  return rawPcm;
}

function getTranscriber(modelId = DEFAULT_MODEL) {
  if (transcriberPromise && loadedModelId === modelId) {
    return transcriberPromise;
  }
  loadedModelId = modelId;
  transcriberPromise = pipeline('automatic-speech-recognition', modelId, {
    quantized: true,
    progress_callback: (progress) => {
      self.postMessage({ type: 'progress', progress });
    },
  }).catch((err) => {
    transcriberPromise = null;
    loadedModelId = null;
    throw err;
  });
  return transcriberPromise;
}

if (typeof self !== 'undefined') {
  self.onmessage = async (event) => {
  const { type, id, audio, language = 'spanish', model = DEFAULT_MODEL } = event.data || {};

  if (type === 'warmup') {
    try {
      self.postMessage({ type: 'status', status: 'loading', model });
      await getTranscriber(model);
      self.postMessage({ type: 'status', status: 'ready', model });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id,
        error: err?.message || 'Error inicializando Whisper IA local',
      });
    }
    return;
  }

  if (type === 'transcribe') {
    const t0 = performance.now();
    try {
      const rawPcm = audio instanceof Float32Array ? audio : new Float32Array(audio || 0);
      const audioDurationSec = rawPcm.length / 16000;
      const audioMs = Math.round(audioDurationSec * 1000);

      if (!rawPcm.length || audioDurationSec < 0.22) {
        self.postMessage({ type: 'result', id, text: '', inferenceMs: 0, audioMs, model });
        return;
      }

      const pcm = prepareSpeechPcm(rawPcm);
      if (!pcm) {
        self.postMessage({ type: 'result', id, text: '', inferenceMs: 0, audioMs, model });
        return;
      }

      const transcriber = await getTranscriber(model);
      // Limita tokens generados según duración real del clip para evitar bucles largos del decodificador
      const maxNewTokens = Math.min(76, Math.max(18, Math.ceil(audioDurationSec * 11)));

      const result = await transcriber(pcm, {
        language: language === 'en' ? 'english' : 'spanish',
        task: 'transcribe',
        chunk_length_s: 0,
        return_timestamps: false,
        num_beams: 1,
        do_sample: false,
        max_new_tokens: maxNewTokens,
      });

      let text = String(result?.text || '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (HALLUCINATION_RE.test(text)) {
        text = '';
      }

      const inferenceMs = Math.round(performance.now() - t0);
      self.postMessage({ type: 'result', id, text, inferenceMs, audioMs, model });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id,
        error: err?.message || 'Error transcribiendo audio local',
      });
      }
    }
  };
}
