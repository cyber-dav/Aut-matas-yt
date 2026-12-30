import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ROOT } from "./paths.js";

const ChannelConfig = z.object({
  channel: z.object({
    name: z.string(),
    tagline: z.string(),
    language: z.string(),
    audience: z.string(),
    tone: z.string(),
    topic: z.string(),
  }),
  /** Colores del montaje, las miniaturas y los Shorts, y frase de la pantalla final. */
  theme: z.object({
    background: z.string(),
    paper: z.string(),
    muted: z.string(),
    accent: z.string(),
    highlight: z.string(),
    outroText: z.string(),
    /** Rótulos de fecha y lugar: texto fino o cartucho de cómic. */
    labelStyle: z.enum(["line", "caption"]).default("line"),
  }),
  target: z.object({
    minutes: z.number(),
    minSeconds: z.number(),
    maxSeconds: z.number(),
    wordsMin: z.number(),
    wordsMax: z.number(),
    sceneSecondsMin: z.number(),
    sceneSecondsMax: z.number(),
  }),
  llm: z.object({
    provider: z.enum(["anthropic"]),
    model: z.string(),
    effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
    maxWebSearches: z.number(),
  }),
  voice: z.object({
    provider: z.enum(["qwen3", "kokoro", "elevenlabs", "mock"]),
    qwen3: z.object({
      python: z.string(),
      model: z.string(),
      designModel: z.string(),
      language: z.string(),
      refAudio: z.string(),
      voiceDescription: z.string(),
      seed: z.number(),
    }),
    kokoro: z.object({ voice: z.string(), speed: z.number(), lang: z.string(), modelDir: z.string() }),
    voiceId: z.string(),
    modelId: z.string(),
    languageCode: z.string(),
    stability: z.number(),
    similarityBoost: z.number(),
    style: z.number(),
    speed: z.number(),
    outputFormat: z.string(),
    pauseSeconds: z.number(),
    sceneGapSeconds: z.number(),
  }),
  images: z.object({
    provider: z.enum(["local", "fal", "mock"]),
    local: z.object({ python: z.string(), steps: z.number(), styleShort: z.string() }),
    model: z.string(),
    width: z.number(),
    height: z.number(),
    concurrency: z.number(),
    styleBible: z.string(),
    styleBibleEn: z.string(),
    negative: z.string(),
    thumbnailBoost: z.string(),
  }),
  clips: z.object({
    provider: z.enum(["local", "fal", "mock"]),
    model: z.string(),
    resolution: z.enum(["480P", "768P", "1080P"]),
    usdPerSecond: z.number().positive(),
    maxUsdPerEpisode: z.number().positive(),
    concurrency: z.number().int().positive(),
    motionStyle: z.string(),
  }),
  music: z.object({
    provider: z.enum(["synth", "elevenlabs", "library"]),
    modelId: z.string(),
    basePrompt: z.string(),
    trackSeconds: z.number(),
    fallbackDir: z.string(),
    duckDb: z.number(),
    musicFreeLufs: z.number(),
    voiceLufs: z.number(),
    finalLufs: z.number(),
    commercialUseConfirmed: z.boolean(),
  }),
  sfx: z.object({
    enabled: z.boolean(),
    modelId: z.string(),
    maxPerEpisode: z.number(),
  }),
  video: z.object({
    width: z.number(),
    height: z.number(),
    fps: z.number(),
    introSeconds: z.number(),
    outroSeconds: z.number(),
    crossfadeSeconds: z.number(),
    subtitleMaxCharsPerLine: z.number(),
  }),
  shorts: z.object({
    count: z.number().min(1).max(3),
    minSeconds: z.number(),
    maxSeconds: z.number(),
  }),
  pricing: z.object({
    elevenlabsTtsPer1kChars: z.number(),
    elevenlabsMusicPerMinute: z.number(),
    elevenlabsSfxPerGeneration: z.number(),
    falPerImage: z.number(),
    anthropicInputPerMTok: z.number(),
    anthropicOutputPerMTok: z.number(),
    anthropicWebSearchPer1k: z.number(),
  }).passthrough(),
});

export type ChannelConfig = z.infer<typeof ChannelConfig>;

const cache = new Map<string, ChannelConfig>();

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function merge(base: Json, over: Json): Json {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(out[k]) ? merge(out[k], v) : v;
  return out;
}

/**
 * Carga config/channel.json (Folio enterrado) y, si el episodio es de otro canal, le aplica encima
 * config/channels/<canal>.json, que solo contiene lo que cambia. PIPELINE_MOCK=1 sustituye voz, imágenes y música por generadores locales (sin APIs).
 */
export function loadConfig(channel = ""): ChannelConfig {
  const cached = cache.get(channel);
  if (cached) return cached;
  let raw: Json = JSON.parse(readFileSync(join(ROOT, "config", "channel.json"), "utf8"));
  if (channel) {
    const file = join(ROOT, "config", "channels", `${channel}.json`);
    if (!existsSync(file)) throw new Error(`No existe la configuración del canal: config/channels/${channel}.json`);
    raw = merge(raw, JSON.parse(readFileSync(file, "utf8")));
  }
  const cfg = ChannelConfig.parse(raw);
  if (process.env.PIPELINE_MOCK === "1") {
    if (cfg.voice.provider === "elevenlabs") cfg.voice.provider = "mock"; // las voces locales (gratis) se mantienen
    if (cfg.images.provider === "fal") cfg.images.provider = "mock";
    cfg.clips.provider = "mock"; // sin gráfica ni coste
    if (cfg.music.provider === "elevenlabs") cfg.music.provider = "library";
  }
  cache.set(channel, cfg);
  return cfg;
}
