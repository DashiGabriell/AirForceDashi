"""Mapa da pausa (tacmap) de São Paulo, 1024², norte para cima (§6.7).

Uso: python tools/sao-paulo/export-pause-map.py
Lê assets/maps/sao-paulo/ (heightmap, zonas, nível da água, correnteza, roads.json, runways.json,
streets_4096.u8.gz)
e grava assets/maps/sao-paulo/map.png.
"""
import gzip
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DIR = ROOT / "assets" / "maps" / "sao-paulo"
N = 2049
H_MAX = 1400.0
HALF = 20000.0
SIZE = 1024

# Cor como o chão aparece em voo (SP_GROUND_RGB já sob o sol quente do jogo):
# aqui não há luz, então vai o resultado neutro e não a cor-base fria.
GROUND = {0: (38, 54, 56), 1: (58, 112, 62), 2: (116, 116, 116), 3: (134, 134, 132)}
# Tons da água no tacmap: mais claros que no jogo, para ler sobre o relevo.
RIVER = (70, 132, 150)
LAKE = (61, 118, 150)
ROAD = (214, 214, 206)
# Ruas (campo de distância do jogo): traço claro e discreto, por cobertura do pixel.
STREET = (168, 168, 164)
STREET_ALPHA = 0.55
STREET_TEX = 4096
RUNWAY = (240, 240, 236)


def load(name: str, dtype) -> np.ndarray:
    raw = gzip.decompress((DIR / name).read_bytes())
    return np.frombuffer(raw, dtype=dtype).reshape(N, N)


def main() -> None:
    h = load("heightmap_2049.u16.gz", "<u2").astype(np.float32) * (H_MAX / 65535.0)
    zones = load("zones_2049.u8.gz", np.uint8)
    level = load("waterlevel_2049.u16.gz", "<u2").astype(np.float32) * (H_MAX / 65535.0)
    flow = load("waterflow_2049.u8.gz", np.uint8)

    # Relevo sombreado, luz de noroeste.
    step = 2 * HALF / (N - 1)
    gz, gx = np.gradient(h, step)
    light = np.array([-1.0, 1.0, -1.0])  # (x, y, z) de onde vem a luz: oeste, cima, norte
    light /= np.linalg.norm(light)
    nx, ny, nz = -gx * 3, np.ones_like(h), -gz * 3
    nl = np.sqrt(nx * nx + ny * ny + nz * nz)
    shade = np.clip((nx * light[0] + ny * light[1] + nz * light[2]) / nl, 0, 1)
    shade = 0.55 + 0.45 * shade

    rgb = np.zeros((N, N, 3), np.float32)
    for z, c in GROUND.items():
        rgb[zones == z] = c
    rgb *= shade[..., None]
    water = (zones == 0) & (level > 0)
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize((SIZE, SIZE), Image.LANCZOS)

    # Ruas: fração de cada pixel (4×4 texels) que cai dentro de uma rua.
    raw = np.frombuffer(gzip.decompress((DIR / f"streets_{STREET_TEX}.u8.gz").read_bytes()), np.uint8)
    field = (np.cumsum(raw.reshape(STREET_TEX, STREET_TEX).astype(np.int64), axis=1) % 256).astype(np.uint8)
    b = STREET_TEX // SIZE
    cover = (field < 128).reshape(SIZE, b, SIZE, b).mean(axis=(1, 3))
    a = (np.clip(cover * 2.0, 0, 1) * STREET_ALPHA)[..., None]
    base = np.asarray(img, np.float32)
    img = Image.fromarray(np.clip(base * (1 - a) + np.array(STREET, np.float32) * a, 0, 255).astype(np.uint8))

    roads = json.loads((DIR / "roads.json").read_text(encoding="utf8"))
    draw = ImageDraw.Draw(img)
    px = lambda x, z: ((x + HALF) / (2 * HALF) * SIZE, (z + HALF) / (2 * HALF) * SIZE)  # noqa: E731
    order = {"primary": 0, "trunk_link": 1, "motorway_link": 1, "trunk": 2, "motorway": 3}
    for w in sorted(roads["ways"], key=lambda w: order.get(w["kind"], 0)):
        pts = [px(*roads["nodes"][k]) for k in w["nodes"]]
        width = 2 if w["kind"] in ("motorway", "trunk") else 1
        draw.line(pts, fill=ROAD, width=width)
    # Pistas dos aeroportos (B4), na escala real da largura (≥ 2 px).
    runways = json.loads((DIR / "runways.json").read_text(encoding="utf8"))
    for r in runways:
        width = max(2, round(r["width"] / (2 * HALF) * SIZE))
        draw.line([px(*r["a"]), px(*r["b"])], fill=RUNWAY, width=width)
    # Água por cima das vias: as marginais não podem esconder o rio.
    wrgb = np.empty((N, N, 3), np.uint8)
    wrgb[:] = RIVER  # fora da água também: a reamostragem NEAREST não pode puxar preto
    wrgb[water & (flow == 0)] = LAKE
    # Contorno pelo próprio chão (nível − terreno), reamostrado em ponto flutuante e
    # com limiar em zero: a linha d'água sai suave como no jogo, não em degraus.
    depth = np.where(level > 0, level - h, -50.0).astype(np.float32)
    depth = np.asarray(Image.fromarray(depth, "F").resize((SIZE, SIZE), Image.BILINEAR))
    alpha = Image.fromarray((np.clip(0.5 + depth / 2.0, 0, 1) * 255).astype(np.uint8))
    img.paste(Image.fromarray(wrgb).resize((SIZE, SIZE), Image.NEAREST), (0, 0), alpha)
    # Paleta de 256 cores: com as ruas o PNG em RGB passa de 1,5 MB.
    img = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    img.save(DIR / "map.png", optimize=True)
    print(f"[sp] map.png {SIZE}² gravado ({(DIR / 'map.png').stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
