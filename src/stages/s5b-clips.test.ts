import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../core/config.js";
import type { Scene } from "../core/types.js";
import { clipSeconds } from "../providers/video/index.js";
import { clipPlacement, requestedSeconds } from "./s5b-clips.js";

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

test("modelo desconocido: error claro antes de gastar", () => {
  assert.throws(() => clipSeconds(withModel("otro/modelo"), 8), /no admitido/);
});

test("usa la duración real de la voz si existe, más el fundido", () => {
  const c = withModel("minimax/h3-max-turbo/image-to-video");
  const s = { id: 1, estSeconds: 9 } as Scene;
  assert.equal(requestedSeconds(c, s, null), 10);
  assert.equal(requestedSeconds(c, s, { totalSeconds: 12, scenes: [{ id: 1, start: 0, end: 12, audioSeconds: 12, words: [] }] }), 13);
});

test("el clip nunca se acelera, se ralentiza lo justo y la ilustración cubre el resto", () => {
  assert.deepEqual(clipPlacement(15, 12), { rate: 1, still: 0 });
  assert.deepEqual(clipPlacement(10, 12.5), { rate: 0.8, still: 0 });
  const { rate, still } = clipPlacement(3, 12);
  assert.equal(rate, 0.6);
  assert.ok(Math.abs(still - 7) < 1e-9);
});
