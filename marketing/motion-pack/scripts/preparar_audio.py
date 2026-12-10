"""Monta public/audio: trilhas, efeitos e transições do pack.

    python scripts/preparar_audio.py [pasta_dos_downloads]

Sem argumento, só regera as transições sintetizadas (não precisa de downloads).
Com a pasta dos downloads (ver docs/CREDITOS.md), também converte as trilhas e
os efeitos CC0. Precisa de FFmpeg e numpy.
"""
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

PACK = Path(__file__).resolve().parent.parent
REPO = PACK.parent.parent
GAME = REPO / "apps" / "web" / "public" / "audio"
OUT = PACK / "public" / "audio"
SR = 48000


def ffmpeg(src: Path, dst: Path, *args: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), *args, "-ar", str(SR), str(dst)],
        check=True,
    )


def musica(src: Path, nome: str) -> None:
    ffmpeg(src, OUT / "music" / f"{nome}.mp3",
           "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-b:a", "256k")


def wav(src: Path, dst: Path) -> None:
    ffmpeg(src, dst, "-c:a", "pcm_s16le")


def salvar(nome: str, mono_ou_stereo: np.ndarray, pico: float = 0.85) -> None:
    s = mono_ou_stereo
    if s.ndim == 1:
        s = np.stack([s, s], axis=1)
    s = s / max(np.abs(s).max(), 1e-9) * pico
    # 5 ms de entrada e saída para não estalar.
    f = int(SR * 0.005)
    s[:f] *= np.linspace(0, 1, f)[:, None]
    s[-f:] *= np.linspace(1, 0, f)[:, None]
    dst = OUT / "sfx" / "transitions" / f"{nome}.wav"
    dst.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dst), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((s * 32767).astype("<i2").tobytes())


def t(seg: float) -> np.ndarray:
    return np.arange(int(SR * seg)) / SR


def ruido_filtrado(seg: float, f0: float, f1: float, q: float, seed: int) -> np.ndarray:
    """Ruído num filtro passa-banda (SVF) com a frequência varrendo de f0 a f1."""
    rng = np.random.default_rng(seed)
    x = rng.uniform(-1, 1, int(SR * seg))
    freq = f0 * (f1 / f0) ** np.linspace(0, 1, len(x))
    low = band = 0.0
    out = np.empty_like(x)
    for i in range(len(x)):
        f = 2 * np.sin(np.pi * min(freq[i], SR / 7) / SR)
        low += f * band
        high = x[i] - low - band / q
        band += f * high
        out[i] = band
    return out


def whoosh(nome: str, seg: float, f0: float, f1: float, seed: int, pan: int = 1) -> None:
    n = ruido_filtrado(seg, f0, f1, 2.2, seed)
    p = np.linspace(0, 1, len(n))
    env = np.sin(np.pi * p ** 0.8) ** 2
    x = n * env
    lado = p if pan > 0 else 1 - p
    salvar(nome, np.stack([x * np.cos(lado * np.pi / 2), x * np.sin(lado * np.pi / 2)], axis=1), 0.7)


def riser(nome: str, seg: float, seed: int) -> None:
    p = t(seg) / seg
    freq = 90 * (14 ** p)
    fase = 2 * np.pi * np.cumsum(freq) / SR
    tom = sum(np.sin(fase * k * (1 + 0.003 * k)) / k for k in range(1, 6))
    n = ruido_filtrado(seg, 300, 6000, 1.5, seed)
    salvar(nome, (0.45 * tom + 0.9 * n) * p ** 2.2, 0.75)


def impacto(nome: str, seg: float, f0: float, f1: float, seed: int) -> None:
    x = t(seg)
    freq = f1 + (f0 - f1) * np.exp(-x * 9)
    sub = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-x * 3.2)
    corpo = ruido_filtrado(seg, 1800, 120, 0.9, seed) * np.exp(-x * 11)
    salvar(nome, np.tanh(1.8 * (sub + 0.55 * corpo)), 0.9)


def braam() -> None:
    x = t(2.4)
    notas = (55.0, 55.4, 82.4, 110.2, 109.7)
    serra = sum(2 * ((x * f) % 1) - 1 for f in notas)
    env = np.minimum(x / 0.04, 1) * np.exp(-x * 1.4)
    k = np.ones(24) / 24
    salvar("braam", np.tanh(np.convolve(serra, k, "same") * env), 0.85)


def sub_drop() -> None:
    x = t(1.4)
    freq = 38 + 130 * np.exp(-x * 3.5)
    salvar("sub-drop", np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-x * 2), 0.9)


def glitch(nome: str, seed: int) -> None:
    rng = np.random.default_rng(seed)
    partes = []
    for _ in range(11):
        n = int(SR * rng.uniform(0.012, 0.04))
        x = np.arange(n) / SR
        f = rng.choice([220, 440, 880, 1760, 3520])
        partes.append(np.sign(np.sin(2 * np.pi * f * x)) * rng.uniform(0.2, 1) * (rng.random() > 0.25))
    salvar(nome, np.concatenate(partes), 0.45)


def hud_beeps() -> None:
    def bip(f: float, seg: float) -> np.ndarray:
        x = t(seg)
        return np.sin(2 * np.pi * f * x) * np.minimum(1, np.minimum(x, seg - x) / 0.004)

    pausa = np.zeros(int(SR * 0.07))
    busca = np.concatenate([np.concatenate([bip(1180, 0.06), pausa]) for _ in range(6)])
    salvar("lock-busca", busca, 0.5)
    salvar("lock-travado", bip(1560, 0.7), 0.45)
    salvar("bip", bip(1320, 0.09), 0.5)
    contagem = np.zeros(int(SR * 3.4))
    for i, (f, d) in enumerate([(700, 0.14), (700, 0.14), (700, 0.14), (1400, 0.4)]):
        b = bip(f, d)
        ini = int(SR * i * 1.0)
        contagem[ini:ini + len(b)] = b
    salvar("contagem-3-2-1", contagem, 0.55)


def transicoes() -> None:
    whoosh("whoosh-rapido", 0.45, 500, 5200, 1)
    whoosh("whoosh-medio", 0.8, 250, 3800, 2, -1)
    whoosh("whoosh-grave", 1.1, 120, 1600, 3)
    whoosh("flyby", 1.8, 2600, 160, 4)
    riser("riser-1s", 1.0, 5)
    riser("riser-2s", 2.0, 6)
    impacto("impacto", 1.2, 190, 44, 7)
    impacto("impacto-pesado", 2.0, 150, 30, 8)
    impacto("hit-curto", 0.45, 260, 70, 9)
    braam()
    sub_drop()
    glitch("glitch-a", 10)
    glitch("glitch-b", 11)
    hud_beeps()


def do_jogo() -> None:
    musica(GAME / "AFD-menu-1.wav", "afd-menu")
    musica(GAME / "AFD-fight-1.wav", "afd-combate")
    jet = {
        "motor": "AFD-engine-42", "motor-idle": "AFD-engine-idle-74",
        "pos-combustor": "AFD-ab-74", "pos-combustor-liga": "AFD-ab-ignite-74",
        "vento": "AFD-wind-74", "tonneau": "AFD-roll-74", "missil": "AFD-missile-74",
        "explosao-ar": "AFD-boom-air-74", "flare": "AFD-flare-74", "trava": "AFD-lock-51",
        "ui-click": "AFD-ui-click-51", "checkpoint": "checkpoint_ok",
        "nivel-concluido": "level_clear", "vitoria": "win",
    }
    for nome, src in jet.items():
        wav(GAME / f"{src}.wav", OUT / "sfx" / "jet" / f"{nome}.wav")


def baixados(d: Path) -> None:
    musica(d / "x-theme" / "fulltheme.ogg", "cc0-high-energy")
    musica(d / "alien-invasion-loop.wav", "cc0-invasao")
    musica(d / "robotic-battlefield.ogg", "cc0-campo-de-batalha")
    musica(d / "fight.ogg", "cc0-luta-rapida")
    ui = d / "x-ui" / "Audio"
    for src in ("click_001", "click_003", "select_001", "select_005", "confirmation_001",
                "confirmation_002", "switch_002", "toggle_001", "tick_001", "tick_002",
                "maximize_006", "minimize_006", "open_001", "bong_001", "glitch_002",
                "error_004", "scroll_002", "pluck_001"):
        wav(ui / f"{src}.ogg", OUT / "sfx" / "ui" / f"{src.replace('_', '-')}.wav")
    sf = d / "x-scifi" / "Audio"
    for src in ("explosionCrunch_000", "explosionCrunch_002", "explosionCrunch_004",
                "lowFrequency_explosion_000", "lowFrequency_explosion_001", "impactMetal_001",
                "impactMetal_003", "thrusterFire_000", "thrusterFire_003", "computerNoise_001",
                "forceField_002", "laserSmall_002", "spaceEngineLow_001"):
        wav(sf / f"{src}.ogg", OUT / "sfx" / "combat" / f"{src.replace('_', '-')}.wav")


if __name__ == "__main__":
    transicoes()
    if len(sys.argv) > 1:
        do_jogo()
        baixados(Path(sys.argv[1]))
    print("áudio pronto em", OUT)
