# Gera o mapa do menu de pausa do Metropolitan (apps/web/public/maps/metropolitan/map.png).
# Uso: python3 tools/metropolitan/export-pause-map.py
# Mesmas cores de chão do voo (METRO_GROUND_RGB), com relevo sombreado.
import gzip, os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SRC = os.path.join(ROOT, "assets", "maps", "metropolitan")
OUT = os.path.join(ROOT, "apps", "web", "public", "maps", "metropolitan", "map.png")
N, H_MAX, SIZE = 2049, 200.0, 1536

GROUND = {
    0: (30, 92, 140), 1: (122, 124, 122), 2: (112, 118, 124), 3: (108, 148, 82),
    4: (122, 116, 106), 5: (138, 140, 136), 6: (116, 120, 120), 7: (214, 200, 158),
    8: (56, 118, 54),
}

h = np.frombuffer(gzip.open(os.path.join(SRC, "heightmap_2049.u16.gz")).read(), dtype="<u2").reshape(N, N)
z = np.frombuffer(gzip.open(os.path.join(SRC, "zoning_2049.u8.gz")).read(), dtype=np.uint8).reshape(N, N)
h = h.astype(np.float32) * H_MAX / 65535.0

lut = np.zeros((256, 3), np.float32)
for k, v in GROUND.items():
    lut[k] = v
img = lut[z]

# Relevo: luz do noroeste sobre o gradiente do terreno (só em terra).
step = 58000.0 / (N - 1)
gy, gx = np.gradient(h, step)
shade = np.clip(1.0 + (gx * 0.7 + gy * 0.7) * 6.0, 0.72, 1.28)
land = (z != 0)[..., None]
img = np.where(land, img * shade[..., None], img)

# Água mais clara perto da costa (borrão da máscara de terra).
from PIL import ImageFilter  # noqa: E402
mask = Image.fromarray(((z != 0) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))
t = (np.asarray(mask, np.float32) / 255.0)[..., None]
water = np.array(GROUND[0], np.float32) * (1 - 0.4 * t) + np.array((70, 150, 190), np.float32) * 0.4 * t
img = np.where(land, img, water)

out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((SIZE, SIZE), Image.LANCZOS)
out.save(OUT, optimize=True)
print("ok", OUT, out.size)
