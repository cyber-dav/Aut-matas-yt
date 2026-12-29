import { existsSync, renameSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import pLimit from "p-limit";
import type { ChannelConfig } from "../core/config.js";
import { durationOf, ffmpeg } from "../core/ffmpeg.js";
import { ensureDir, type EpisodePaths } from "../core/paths.js";
import { ScenesFile, type Scene, type TimestampsFile } from "../core/types.js";
import { log, readJson, writeJson } from "../core/util.js";
import { clipSeconds, getVideoProvider } from "../providers/video/index.js";
import { imageForScene } from "./s5-images.js";
import type { Stage, StageCtx } from "./types.js";

/** Escenas que llevan clip: las que tienen `videoPrompt`. El resto se monta con la ilustración animada. */
export const clipScenes = (file: ScenesFile): Scene[] => file.scenes.filter((s) => !!s.videoPrompt);

/** Segundos que se pedirán para una escena: duración real de la voz (o la estimada) más el fundido. */
export function requestedSeconds(cfg: ChannelConfig, scene: Scene, ts: TimestampsFile | null): number {
  const t = ts?.scenes.find((x) => x.id === scene.id);
  const voice = t ? t.end - t.start : (scene.estSeconds ?? cfg.target.sceneSecondsMax);
  return clipSeconds(cfg, voice + cfg.video.crossfadeSeconds);
}

/** Por debajo de esta velocidad la cámara lenta se nota demasiado. */
const MIN_RATE = 0.6;

/**
 * Cómo cubre un clip su escena: nunca se acelera y se ralentiza hasta MIN_RATE. Si aun así no llega,
 * la escena empieza con la ilustración `still` segundos y el clip, que nace de ella, le da vida hasta el final.
 */
export function clipPlacement(clip: number, needed: number): { rate: number; still: number } {
  const rate = Math.min(1, Math.max(MIN_RATE, clip / needed));
  return { rate, still: Math.max(0, needed - clip / rate) };
}

const rawClip = (paths: EpisodePaths, id: number) => paths.clip(id).replace(/\.mp4$/, ".webm");
const clipPrompt = (cfg: ChannelConfig, s: Scene) => `${s.videoPrompt!.trim().replace(/\.$/, "")}. ${cfg.clips.motionStyle}`;

/**
 * Clips hechos en el PC de casa: importa los 05-clips/NNN.webm que haya (con fotogramas intermedios para que
 * la cámara lenta sea fluida) y deja en 05-clips/jobs.json los que faltan, primero los de más prioridad.
 */
async function importLocal(ctx: StageCtx, own: Scene[]) {
  const { paths, cfg } = ctx;
  ensureDir(paths.clipsDir);
  const isNew = (s: Scene) => {
    const raw = rawClip(paths, s.id);
    return existsSync(raw) && (ctx.force || !existsSync(paths.clip(s.id)) || statSync(raw).mtimeMs > statSync(paths.clip(s.id)).mtimeMs);
  };
  const limit = pLimit(2);
  const failed: number[] = [];
  await Promise.all(
    own.filter((s) => (!ctx.scene || s.id === ctx.scene) && isNew(s)).map((s) =>
      limit(async () => {
        const tmp = paths.clip(s.id).replace(/\.mp4$/, ".part.mp4");
        try {
          await ffmpeg(["-i", rawClip(paths, s.id), "-an", "-vf", "minterpolate=fps=48:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", tmp]);
          renameSync(tmp, paths.clip(s.id));
          log.info(`  escena ${s.id}: clip importado`);
        } catch (err) {
          failed.push(s.id);
          log.warn(`Escena ${s.id}: ${(err as Error).message}`);
        }
      }),
    ),
  );
  const missing = own.filter((s) => !existsSync(paths.clip(s.id))).sort((a, b) => (a.clipPriority ?? 9) - (b.clipPriority ?? 9) || a.id - b.id);
  writeJson(
    join(paths.clipsDir, "jobs.json"),
    missing.map((s) => ({ id: s.id, image: `05-images/${basename(imageForScene(paths, s))}`, prompt: clipPrompt(cfg, s), seed: s.id * 7919, out: `05-clips/${basename(rawClip(paths, s.id))}` })),
  );
  if (failed.length) throw new Error(`No se pudieron importar los clips de las escenas ${failed.join(", ")}: el .webm puede estar incompleto`);
  log.ok(`${own.length - missing.length}/${own.length} escenas con clip`);
  if (missing.length) log.warn(`Las otras ${missing.length} usarán la ilustración animada. Encargos pendientes en 05-clips/jobs.json`);
}

export const clipsStage: Stage = {
  name: "clips",
  label: "Fase 5b — Clips de vídeo",
  requiresApproval: true,
  // En local siempre se ejecuta: puede haber clips nuevos que importar.
  outputs: (c) => c.cfg.clips.provider === "local" ? [] : clipScenes(ScenesFile.parse(readJson(c.paths.scenes))).map((s) => c.paths.clip(s.id)),
  async run(ctx) {
    const { paths, cfg, cost } = ctx;
    const own = clipScenes(ScenesFile.parse(readJson(paths.scenes)));
    if (!own.length) {
      log.info("Ninguna escena tiene videoPrompt: se usarán las ilustraciones.");
      return;
    }
    if (cfg.clips.provider === "local") return importLocal(ctx, own);
    const todo = own.filter((s) => (ctx.scene ? s.id === ctx.scene : ctx.force || !existsSync(paths.clip(s.id))));
    if (ctx.scene && !todo.length) throw new Error(`La escena ${ctx.scene} no existe o no tiene videoPrompt`);
    const noImage = todo.filter((s) => !existsSync(imageForScene(paths, s))).map((s) => s.id);
    if (noImage.length) throw new Error(`Faltan las imágenes de las escenas ${noImage.join(", ")}; ejecuta antes la fase images`);

    const ts = existsSync(paths.timestamps) ? readJson<TimestampsFile>(paths.timestamps) : null;
    const jobs = todo.map((s) => ({ scene: s, seconds: requestedSeconds(cfg, s, ts) }));
    const seconds = jobs.reduce((a, j) => a + j.seconds, 0);
    const perSecond = cfg.clips.provider === "fal" ? cfg.clips.usdPerSecond : 0;
    // Los clips repetidos también se pagan: el gasto previo no se borra y cuenta para el límite.
    const spent = cost.byStage().clips ?? 0;
    const estimate = seconds * perSecond;
    log.info(`${jobs.length} clips, ${seconds} s (${cfg.clips.model}, ${cfg.clips.resolution}): ~${estimate.toFixed(2)} USD; ya gastados ${spent.toFixed(2)} USD`);
    if (estimate > 0 && spent + estimate > cfg.clips.maxUsdPerEpisode) {
      throw new Error(`Los clips llegarían a ${(spent + estimate).toFixed(2)} USD y el límite es ${cfg.clips.maxUsdPerEpisode} USD (clips.maxUsdPerEpisode en config/channel.json). No se ha generado nada.`);
    }

    ensureDir(paths.clipsDir);
    const provider = getVideoProvider(cfg);
    const limit = pLimit(cfg.clips.concurrency);
    const failed: number[] = [];
    let done = 0;
    const t0 = Date.now();
    await Promise.all(
      jobs.map(({ scene: s, seconds: secs }) =>
        limit(async () => {
          try {
            const tmp = paths.clip(s.id).replace(/\.mp4$/, ".part.mp4");
            await provider.generate(
              {
                imagePath: imageForScene(paths, s),
                prompt: clipPrompt(cfg, s),
                seconds: secs,
                seed: ctx.scene ? Math.floor(Math.random() * 1e9) : s.id * 7919,
              },
              tmp,
            );
            cost.add("clips", { provider: provider.name, description: `escena ${s.id}`, quantity: secs, unit: "s", usd: secs * perSecond });
            await durationOf(tmp); // un archivo dañado no llega a sustituir al bueno
            renameSync(tmp, paths.clip(s.id));
            done++;
            const left = (((Date.now() - t0) / done) * (jobs.length - done)) / 60000;
            log.info(`  [${done}/${jobs.length}] escena ${s.id}: ${secs} s${left >= 1 ? ` (quedan ~${Math.round(left)} min)` : ""}`);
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

/** Clip de una escena y cómo se coloca en ella, o null si usa ilustración. */
export async function clipForScene({ paths, cfg }: StageCtx, scene: Scene, needed: number): Promise<{ file: string; rate: number; still: number } | null> {
  if (!scene.videoPrompt) return null;
  const file = paths.clip(scene.id);
  if (!existsSync(file) && cfg.clips.provider === "local") return null; // los clips del PC pueden llegar poco a poco
  if (!existsSync(file)) throw new Error(`Falta el clip de la escena ${scene.id}; ejecuta la fase clips`);
  return { file, ...clipPlacement(await durationOf(file), needed) };
}
