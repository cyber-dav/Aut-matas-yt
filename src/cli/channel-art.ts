import { Command } from "commander";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../core/config.js";
import { ensureDir, ROOT } from "../core/paths.js";
import { bundleWith, renderThumb } from "../core/render.js";
import { log } from "../core/util.js";
import { buildImagePrompt, getImageProvider } from "../providers/image/index.js";
import { main } from "./common.js";

const AVATAR_PROMPT =
  "A single closed ancient leather-bound book half buried in dark soil, a deep crimson ribbon bookmark hanging out, centred, isolated on a pure black background, minimal composition, bold simple shape, dramatic side light";
const BANNER_PROMPT =
  "A wide panoramic view of a misty Galician forest at night under a full moon, an old stone ruin and a half-buried ancient book in the foreground roots, deep shadows, wide empty sky in the centre";

const program = new Command()
  .name("channel-art")
  .description("Genera la foto de perfil (800×800) y el banner (2560×1440) del canal en assets/channel/.")
  .option("--seed <n>", "semilla de las ilustraciones", (v) => parseInt(v, 10), 11)
  .option("--monogram <texto>", "iniciales sobre la foto de perfil (vacío = solo ilustración)", "")
  .option("--force", "regenerar las ilustraciones aunque existan")
  .parse();

main(async () => {
  const cfg = loadConfig();
  const opts = program.opts<{ seed: number; monogram: string; force?: boolean }>();
  const dir = ensureDir(join(ROOT, "assets", "channel"));
  const provider = getImageProvider(cfg);
  const avatarBg = join(dir, process.env.AVATAR_BG ?? "avatar-bg.png");
  const bannerBg = join(dir, "banner-bg.png");
  if (opts.force || !existsSync(avatarBg)) {
    log.step("Ilustración de la foto de perfil");
    await provider.generate({ prompt: buildImagePrompt(cfg, AVATAR_PROMPT), width: 1024, height: 1024, seed: opts.seed }, avatarBg);
  }
  if (opts.force || !existsSync(bannerBg)) {
    log.step("Ilustración del banner");
    await provider.generate({ prompt: buildImagePrompt(cfg, BANNER_PROMPT), width: 2560, height: 1440, seed: opts.seed + 1 }, bannerBg);
  }
  const serveUrl = await bundleWith(join(dir, ".public"), { "avatar.png": avatarBg, "banner.png": bannerBg });
  await renderThumb({ serveUrl, id: "Avatar", format: "png", out: join(dir, "foto-perfil.png"), props: { image: "avatar.png", monogram: opts.monogram } });
  await renderThumb({ serveUrl, id: "Banner", format: "jpeg", out: join(dir, "banner.jpg"), props: { image: "banner.png", name: cfg.channel.name, tagline: cfg.channel.tagline } });
  log.ok("assets/channel/foto-perfil.png (800×800) y assets/channel/banner.jpg (2560×1440)");
});
