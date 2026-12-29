import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fal } from "@fal-ai/client";
import type { ChannelConfig } from "../../core/config.js";
import { ffmpeg } from "../../core/ffmpeg.js";
import { PyWorker } from "../../core/pyworker.js";
import { retry } from "../../core/util.js";

/** Interfaz común: anima una imagen fija y devuelve un clip de vídeo. */
export interface ClipRequest {
  /** Imagen de partida (primer fotograma). */
  imagePath: string;
  prompt: string;
  /** Duración que se pide al modelo; usa `clipSeconds` para calcularla. */
  seconds: number;
  seed?: number;
}

export interface VideoProvider {
  readonly name: string;
  generate(req: ClipRequest, outPath: string): Promise<void>;
  /** Libera recursos al terminar la fase. */
  close?(): void;
}

/** Duraciones que admite cada familia de modelos y cómo se piden. */
interface ModelSpec {
  seconds(needed: number): number;
  input(cfg: ChannelConfig, req: ClipRequest, imageUrl: string): Record<string, unknown>;
}

const H3_MAX: ModelSpec = {
  // Entre 5 y 15 s, en segundos enteros para que el coste sea predecible.
  seconds: (n) => Math.min(15, Math.max(5, Math.ceil(n))),
  input: (cfg, req, image_url) => ({
    prompt: req.prompt,
    image_url,
    duration: req.seconds,
    resolution: cfg.clips.resolution,
    prompt_expansion_mode: "balanced",
    ...(req.seed !== undefined ? { seed: req.seed } : {}),
  }),
};

const KLING_25: ModelSpec = {
  // Solo 5 o 10 s: las escenas más largas se ralentizan en el montaje.
  seconds: (n) => (n <= 6 ? 5 : 10),
  input: (_cfg, req, image_url) => ({ prompt: req.prompt, image_url, duration: String(req.seconds) }),
};

export function modelSpec(model: string): ModelSpec {
  if (model.startsWith("minimax/h3-max")) return H3_MAX;
  if (model.startsWith("fal-ai/kling-video/v2.5-turbo/")) return KLING_25;
  throw new Error(`Modelo de clips no admitido: ${model}. Añádelo en src/providers/video/index.ts`);
}

/** Wan 2.2 genera tramos de 5 s; se encadenan los justos para no ralentizar por debajo de MIN_RATE (salvo maxSegments). */
const WAN_SEGMENT = 5;
const MIN_RATE = 0.65;

/** Segundos que se generarán para cubrir `needed` segundos de escena. */
export function clipSeconds(cfg: ChannelConfig, needed: number): number {
  if (cfg.clips.provider !== "local") return modelSpec(cfg.clips.model).seconds(needed);
  const segments = Math.ceil((needed * MIN_RATE) / WAN_SEGMENT);
  return WAN_SEGMENT * Math.min(cfg.clips.local.maxSegments, Math.max(1, segments));
}

class FalVideoProvider implements VideoProvider {
  readonly name = "fal";
  constructor(private cfg: ChannelConfig) {
    if (process.env.FAL_KEY) fal.config({ credentials: process.env.FAL_KEY });
    else if (process.env.PIPELINE_KEYS_VIA_PROXY !== "1") throw new Error("Falta FAL_KEY en .env");
  }

  async generate(req: ClipRequest, outPath: string) {
    const { model } = this.cfg.clips;
    const imageUrl = await retry("subida de imagen", () => fal.storage.upload(new Blob([readFileSync(req.imagePath)], { type: "image/png" })));
    // Sin reintento automático: cada intento puede cobrarse. Se relanza la fase y solo rehace lo que falta.
    const result = await fal.subscribe(model, { input: modelSpec(model).input(this.cfg, req, imageUrl), logs: false });
    const url = (result.data as { video?: { url?: string } }).video?.url;
    if (!url) throw new Error(`fal no devolvió vídeo (request ${result.requestId})`);
    const buf = await retry(`descarga del clip (request ${result.requestId})`, async () => {
      const r = await fetch(url);
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
      return Buffer.from(await r.arrayBuffer());
    });
    writeFileSync(outPath, buf);
  }
}

/** Wan 2.2 TI2V-5B en la tarjeta gráfica (Apache 2.0). Gratis, pero lento: minutos por cada tramo de 5 s. */
class LocalWanProvider implements VideoProvider {
  readonly name = "local-wan";
  private worker: PyWorker<{ ok: boolean; error?: string; seconds: number }>;
  constructor(cfg: ChannelConfig) {
    PyWorker.stopAll(); // la voz y las imágenes locales también ocupan la gráfica
    const l = cfg.clips.local;
    this.worker = new PyWorker({
      label: "Wan 2.2 local",
      python: (process.env.VIDEO_PYTHON || l.python).replace(/^~/, homedir()),
      script: "wan_worker.py",
      env: { WAN_MODEL: l.model, WAN_WIDTH: String(l.width), WAN_HEIGHT: String(l.height), WAN_STEPS: String(l.steps), WAN_OFFLOAD: l.offload, PYTHONUTF8: "1" },
      installHint: "Instala PyTorch con CUDA y scripts/requirements-wan.txt, e indica su Python en VIDEO_PYTHON.",
    });
  }
  async generate(req: ClipRequest, outPath: string) {
    await this.worker.request({ image: req.imagePath, prompt: req.prompt, segments: Math.round(req.seconds / WAN_SEGMENT), seed: req.seed ?? 0, out: outPath });
  }
  close() {
    this.worker.stop();
  }
}

/** Clip de prueba sin coste: acerca la imagen y le superpone un contador en movimiento. */
class MockVideoProvider implements VideoProvider {
  readonly name = "mock";
  async generate(req: ClipRequest, outPath: string) {
    await ffmpeg([
      "-loop", "1", "-framerate", "24", "-i", req.imagePath,
      "-f", "lavfi", "-i", "testsrc=s=192x108:r=24",
      "-filter_complex", "[0]scale=1344:768:force_original_aspect_ratio=increase,crop=1344:768[a];[a][1]overlay=40:40,format=yuv420p",
      "-t", String(req.seconds), "-c:v", "libx264", "-preset", "ultrafast", outPath,
    ]);
  }
}

export function getVideoProvider(cfg: ChannelConfig): VideoProvider {
  switch (cfg.clips.provider) {
    case "mock":
      return new MockVideoProvider();
    case "local":
      return new LocalWanProvider(cfg);
    case "fal":
      return new FalVideoProvider(cfg);
  }
}
