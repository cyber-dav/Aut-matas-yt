"""Compone en local una pista instrumental «dark ambient» original (síntesis, sin modelos ni muestras de terceros).

Uso: python ambient_music.py <salida.wav> <segundos> [semilla]
- Drones de cuerda graves (sierras desafinadas con filtro paso bajo) sobre una progresión lenta en re menor.
- Notas de piano lejanas y escasas (parciales con caída exponencial), viento (ruido filtrado) y reverb amplia.
- Sin voces ni percusión. Estéreo, 48 kHz. El propio pipeline la repite con fundido cruzado si hace falta.
"""
import sys

import numpy as np
import soundfile as sf

out = sys.argv[1]
dur = float(sys.argv[2])
seed = int(sys.argv[3]) if len(sys.argv) > 3 else 7
rng = np.random.default_rng(seed)
SR = 48000
n = int(dur * SR)
t = np.arange(n) / SR


def midi(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def fast_lp(x: np.ndarray, fc: float) -> np.ndarray:
    """Paso bajo por FFT (suave, fase cero)."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (f / fc) ** 4)
    return np.fft.irfft(X, len(x))


def saw(freq: float, detune: float = 0.0) -> np.ndarray:
    ph = (freq * (1 + detune) * t + rng.random()) % 1.0
    return 2 * ph - 1


# Progresión lenta (re menor): Dm – B♭ – Gm – A(sus) – Dm – F – Gm – A
chords = [[38, 45, 50, 53], [34, 41, 46, 50], [31, 38, 43, 46], [33, 40, 45, 50], [38, 45, 50, 53], [29, 41, 45, 48], [31, 38, 43, 46], [33, 40, 45, 49]]
chord_len = float(rng.choice([18.0, 20.0, 22.0]))
pad = np.zeros(n)
xf = 6.0  # segundos de fundido entre acordes
k = 0
start = 0.0
while start < dur:
    ch = chords[k % len(chords)]
    s0 = int(max(0, start - xf / 2) * SR)
    s1 = int(min(dur, start + chord_len + xf / 2) * SR)
    seg_t = np.arange(s1 - s0) / SR
    env = np.minimum(1, np.minimum(seg_t / xf, (seg_t[-1] - seg_t) / xf + 1e-9))
    env = np.clip(env, 0, 1) ** 1.5
    tone = np.zeros(s1 - s0)
    for m in ch:
        f = midi(m)
        for det in (-0.004, 0.0, 0.005):
            ph = (f * (1 + det) * seg_t + rng.random()) % 1.0
            tone += (2 * ph - 1) * (0.5 if m < 36 else 0.3)
    pad[s0:s1] += tone * env
    start += chord_len
    k += 1
# filtro que «respira» muy despacio
pad = fast_lp(pad, 520.0) * 0.6 + fast_lp(pad, 260.0) * 0.4
breath = 0.75 + 0.25 * np.sin(2 * np.pi * t / 37.0 + rng.random() * 6)
pad *= breath

# Sub-drone en re (D1) con trémolo lentísimo
sub = np.sin(2 * np.pi * midi(26) * t) * (0.6 + 0.4 * np.sin(2 * np.pi * t / 23.0))

# Piano lejano: notas sueltas de la escala de re menor, cada 7–15 s
piano = np.zeros(n)
scale = [62, 64, 65, 67, 69, 70, 72, 74, 77]
pos = float(rng.uniform(4, 9))
while pos < dur - 6:
    m = int(rng.choice(scale)) - (12 if rng.random() < 0.3 else 0)
    f = midi(m)
    L = int(6 * SR)
    i0 = int(pos * SR)
    L = min(L, n - i0)
    tt = np.arange(L) / SR
    note = np.zeros(L)
    for h, amp in enumerate([1.0, 0.45, 0.22, 0.12, 0.06], start=1):
        fh = f * h * (1 + 0.0004 * h * h)  # ligera inarmonicidad
        note += amp * np.sin(2 * np.pi * fh * tt) * np.exp(-tt * (0.9 + 0.5 * h))
    note *= np.minimum(1, tt / 0.004)
    piano[i0 : i0 + L] += note * float(rng.uniform(0.18, 0.32))
    if rng.random() < 0.35:  # a veces una segunda nota, como un eco
        pos += float(rng.uniform(0.7, 1.4))
        continue
    pos += float(rng.uniform(7, 15))
piano = fast_lp(piano, 3200.0)

# Viento: ruido marrón filtrado con ráfagas lentas
white = rng.standard_normal(n)
brown = np.cumsum(white)
brown -= fast_lp(brown, 2.0)
brown /= np.max(np.abs(brown)) + 1e-9
gust = 0.4 + 0.6 * (0.5 + 0.5 * np.sin(2 * np.pi * t / 17.0 + 1.3)) * (0.5 + 0.5 * np.sin(2 * np.pi * t / 41.0))
wind = fast_lp(brown, 700.0) * gust


def reverb(x: np.ndarray, seconds: float = 4.5, mix: float = 0.45, seed_r: int = 0) -> np.ndarray:
    """Reverb por convolución con ruido de caída exponencial (sala grande y oscura)."""
    r = np.random.default_rng(seed_r)
    L = int(seconds * SR)
    ir = r.standard_normal(L) * np.exp(-np.arange(L) / SR * (6.9 / seconds))
    ir = fast_lp(ir, 2500.0)
    ir /= np.sqrt(np.sum(ir**2))
    size = 1 << int(np.ceil(np.log2(len(x) + L)))
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[: len(x)]
    return (1 - mix) * x + mix * wet


left = 0.55 * pad + 0.35 * sub + 0.5 * piano + 0.12 * wind
right = 0.55 * np.roll(pad, int(0.013 * SR)) + 0.35 * sub + 0.5 * np.roll(piano, int(0.021 * SR)) + 0.12 * np.roll(wind, int(0.4 * SR))
left = reverb(left, 5.0, 0.5, seed)
right = reverb(right, 5.2, 0.5, seed + 1)
st = np.stack([left, right], axis=1)
st /= np.max(np.abs(st)) + 1e-9
st *= 0.8
fade = int(3 * SR)
st[:fade] *= np.linspace(0, 1, fade)[:, None]
st[-fade:] *= np.linspace(1, 0, fade)[:, None]
sf.write(out, st.astype(np.float32), SR, subtype="PCM_24")
print(f"{out}: {dur:.0f} s, semilla {seed}")
