# Proxy Seguro de IA — Vision ICLVD Pro

Este Cloudflare Worker permite ofrecer **IA en la nube integrada** para iglesias con plan **Vision Pro** **sin exponer jamás tus claves API dentro del instalador `.exe` ni en GitHub**.

## Arquitectura
- **Gratis:** Whisper Local offline (ilimitado) o cada iglesia ingresa su propia clave (BYOK).
- **Pro:** Vision ICLVD envía audio/resúmenes a este proxy con su `token` de licencia. El proxy guarda las claves API cifradas en el servidor y aplica:
  - Autenticación por licencia (`Authorization: Bearer <token>`) en tiempo constante.
  - Límite de peticiones por minuto (`429`) por iglesia.
  - Rotación y fallback automático:
    - **STT:** Groq (`whisper-large-v3-turbo`) → OpenAI (`whisper-1`).
    - **Resumen LLM:** Google Gemini (`gemini-2.0-flash`) → Groq (`llama-3.3-70b-versatile`) → OpenAI (`gpt-4o-mini`).
  - Límite de tamaño de payload (`413`) y timeouts estrictos (`12s` / `25s`).

## Despliegue en 5 minutos (Cloudflare Workers)
```bash
cd cloud/ai-proxy
npx wrangler login

# Guarda tus claves de forma cifrada (nunca en código):
npx wrangler secret put PRO_LICENSE_TOKENS   # Ej: iglesia-central-abc123,iglesia-norte-xyz789
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY       # Opcional
npx wrangler secret put OPENAI_API_KEY       # Opcional

# Publica el proxy:
npx wrangler deploy
```

## Cómo conectarlo desde Vision ICLVD
En el **Asistente de Audio → Configuración Cloud**:
- **URL Whisper:** `https://tu-worker.workers.dev/api/ai/transcribe`
- **API Key:** el **token de licencia Pro** de esa iglesia (no tu clave real de Groq/Gemini/OpenAI).

## Nota para producción global
El límite de tasa incluido usa memoria del *isolate* (suficiente para arrancar). Cuando superes decenas de iglesias simultáneas, reemplaza `rateBuckets` por **Cloudflare KV** o **Durable Objects** para llevar cuotas mensuales exactas por iglesia.
