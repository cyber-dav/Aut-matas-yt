"""Proceso persistente que anima imágenes en local con Wan 2.2 TI2V-5B (licencia Apache 2.0, uso comercial permitido).

Necesita una tarjeta NVIDIA con CUDA. Protocolo: JSON por línea en stdin
  {"image": "/001.png", "prompt": "...", "segments": 2, "seed": 7, "out": "/001.mp4"}
→ {"ok": true, "seconds": 812.4}
El modelo genera tramos de 5 s; para clips más largos, cada tramo parte del último fotograma del anterior.
"""
import json
import os
import subprocess
import sys
import time

import numpy as np
import torch
from diffusers import AutoencoderKLWan, WanImageToVideoPipeline
from PIL import Image, ImageOps

MODEL = os.environ.get("WAN_MODEL", "Wan-AI/Wan2.2-TI2V-5B-Diffusers")
WIDTH = int(os.environ.get("WAN_WIDTH", "1280"))
HEIGHT = int(os.environ.get("WAN_HEIGHT", "704"))
STEPS = int(os.environ.get("WAN_STEPS", "50"))
GUIDANCE = float(os.environ.get("WAN_GUIDANCE", "5.0"))
# model: mueve cada parte del modelo a la gráfica cuando toca. sequential: mucha menos memoria, mucho más lento. none: todo dentro.
OFFLOAD = os.environ.get("WAN_OFFLOAD", "model")
FPS = 24
FRAMES = 121  # 5 s; el modelo exige 4n + 1
NEGATIVE = "blurry, low quality, distorted, deformed hands, deformed faces, extra fingers, extra limbs, flickering, subtitles, text, watermark"

if not torch.cuda.is_available():
    sys.exit("No se detecta una tarjeta NVIDIA con CUDA (¿PyTorch instalado sin CUDA?)")

vae = AutoencoderKLWan.from_pretrained(MODEL, subfolder="vae", torch_dtype=torch.float32)
pipe = WanImageToVideoPipeline.from_pretrained(MODEL, vae=vae, torch_dtype=torch.bfloat16)
vae.enable_tiling()
if OFFLOAD == "sequential":
    pipe.enable_sequential_cpu_offload()
elif OFFLOAD == "none":
    pipe.to("cuda")
else:
    pipe.enable_model_cpu_offload()
pipe.set_progress_bar_config(disable=True)


def segment(image: Image.Image, prompt: str, seed: int) -> np.ndarray:
    frames = pipe(
        image=image, prompt=prompt, negative_prompt=NEGATIVE, width=WIDTH, height=HEIGHT, num_frames=FRAMES,
        num_inference_steps=STEPS, guidance_scale=GUIDANCE, generator=torch.Generator("cpu").manual_seed(seed),
    ).frames[0]
    return (np.asarray(frames).clip(0, 1) * 255).round().astype(np.uint8)


def write_video(frames: np.ndarray, out: str) -> None:
    n, h, w, _ = frames.shape
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(FPS),
         "-i", "-", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", out],
        input=frames.tobytes(), check=True, stdout=subprocess.DEVNULL,
    )


print(json.dumps({"ready": True, "device": torch.cuda.get_device_name(0)}), flush=True)
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        req = json.loads(line)
        t0 = time.time()
        image = ImageOps.fit(Image.open(req["image"]).convert("RGB"), (WIDTH, HEIGHT), Image.LANCZOS)
        parts = []
        for i in range(int(req["segments"])):
            part = segment(image, req["prompt"], int(req.get("seed", 0)) + i)
            image = Image.fromarray(part[-1])
            parts.append(part if i == 0 else part[1:])  # el primer fotograma repite el último del tramo anterior
        write_video(np.concatenate(parts), req["out"])
        print(json.dumps({"ok": True, "seconds": time.time() - t0}), flush=True)
    except torch.cuda.OutOfMemoryError:
        torch.cuda.empty_cache()
        print(json.dumps({"ok": False, "error": "la tarjeta se queda sin memoria; baja clips.local.width/height o usa clips.local.offload = sequential"}), flush=True)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(e)}), flush=True)
