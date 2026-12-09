import { pipeline, env } from '@xenova/transformers';

// Configuración 100% WebAssembly / Cache API (sin binarios nativos)
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

const DEFAULT_MODEL = 'Xenova/whisper-tiny';
let transcriberPromise = null;
let loadedModelId = null;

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

self.onmessage = async (event) => {
  const { type, id, audio, language = 'spanish', model = DEFAULT_MODEL } = event.data || {};

  if (type === 'warmup') {
    try {
      self.postMessage({ type: 'status', status: 'loading' });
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
    try {
      const transcriber = await getTranscriber(model);
      const pcm = audio instanceof Float32Array ? audio : new Float32Array(audio || 0);
      if (!pcm.length) {
        self.postMessage({ type: 'result', id, text: '' });
        return;
      }

      const result = await transcriber(pcm, {
        language: language === 'en' ? 'english' : 'spanish',
        task: 'transcribe',
        chunk_length_s: 15,
        stride_length_s: 2,
        return_timestamps: false,
      });

      const text = String(result?.text || '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      self.postMessage({ type: 'result', id, text });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id,
        error: err?.message || 'Error transcribiendo audio local',
      });
    }
  }
};
