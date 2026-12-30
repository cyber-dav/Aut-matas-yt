import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pLimit from "p-limit";
import { durationOf, ffmpeg } from "../core/ffmpeg.js";
import { ensureDir, pad } from "../core/paths.js";
import {
  ScenesFile,
  type SceneTiming,
  type TimestampsFile,
  type WordTiming,
} from "../core/types.js";
import { countWords, fmtTime, log, readJson, writeJson } from "../core/util.js";
import { getTts, type Alignment } from "../providers/tts/index.js";
import type { Stage, StageCtx } from "./types.js";

interface SceneAudioMeta {
  id: number;
  text: string;
  seconds: number;
  words: WordTiming[]; // relativos al inicio de la escena
}

export const voiceStage: Stage = {
  name: "voice",
  label: "Fase 4 — Voz",
  requiresApproval: true,
  outputs: (c) => {
    // Hecha solo si existen la narración completa y el audio de TODAS las escenas actuales.
    const file = ScenesFile.parse(readJson(c.paths.scenes));
    return [
      c.paths.narration,
      c.paths.timestamps,
      ...file.scenes.flatMap((s) => [
        c.paths.audioScene(s.id),
        c.paths.audioSceneTs(s.id),
      ]),
    ];
  },
  async run(ctx) {
    const { paths, cfg, cost } = ctx;
    const file = ScenesFile.parse(readJson(paths.scenes));
    const tts = getTts(cfg);
    ensureDir(join(paths.audioDir, "scenes"));

    const todo = file.scenes.filter((s) =>
      ctx.scene
        ? s.id === ctx.scene
        : ctx.force ||
          !existsSync(paths.audioScene(s.id)) ||
          !existsSync(paths.audioSceneTs(s.id)),
    );
    if (!ctx.scene && ctx.force) cost.reset("voice");
    log.info(
      `Generando voz de ${todo.length}/${file.scenes.length} escenas (${cfg.voice.provider}, ${voiceLabel(cfg)})`,
    );

    const limit = pLimit(3);
    let done = 0;
    try {
      await Promise.all(
        todo.map((scene) =>
          limit(async () => {
            const idx = file.scenes.findIndex((s) => s.id === scene.id);
            const prev = file.scenes[idx - 1]?.narration;
            const next = file.scenes[idx + 1]?.narration;
            const meta = await synthesizeScene(
              ctx,
              scene.id,
              scene.narration,
              prev,
              next,
              tts,
            );
            done++;
            log.info(
              `  [${done}/${todo.length}] escena ${scene.id}: ${meta.seconds.toFixed(1)} s`,
            );
          }),
        ),
      );
    } finally {
      tts.close?.(); // libera la RAM del modelo de voz antes de las ilustraciones
    }
    if (todo.length) {
      const chars = todo.reduce((a, s) => a + cleanText(s.narration).length, 0);
      cost.add("voice", {
        provider: cfg.voice.provider,
        description: `TTS ${voiceLabel(cfg)} (${todo.length} escenas)`,
        quantity: chars,
        unit: "caracteres",
        usd:
          cfg.voice.provider !== "elevenlabs"
            ? 0
            : (chars / 1000) * cfg.pricing.elevenlabsTtsPer1kChars,
      });
    }
    await buildNarration(ctx, file);
  },
};

function voiceLabel(cfg: StageCtx["cfg"]): string {
  if (cfg.voice.provider === "kokoro")
    return `kokoro ${cfg.voice.kokoro.voice}`;
  if (cfg.voice.provider === "qwen3")
    return `qwen3 (clon de ${cfg.voice.qwen3.refAudio})`;
  return cfg.voice.modelId;
}

const cleanText = (t: string) =>
  t
    .replace(/\[pausa\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Genera una escena: trocea por [pausa], sintetiza cada trozo y los une con silencios. */
async function synthesizeScene(
  { paths, cfg }: StageCtx,
  id: number,
  narration: string,
  prev: string | undefined,
  next: string | undefined,
  tts: ReturnType<typeof getTts>,
): Promise<SceneAudioMeta> {
  const parts = narration
    .split(/\[pausa\]/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const tmpDir = ensureDir(join(paths.cacheDir, `voice-${pad(id)}`));
  const pieces: string[] = [];
  const words: WordTiming[] = [];
  let offset = 0;
  const silence = join(tmpDir, "pause.wav");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `anullsrc=r=44100:cl=mono`,
    "-t",
    String(cfg.voice.pauseSeconds),
    silence,
  ]);

  for (let i = 0; i < parts.length; i++) {
    const res = await tts.synthesize(parts[i], {
      previousText:
        [cleanText(prev ?? ""), ...parts.slice(0, i)].join(" ").trim() ||
        undefined,
      nextText:
        [...parts.slice(i + 1), cleanText(next ?? "")].join(" ").trim() ||
        undefined,
    });
    const raw = join(tmpDir, `part-${i}.raw.${res.format}`);
    const wav = join(tmpDir, `part-${i}.wav`);
    writeFileSync(raw, res.audio);
    await ffmpeg(["-i", raw, "-ar", "44100", "-ac", "1", wav]);
    const dur = await durationOf(wav);
    words.push(...alignmentToWords(res.alignment, offset));
    pieces.push(wav);
    offset += dur;
    if (i < parts.length - 1) {
      pieces.push(silence);
      offset += cfg.voice.pauseSeconds;
    }
  }
  const list = join(tmpDir, "list.txt");
  writeFileSync(list, pieces.map((p) => `file '${p}'`).join("\n"));
  await ffmpeg([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-ar",
    "44100",
    "-ac",
    "1",
    "-b:a",
    "192k",
    paths.audioScene(id),
  ]);
  const seconds = await durationOf(paths.audioScene(id));
  const meta: SceneAudioMeta = { id, text: narration, seconds, words };
  writeJson(paths.audioSceneTs(id), meta);
  return meta;
}

/** Agrupa caracteres con tiempos en palabras. */
export function alignmentToWords(a: Alignment, offset = 0): WordTiming[] {
  const out: WordTiming[] = [];
  let cur: WordTiming | null = null;
  for (let i = 0; i < a.characters.length; i++) {
    const ch = a.characters[i];
    if (/\s/.test(ch)) {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur)
      cur = { text: "", start: a.starts[i] + offset, end: a.ends[i] + offset };
    cur.text += ch;
    cur.end = a.ends[i] + offset;
  }
  if (cur) out.push(cur);
  return out;
}

/** Une las escenas en narration.wav (con una pausa corta entre escenas) y escribe timestamps.json. */
export async function buildNarration(
  { paths, cfg }: StageCtx,
  file: ScenesFile,
) {
  // Todo se decodifica a WAV PCM idéntico (44,1 kHz, mono, 16 bits) antes de unir: el demuxer «concat»
  // de ffmpeg descarta en silencio los trozos de otro formato (antes se perdían las pausas entre escenas).
  const tmp = ensureDir(join(paths.cacheDir, "narration"));
  const SR = 44100;
  const gapSamples = Math.round(cfg.voice.sceneGapSeconds * SR);
  const gap = join(tmp, "gap.wav");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `anullsrc=r=${SR}:cl=mono`,
    "-t",
    String(gapSamples / SR),
    "-c:a",
    "pcm_s16le",
    gap,
  ]);
  const pieces: string[] = [];
  const scenes: SceneTiming[] = [];
  let t = 0;
  for (const s of file.scenes) {
    if (!existsSync(paths.audioSceneTs(s.id)))
      throw new Error(`Falta el audio de la escena ${s.id}`);
    const meta = readJson<SceneAudioMeta>(paths.audioSceneTs(s.id));
    const wav = join(tmp, `${pad(s.id)}.wav`);
    await ffmpeg([
      "-i",
      paths.audioScene(s.id),
      "-ar",
      String(SR),
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      wav,
    ]);
    const audioSeconds = await durationOf(wav); // duración real decodificada
    const dur = audioSeconds + gapSamples / SR;
    scenes.push({
      id: s.id,
      start: t,
      end: t + dur,
      audioSeconds,
      words: meta.words.map((w) => ({
        text: w.text,
        start: w.start + t,
        end: w.end + t,
      })),
    });
    pieces.push(wav, gap);
    t += dur;
  }
  const list = join(tmp, "list.txt");
  writeFileSync(list, pieces.map((p) => `file '${p}'`).join("\n"));
  await ffmpeg([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-c:a",
    "pcm_s16le",
    paths.narration,
  ]);
  const total = await durationOf(paths.narration);
  if (Math.abs(total - t) > 0.1) {
    throw new Error(
      `narration.wav dura ${total.toFixed(2)} s pero la suma de escenas es ${t.toFixed(2)} s: la línea de tiempo no cuadraría con la voz.`,
    );
  }
  const ts: TimestampsFile = { totalSeconds: total, scenes };
  writeJson(paths.timestamps, ts);

  const words = file.scenes.reduce((a, s) => a + countWords(s.narration), 0);
  const wpm = words / (total / 60);
  const videoSeconds = total + cfg.video.introSeconds + cfg.video.outroSeconds;
  log.ok(
    `narration.wav: ${fmtTime(total)} de voz (${wpm.toFixed(0)} palabras/min) → vídeo ≈ ${fmtTime(videoSeconds)}`,
  );
  checkDuration(cfg, videoSeconds, wpm);
}

function checkDuration(
  cfg: StageCtx["cfg"],
  videoSeconds: number,
  wpm: number,
) {
  const { minSeconds, maxSeconds } = cfg.target;
  if (videoSeconds >= minSeconds && videoSeconds <= maxSeconds) return;
  const target = (minSeconds + maxSeconds) / 2;
  const deltaWords = Math.round(((target - videoSeconds) / 60) * wpm);
  log.warn(
    `Duración fuera de rango (${fmtTime(minSeconds)}–${fmtTime(maxSeconds)}): ${fmtTime(videoSeconds)}. ` +
      (deltaWords > 0
        ? `Amplía el guion unas ${deltaWords} palabras`
        : `Recorta el guion unas ${-deltaWords} palabras`) +
      ` (a ${wpm.toFixed(0)} palabras/min). Ajusta también target.wordsMin/wordsMax en config/channel.json.`,
  );
}
