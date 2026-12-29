import { existsSync, renameSync } from "node:fs";
import pLimit from "p-limit";
import type { ChannelConfig } from "../core/config.js";
import { durationOf } from "../core/ffmpeg.js";
import { ensureDir, type EpisodePaths } from "../core/paths.js";
import { ScenesFile, type Scene, type TimestampsFile } from "../core/types.js";
import { log, readJson } from "../core/util.js";
import { clipSeconds, getVideoProvider } from "../providers/video/index.js";
import { imageForScene } from "./s5-images.js";
import type { Stage } from "./types.js";

/** Escenas que llevan clip: las que tienen `videoPrompt`. El resto se monta con la ilustración animada. */
export const clipScenes = (file: ScenesFile): Scene[] => file.scenes.filter((s) => !!s.videoPrompt);

/** Segundos que se pedirán para una escena: duración real de la voz (o la estimada) más el fundido. */
export function requestedSeconds(cfg: ChannelConfig, scene: Scene, ts: TimestampsFile | null): number {
  const t = ts?.scenes.find((x) => x.id === scene.id);
  const voice = t ? t.end - t.start : (scene.estSeconds ?? cfg.target.sceneSecondsMax);
  return clipSeconds(cfg, voice + cfg.video.crossfadeSeconds);
}

/** Velocidad para que el clip cubra la escena: nunca se acelera; si se queda corto, se ralentiza. */
export const clipRate = (clip: number, needed: number) => Math.min(1, clip / needed);

export const clipsStage: Stage = {
  name: "clips",
  label: "Fase 5b — Clips de vídeo",
  requiresApproval: true,
  outputs: (c) => clipScenes(ScenesFile.parse(readJson(c.paths.scenes))).map((s) => c.paths.clip(s.id)),
  async run(ctx) {
    const { paths, cfg, cost } = ctx;
    const own = clipScenes(ScenesFile.parse(readJson(paths.scenes)));
    if (!own.length) {
      log.info("Ninguna escena tiene videoPrompt: se usarán las ilustraciones.");
      return;
    }
    const todo = own.filter((s) => (ctx.scene ? s.id === ctx.scene : ctx.force || !existsSync(paths.clip(s.id))));
    if (ctx.scene && !todo.length) throw new Error(`La escena ${ctx.scene} no existe o no tiene videoPrompt`);
    const noImage = todo.filter((s) => !existsSync(imageForScene(paths, s))).map((s) => s.id);
    if (noImage.length) throw new Error(`Faltan las imágenes de las escenas ${noImage.join(", ")}; ejecuta antes la fase images`);

    const ts = existsSync(paths.timestamps) ? readJson<TimestampsFile>(paths.timestamps) : null;
    const jobs = todo.map((s) => ({ scene: s, seconds: requestedSeconds(cfg, s, ts) }));
    const seconds = jobs.reduce((a, j) => a + j.seconds, 0);
    const perSecond = cfg.clips.provider === "mock" ? 0 : cfg.clips.usdPerSecond;
    // Los clips repetidos también se pagan: el gasto previo no se borra y cuenta para el límite.
    const spent = cost.byStage().clips ?? 0;
    const estimate = seconds * perSecond;
    log.info(`${jobs.length} clips, ${seconds} s (${cfg.clips.model}, ${cfg.clips.resolution}): ~${estimate.toFixed(2)} USD; ya gastados ${spent.toFixed(2)} USD`);
    if (spent + estimate > cfg.clips.maxUsdPerEpisode) {
      throw new Error(`Los clips llegarían a ${(spent + estimate).toFixed(2)} USD y el límite es ${cfg.clips.maxUsdPerEpisode} USD (clips.maxUsdPerEpisode en config/channel.json). No se ha generado nada.`);
    }

    ensureDir(paths.clipsDir);
    const provider = getVideoProvider(cfg);
    const limit = pLimit(cfg.clips.concurrency);
    const failed: number[] = [];
    let done = 0;
    await Promise.all(
      jobs.map(({ scene: s, seconds: secs }) =>
        limit(async () => {
          try {
            const tmp = paths.clip(s.id).replace(/\.mp4$/, ".part.mp4");
            await provider.generate(
              {
                imagePath: imageForScene(paths, s),
                prompt: `${s.videoPrompt!.trim().replace(/\.$/, "")}. ${cfg.clips.motionStyle}`,
                seconds: secs,
                seed: ctx.scene ? Math.floor(Math.random() * 1e9) : s.id * 7919,
              },
              tmp,
            );
            cost.add("clips", { provider: provider.name, description: `escena ${s.id}`, quantity: secs, unit: "s", usd: secs * perSecond });
            await durationOf(tmp); // un archivo dañado no llega a sustituir al bueno
            renameSync(tmp, paths.clip(s.id));
            log.info(`  [${++done}/${jobs.length}] escena ${s.id}: ${secs} s`);
          } catch (err) {
            failed.push(s.id);
            log.warn(`Escena ${s.id}: ${(err as Error).message}`);
          }
        }),
      ),
    );
    if (failed.length) throw new Error(`Fallaron ${failed.length} clips (escenas ${failed.join(", ")}). Vuelve a lanzar la fase: solo rehará los que faltan.`);
    log.ok(`${jobs.length} clips listos en 05-clips/`);
  },
};

/** Clip de una escena y velocidad a la que debe reproducirse, o null si usa ilustración. */
export async function clipForScene(paths: EpisodePaths, scene: Scene, needed: number): Promise<{ file: string; rate: number } | null> {
  if (!scene.videoPrompt) return null;
  const file = paths.clip(scene.id);
  if (!existsSync(file)) throw new Error(`Falta el clip de la escena ${scene.id}; ejecuta la fase clips`);
  return { file, rate: clipRate(await durationOf(file), needed) };
}
