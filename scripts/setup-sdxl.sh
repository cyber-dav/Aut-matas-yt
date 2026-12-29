#!/usr/bin/env bash
# Imágenes en local: SDXL 1.0 + SDXL-Lightning 4 pasos (licencia CreativeML OpenRAIL++-M, uso comercial permitido).
# Reutiliza el entorno Python de la voz (~/.venvs/qwen3tts). Descarga ~10 GB de Hugging Face.
set -euo pipefail
VENV="${QWEN3_VENV:-$HOME/.venvs/qwen3tts}"
[ -x "$VENV/bin/python" ] || bash "$(dirname "$0")/setup-qwen3.sh"
if command -v uv >/dev/null; then uv pip install --python "$VENV/bin/python" "diffusers>=0.35,<0.37" "huggingface-hub>=0.34,<1.0"; else "$VENV/bin/pip" install "diffusers>=0.35,<0.37" "huggingface-hub>=0.34,<1.0"; fi
"$VENV/bin/python" -I - <<'PY'
from huggingface_hub import snapshot_download, hf_hub_download
snapshot_download("stabilityai/stable-diffusion-xl-base-1.0", allow_patterns=["model_index.json","scheduler/*","tokenizer/*","tokenizer_2/*","text_encoder/config.json","text_encoder/model.fp16.safetensors","text_encoder_2/config.json","text_encoder_2/model.fp16.safetensors","vae/config.json","vae/diffusion_pytorch_model.fp16.safetensors","unet/config.json"])
hf_hub_download("ByteDance/SDXL-Lightning", "sdxl_lightning_4step_unet.safetensors")
print("SDXL listo")
PY
