# Pipeline «Historia oscura y misterios históricos»

Convierte un tema histórico en un vídeo de YouTube de ~12 min listo para subir **a mano**: investigación con fuentes, guion, escenas, voz (ElevenLabs), ilustraciones (fal.ai / Flux), música, montaje (Remotion), miniaturas, metadatos con capítulos reales, 2–3 Shorts y un informe de calidad. El pipeline **no publica** en YouTube.

## Requisitos

- Node.js ≥ 20 y **ffmpeg** (con `ffprobe`) en el PATH.
- Remotion descarga su navegador (Chrome Headless Shell) la primera vez que renderiza. Si tu red no lo permite, indica uno con `REMOTION_BROWSER_EXECUTABLE`.
- **Voz del narrador (por defecto): Qwen3-TTS**, de la skill de la comunidad `qwen3-tts-mlx` (agiseek/agent-skills). Es local, gratis y sin clave. La voz se **diseña con una descripción** («hombre mayor, voz muy grave, cálida, dicción perfecta») y luego se **clona** en cada escena, así siempre suena idéntica. Para instalarla: `npm run setup:voice:qwen3` (Python 3.12 y SoX; la primera vez descarga ~8 GB de modelos de Hugging Face). Después: `npm run voice:design -- --seed 7` hasta que te guste.
  - Alternativa ligera: **Kokoro-82M** (skill `media-use` de HyperFrames), con `npm run setup:voice` y `voice.provider: "kokoro"`. Es más rápida pero menos grave.
- Cuentas y claves de API:

| Variable | Para qué | Dónde |
|---|---|---|
| `ANTHROPIC_API_KEY` | Investigación con búsqueda web, guion, escenas, miniaturas (texto), metadatos y selección de Shorts | console.anthropic.com |
| `ELEVENLABS_API_KEY` | Música y efectos (y voz, si eliges `voice.provider: "elevenlabs"`) | elevenlabs.io → Profile → API keys |
| `FAL_KEY` | Ilustraciones (Flux 2) | fal.ai → Dashboard → Keys |

```bash
npm install
cp .env.example .env   # y rellena las claves
npm test               # pruebas unitarias
npm run test:e2e       # producción completa simulada (sin APIs ni coste)
```

## Uso

```bash
# 1) Investigación + guion + escenas. Se detiene para que revises.
npm run new -- "El hombre lobo de Allariz: el asesino que juró transformarse en bestia"

# 2) Revisa y edita episodes/<slug>/01-research.md, 02-script.md y 03-scenes.json.
#    Si cambias el guion:  npm run stage -- <slug> scenes
touch episodes/<slug>/APPROVED

# 3) Producción completa (solo funciona si existe APPROVED)
npm run produce -- <slug>
npm run produce -- <slug> --from render     # reanudar desde una fase

# Rehacer una sola fase o una escena
npm run stage -- <slug> images --scene 14             # otra variante de la imagen 14
npm run stage -- <slug> images --scene 14 --cascade   # … y re-renderiza lo que depende de ella
npm run stage -- <slug> voice --scene 7 --cascade
```

Fases: `research`, `script`, `scenes` · `voice`, `images`, `clips`, `music`, `mix`, `render`, `thumbnails`, `metadata`, `shorts`, `qa`.

Cada fase es **idempotente**: si su salida existe, se salta (usa `--force` para rehacerla). Si algo falla, vuelve a lanzar el mismo comando y seguirá desde ahí. En imágenes y voz solo se regeneran las escenas que faltan.

## Qué genera cada episodio

```
episodes/<slug>/
  00-brief.json        tema, ángulo, fecha
  01-research.md       hechos documentados / en disputa / leyendas, con URLs
  01-sources.json      URLs citadas y consultadas
  02-script.md         guion narrado (1.650–1.850 palabras, marcas [pausa])
  03-scenes.json       escenas: narración, prompt de imagen, cámara, rótulo, capítulo
  04-audio/            voz por escena, narration.wav, timestamps.json, music.mp3, mix.wav
  05-images/           ilustraciones 2048×1152
  05-clips/            clips de vídeo de las escenas con videoPrompt
  06-render/           video.mp4 (H.264 + AAC, 1080p30), subtitles.srt, timeline.json
  07-thumbnail/        thumb-1..3.jpg (1280×720)
  08-metadata.md       5 títulos, descripción con capítulos reales y fuentes, etiquetas, hashtags
  09-shorts/           short-1..3.mp4 (1080×1920, 40–58 s)
  APPROVED             lo creas tú
  cost.json            coste estimado por fase
  QA.md                informe de calidad
```

Se versionan en git los textos (brief, investigación, guion, escenas, metadatos, QA, costes). El audio, las imágenes y los vídeos no se suben (ver `.gitignore`).

## Cómo funciona (resumen técnico)

- **Investigación / guion / escenas**: API de Claude (`claude-opus-5-5`, pensamiento adaptativo) con búsqueda web en servidor. Las escenas salen como JSON validado con Zod. El guion se reintenta si no cae en el rango de palabras.
- **Voz**: tres proveedores con la misma interfaz (`voice.provider`):
  - `qwen3` (por defecto): clona la voz de referencia `assets/voice/narrador.wav`, creada con VoiceDesign. En CPU genera unas 6 veces más lento que tiempo real (~70 min por episodio); con GPU o en Mac con Apple Silicon va mucho más rápido.
  - `kokoro`: local y gratis, voces en español `em_alex`, `em_santa` y `ef_dora`.
  - Las voces locales no dan timestamps: se sintetiza frase a frase (los límites de frase son exactos) y las palabras se reparten dentro de la zona con voz de cada frase.
  - `elevenlabs`: más natural, con `convertWithTimestamps` por escena.

  Con cualquiera de los dos: Las `[pausa]` se convierten en silencios reales (`voice.pauseSeconds`) y se envían `previous_text`/`next_text` para que la entonación sea continua. A partir de los timestamps por carácter se calculan las palabras, los subtítulos y la duración real de cada escena. Al terminar avisa si el vídeo no cae entre 11:00 y 13:00 y propone cuántas palabras recortar o añadir.
- **Imágenes**: interfaz `ImageProvider` (`src/providers/image/`). fal.ai es el proveedor por defecto; para cambiarlo, añade una clase y cámbialo en `config/channel.json`. La biblia de estilo y las prohibiciones se añaden a todos los prompts. Hay concurrencia limitada y reintentos.
- **Clips de vídeo** (opcional, `src/providers/video/`): las escenas con `videoPrompt` en `03-scenes.json` se animan a partir de su ilustración. `clips.provider` en `config/channel.json` elige el origen. `local` (por defecto) importa clips hechos gratis en un PC con [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (`sd-cli`) y Wan 2.2: la fase escribe `05-clips/jobs.json` (imagen, prompt, semilla y archivo de salida de cada escena, por `clipPriority`), se generan los `05-clips/NNN.webm` y al relanzarla los importa. Si falta alguno, esa escena usa la ilustración. Un clip más corto que su escena se ralentiza hasta 0,6× y antes se ve la ilustración de la que nace. `fal` usa fal.ai y es de pago: calcula el coste antes de empezar y se detiene sin gastar si supera `clips.maxUsdPerEpisode`. No se rehace en cascada; para repetir uno: `npm run stage -- <slug> clips --scene 14`. Las escenas sin `videoPrompt` siguen usando la ilustración con movimiento de cámara.
- **Música**: ElevenLabs Music (instrumental, 5 min) en bucle con fundido cruzado. Si falla, usa una pista de `assets/music/`.
- **Mezcla** (ffmpeg): la voz se normaliza en dos pasadas. La música baja **20 dB respecto a la voz** mientras se narra, con una envolvente calculada a partir de los tiempos reales, y suena más en la intro y la outro. El resultado final queda a **−14 LUFS**, con pico real ≤ −1,5 dBTP.
- **Montaje** (Remotion, `remotion/`): Ken Burns según `camera`, fundidos de 0,5 s, subtítulos quemados de 2 líneas como máximo, rótulos de fecha/lugar, intro de 3 s y outro de 10 s con huecos para las tarjetas finales. Para previsualizar: `npm run studio`.
- **QA**: duración, formato, nivel de audio, escenas sin imagen o audio, desfase voz/subtítulos, nombres y cifras del guion que no aparecen en la investigación, miniaturas, Shorts y coste total. Si algo falla, `produce` termina con error.

## Producir sin claves de API (todo en local)

Con `voice.provider: "qwen3"`, `images.provider: "local"` y `music.provider: "synth"` el vídeo se produce sin ninguna clave:

- **Imágenes**: SDXL 1.0 + SDXL-Lightning de 4 pasos (licencia CreativeML OpenRAIL++-M, permite uso comercial). Se instala con `npm run setup:images:local` (~10 GB). Sin GPU tarda alrededor de 1 minuto por imagen.
- **Música**: `scripts/ambient_music.py` compone por síntesis una pista *dark ambient* original (drones de cuerda en re menor, piano lejano, viento y reverb), con una semilla distinta por episodio. No usa modelos ni muestras de terceros. No se usa MusicGen porque su licencia no permite uso comercial.
- **Textos sin la API de Claude**: si en la carpeta del episodio existen `07-thumbnail-plan.json`, `08-metadata-plan.json` o `09-shorts-plan.json`, se usan en lugar de pedírselos a Claude. Las fases 1–3 (`01-research.md`, `02-script.md`, `03-scenes.json`) también pueden escribirse a mano; el piloto se hizo así.

## Configuración (`config/channel.json`)

**Varios canales.** `config/channel.json` es el de Folio enterrado y la base de los demás. Cada canal nuevo tiene un `config/channels/<canal>.json` solo con lo que cambia (nombre, voz, estilo de imagen, colores en `theme`…). El episodio indica su canal en `channel` dentro de `00-brief.json`, o al crearlo: `npm run new -- "tema" --channel mental-growth`. Voz del canal: `npm run voice:design -- --channel mental-growth --seed 7`.

Nombre del canal, voz (`voiceId`, modelo, estabilidad, velocidad), biblia de estilo visual, prompt base de la música, duración objetivo, rango de palabras, tipografías y colores (en `remotion/components/Text.tsx`) y precios para la estimación de costes.

> Canal: **Folio enterrado**. Voz: narrador masculino mayor, muy grave y cálido, diseñado con Qwen3-TTS (`voice.qwen3.voiceDescription`, referencia en `assets/voice/narrador.wav`).

**Música y monetización**: `music.commercialUseConfirmed` está en `false`. Antes de monetizar, comprueba en las condiciones de ElevenLabs que tu plan permite el uso comercial de la música generada y cámbialo a `true`. Mientras siga en `false`, el pipeline te avisa en cada episodio.

## Costes aproximados por episodio (USD)

| Concepto | Estimación |
|---|---|
| Claude: investigación (≈25 búsquedas) + guion + escenas + metadatos/Shorts/miniaturas | 2 – 4 |
| Voz local (Qwen3-TTS o Kokoro) | 0 |
| Voz con ElevenLabs (≈11.000 caracteres), si la eliges | 1,5 – 3 (o créditos de tu suscripción) |
| ElevenLabs música (5 min) | 2 – 4 (según plan) |
| fal.ai Flux 2 (≈45–55 ilustraciones + 3 fondos de miniatura) | 1,5 – 2,5 |
| **Total** | **≈ 5 – 10** con voz local (≈ 7 – 13 con voz de ElevenLabs) |

Las cifras reales de cada episodio quedan en `cost.json` y en `QA.md`. Los precios de referencia están en `config/channel.json → pricing`; actualízalos con los de tu plan.

## Tiempos

En una máquina de 4 núcleos sin GPU, el render de 12 min tarda unos 16 min (~23 fps). Puedes ajustar los hilos con `REMOTION_CONCURRENCY`.

## Antes de subir a YouTube

- Revisa `QA.md` y `08-metadata.md`.
- Marca «Contenido alterado o sintético» en YouTube Studio si corresponde.
- Sube `subtitles.srt`.
- Añade las tarjetas finales.

## Skills de Claude Code instaladas (`.claude/skills/`)

`qwen3-tts-mlx` (de agiseek/agent-skills; motor de la voz del narrador), `media-use` (de heygen-com/hyperframes; motor Kokoro), `text-to-speech`, `speech-to-text`, `music` y `sound-effects` (de elevenlabs/skills), y `fal-models-catalog`, `fal-prompting` y `fal-media` (de fal-ai-community/skills). La skill `fal-generate` que pedía el encargo no existe en ese repositorio. Son solo instrucciones en Markdown, sin scripts. Las versiones están fijadas en `skills-lock.json`.
