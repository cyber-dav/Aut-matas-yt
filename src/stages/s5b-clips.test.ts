import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../core/config.js";
import type { Scene } from "../core/types.js";
import { clipSeconds } from "../providers/video/index.js";
import { clipRate, requestedSeconds } from "./s5b-clips.js";

const cfg = loadConfig();
const withModel = (model: string) => ({ ...cfg, clips: { ...cfg.clips, provider: "fal" as const, model } });

test("H3 Max: segundos enteros entre 5 y 15", () => {
  const c = withModel("minimax/h3-max-turbo/image-to-video");
  assert.equal(clipSeconds(c, 2), 5);
  assert.equal(clipSeconds(c, 11.2), 12);
  assert.equal(clipSeconds(c, 17), 15);
});

test("Kling 2.5: solo 5 o 10 segundos", () => {
  const c = withModel("fal-ai/kling-video/v2.5-turbo/standard/image-to-video");
  assert.equal(clipSeconds(c, 5.5), 5);
  assert.equal(clipSeconds(c, 12), 10);
});

test("Wan local: tramos de 5 s, sin pasar de maxSegments", () => {
  const c = { ...cfg, clips: { ...cfg.clips, provider: "local" as const, local: { ...cfg.clips.local, maxSegments: 2 } } };
  assert.equal(clipSeconds(c, 6), 5);
  assert.equal(clipSeconds(c, 12.2), 10);
  assert.equal(clipSeconds(c, 30), 10);
});

test("modelo desconocido: error claro antes de gastar", () => {
  assert.throws(() => clipSeconds(withModel("otro/modelo"), 8), /no admitido/);
});

test("usa la duración real de la voz si existe, más el fundido", () => {
  const c = withModel("minimax/h3-max-turbo/image-to-video");
  const s = { id: 1, estSeconds: 9 } as Scene;
  assert.equal(requestedSeconds(c, s, null), 10);
  assert.equal(requestedSeconds(c, s, { totalSeconds: 12, scenes: [{ id: 1, start: 0, end: 12, audioSeconds: 12, words: [] }] }), 13);
});

test("el clip se ralentiza si es corto y nunca se acelera", () => {
  assert.equal(clipRate(10, 12.5), 0.8);
  assert.equal(clipRate(15, 12), 1);
});
