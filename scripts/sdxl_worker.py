"""Proceso persistente de generación de imágenes en local con SDXL + SDXL-Lightning (4 pasos).

Licencias: SDXL 1.0 y SDXL-Lightning se publican con CreativeML OpenRAIL++-M, que permite uso comercial
con las restricciones de uso de la licencia (nada de contenido dañino, etc.).

Protocolo: JSON por línea en stdin
  {"prompt": "...", "width": 2048, "height": 1152, "seed": 7, "out": "/ruta.png"}
→ {"ok": true, "seconds": 61.2}
Genera a la resolución nativa de SDXL más cercana (≈1 MP, 16:9 → 1344×768) y escala con Lanczos.
"""
import json
import os
import sys
import time

import torch
from diffusers import EulerDiscreteScheduler, StableDiffusionXLPipeline, UNet2DConditionModel
from huggingface_hub import hf_hub_download
from safetensors.torch import load_file

BASE = os.environ.get("SDXL_BASE", "stabilityai/stable-diffusion-xl-base-1.0")
LIGHTNING_REPO = os.environ.get("SDXL_LIGHTNING_REPO", "ByteDance/SDXL-Lightning")
LIGHTNING_FILE = os.environ.get("SDXL_LIGHTNING_FILE", "sdxl_lightning_4step_unet.safetensors")
STEPS = int(os.environ.get("SDXL_STEPS", "4"))
torch.set_num_threads(int(os.environ.get("SDXL_THREADS", str(os.cpu_count() or 4))))

device = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
# En CPU, bfloat16 deja el modelo en ~7 GB (en float32 no cabe en 16 GB de RAM).
dtype = torch.float16 if device == "cuda" else (torch.float32 if os.environ.get("SDXL_FP32") == "1" else torch.bfloat16)

from accelerate import init_empty_weights

with init_empty_weights():  # sin reservar memoria para pesos que se van a sustituir
    unet = UNet2DConditionModel.from_config(UNet2DConditionModel.load_config(BASE, subfolder="unet"))
state = load_file(hf_hub_download(LIGHTNING_REPO, LIGHTNING_FILE), device="cpu")
unet.load_state_dict({k: v.to(dtype) for k, v in state.items()}, assign=True)
del state
pipe = StableDiffusionXLPipeline.from_pretrained(BASE, unet=unet, torch_dtype=dtype, variant="fp16")
pipe.scheduler = EulerDiscreteScheduler.from_config(pipe.scheduler.config, timestep_spacing="trailing")
pipe = pipe.to(device, dtype)
pipe.set_progress_bar_config(disable=True)


def native_size(w: int, h: int) -> tuple[int, int]:
    """Tamaño de ~1 megapíxel con el mismo aspecto, múltiplo de 64 (lo que mejor funciona en SDXL)."""
    ratio = w / h
    hh = (1024 * 1024 / ratio) ** 0.5
    ww = hh * ratio
    return max(512, round(ww / 64) * 64), max(512, round(hh / 64) * 64)


print(json.dumps({"ready": True, "device": device}), flush=True)
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        req = json.loads(line)
        t0 = time.time()
        gw, gh = native_size(int(req["width"]), int(req["height"]))
        g = torch.Generator("cpu").manual_seed(int(req.get("seed", 0)))
        img = pipe(req["prompt"], num_inference_steps=STEPS, guidance_scale=0, width=gw, height=gh, generator=g).images[0]
        from PIL import Image

        img = img.resize((int(req["width"]), int(req["height"])), Image.LANCZOS)
        img.save(req["out"])
        print(json.dumps({"ok": True, "seconds": time.time() - t0}), flush=True)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(e)}), flush=True)
