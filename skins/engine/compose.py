"""
Compositor de skins (sem IA): monta a pintura direto na textura do modelo.

Cada texel da textura sabe onde está no avião (posição e normal em metros, no
referencial do glTF: Y para cima, nariz em +Z, asa esquerda em +X). As camadas
são calculadas em 3D, por isso nada "quebra" entre topo, lados e barriga:

  base (cor) → estampa (imagem em projeção triplanar) → barriga → faixa dorsal
  → adesivos (logo e número em pontos fixos) → linhas de painel → cabine.

O modo "gabarito" usa a imagem como pintura completa sobre as 6 vistas
(skin_tool.project_sheet).
"""
from __future__ import annotations

import copy
import json
import math
import os
import random
import threading

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import skin_tool as st

CACHE_VERSION = 4

# ---------------------------------------------------------------- cores


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i : i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def rgb_hex(c) -> str:
    c = np.clip(np.asarray(c, np.float64) * 255 + 0.5, 0, 255).astype(int)
    return "#%02x%02x%02x" % tuple(c[:3])


def luma(c: np.ndarray) -> np.ndarray:
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722


def saturation(c: np.ndarray) -> np.ndarray:
    mx, mn = c.max(-1), c.min(-1)
    return (mx - mn) / np.maximum(mx, 1e-6)


def extract_palette(img: Image.Image, k: int = 5) -> list[str]:
    """Cores dominantes (k-means simples sobre os pixels opacos), da mais comum à menos."""
    im = img.convert("RGBA")
    im.thumbnail((96, 96))
    a = np.asarray(im, np.float32) / 255.0
    px = a[..., :3][a[..., 3] > 0.5]
    if len(px) < k:
        px = a[..., :3].reshape(-1, 3)
    order = np.argsort(luma(px))
    cent = px[order[np.linspace(0, len(px) - 1, k).astype(int)]].copy()
    for _ in range(14):
        d = ((px[:, None, :] - cent[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for j in range(k):
            sel = px[lab == j]
            if len(sel):
                cent[j] = sel.mean(0)
    counts = np.bincount(lab, minlength=k)
    # junta cores quase iguais
    out: list[tuple[int, np.ndarray]] = []
    for j in np.argsort(-counts):
        if counts[j] == 0:
            continue
        if any(np.abs(cent[j] - c).sum() < 0.06 for _, c in out):
            continue
        out.append((int(counts[j]), cent[j]))
    return [rgb_hex(c) for _, c in out]


def auto_colors(palette: list[str]) -> dict:
    """Base = cor dominante; destaque = a mais saturada e diferente; barriga = clara."""
    cols = [hex_rgb(h) for h in palette] or [hex_rgb("#5a6470")]
    base = cols[0]
    others = cols[1:] or [np.clip(base * 1.6 + 0.1, 0, 1)]
    accent = max(others, key=lambda c: saturation(c) * 0.7 + np.abs(c - base).sum() * 0.3)
    light = max(cols, key=lambda c: luma(c))
    belly = np.clip(light * 0.5 + np.array([0.72, 0.74, 0.76]) * 0.5, 0, 1)
    text = np.array([0.96, 0.96, 0.96]) if luma(base) < 0.55 else np.array([0.08, 0.09, 0.1])
    return {"base": rgb_hex(base), "accent": rgb_hex(accent), "belly": rgb_hex(belly), "text": rgb_hex(text)}


# ---------------------------------------------------------------- geometria (cache)

VIEW_AXES = {name: (d, u, v) for name, _label, d, u, v in st.VIEWS}


class Geo:
    """Tudo o que não depende da pintura, calculado uma vez por modelo."""

    def __init__(self, glb: str, cache_dir: str):
        self.glb = glb
        self.mtime = os.path.getmtime(glb)
        self.model = st.Model(glb)
        self.albedo = st.to_float(self.model.albedo).astype(np.float32)
        self.T = self.albedo.shape[0]
        self.lay = st.Layout(self.model)
        os.makedirs(cache_dir, exist_ok=True)
        path = os.path.join(cache_dir, "geo.npz")
        meta = os.path.join(cache_dir, "geo.json")
        stamp = {"v": CACHE_VERSION, "glb_mtime": os.path.getmtime(glb), "glb_size": os.path.getsize(glb)}
        if os.path.exists(path) and os.path.exists(meta) and json.load(open(meta)) == stamp:
            z = np.load(path)
            self.cov = z["cov"]
            self.pos = z["pos"]
            self.nrm = z["nrm"]
            self.canopy = z["canopy"]
            self.ratio = z["ratio"]
            self.vis = {k: z[f"vis_{k}"] for k in VIEW_AXES}
            self.fill_dst = z["fill_dst"]
            self.fill_src = z["fill_src"]
        else:
            self._build()
            np.savez_compressed(
                path,
                cov=self.cov,
                pos=self.pos,
                nrm=self.nrm,
                canopy=self.canopy,
                ratio=self.ratio,
                fill_dst=self.fill_dst,
                fill_src=self.fill_src,
                **{f"vis_{k}": v for k, v in self.vis.items()},
            )
            json.dump(stamp, open(meta, "w"))
        self.lo = self.pos.min(0)
        self.hi = self.pos.max(0)
        self.spots = self._spots()

    def _build(self):
        m, T = self.model, self.T
        tid, bar = st.uv_raster(m, T)
        self.cov = tid >= 0
        pos = st.interp(m.pos, m.tri, tid, bar)[self.cov]
        nrm = st.interp(m.nrm, m.tri, tid, bar)[self.cov]
        nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-9)
        self.pos = pos.astype(np.float32)
        self.nrm = nrm.astype(np.float32)
        self.vis = {}
        for vname in VIEW_AXES:
            zbuf, _tid, _bar = self.lay.render_view(vname)
            x, y, z = self.lay.project(vname, pos)
            zmax = zbuf.copy()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    zmax = np.maximum(zmax, np.roll(np.roll(zbuf, dy, 0), dx, 1))
            xi = np.clip(x.astype(np.int64), 0, self.lay.W - 1)
            yi = np.clip(y.astype(np.int64), 0, self.lay.H - 1)
            self.vis[vname] = z <= zmax[yi, xi] + st.VIEW_EPS
        alb = self.albedo.astype(np.float64)
        self.canopy = st.canopy_mask(alb)
        lum = alb @ np.array([0.2126, 0.7152, 0.0722])
        covf = self.cov.astype(np.float64)
        lo = st.box_blur(lum * covf, 4) / np.maximum(st.box_blur(covf, 4), 1e-6)
        self.ratio = np.clip(lum / np.maximum(lo, 1e-3), 0.7, 1.0).astype(np.float32)
        self._build_fill(12)

    def _build_fill(self, steps: int) -> None:
        """Para cada texel vazio a até `steps` px de uma ilha: o texel coberto mais próximo."""
        T = self.T
        src = np.where(self.cov.ravel(), np.arange(T * T), -1).reshape(T, T)
        for _ in range(steps):
            grow = src.copy()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                nb = np.roll(np.roll(src, dy, 0), dx, 1)
                take = (grow < 0) & (nb >= 0)
                grow[take] = nb[take]
            src = grow
        flat = src.ravel()
        dst = np.nonzero((flat >= 0) & ~self.cov.ravel())[0]
        self.fill_dst = dst.astype(np.int64)
        self.fill_src = flat[dst].astype(np.int64)

    def facing(self, view: str) -> np.ndarray:
        d, _u, _v = VIEW_AXES[view]
        return np.clip(self.nrm @ (-d).astype(np.float32), 0, 1)

    def view_uv(self, view: str):
        _d, u, v = VIEW_AXES[view]
        return self.pos @ u.astype(np.float32), self.pos @ v.astype(np.float32)

    def _cluster(self, view, sel, min_count=150):
        if sel.sum() < min_count:
            return None
        pu, pv = self.view_uv(view)
        return float(np.median(pu[sel])), float(np.median(pv[sel])), pu[sel], pv[sel]

    def _spots(self) -> dict:
        """Pontos de adesivo achados na geometria: deriva, lateral, asas, barriga."""
        lo, hi = self.lo, self.hi
        L = hi[2] - lo[2]
        H = hi[1] - lo[1]
        half = (hi[0] - lo[0]) / 2
        z, y, x = self.pos[:, 2], self.pos[:, 1], self.pos[:, 0]
        spots: dict[str, list[dict]] = {}

        tail, side = [], []
        for view in ("esquerda", "direita"):
            f = self.facing(view)
            base = self.vis[view] & (f > 0.55)
            # deriva: parte alta da traseira
            rear = base & (z < lo[2] + 0.42 * L)
            if rear.sum() > 150:
                ycut = np.percentile(y[rear], 62)
                c = self._cluster(view, rear & (y >= ycut))
                if c:
                    size = float(np.clip((c[3].max() - c[3].min()) * 0.55, 0.35, 1.6))
                    tail.append({"view": view, "u": c[0], "v": c[1], "size": size})
            # lateral: perto do nariz, meia altura
            front = base & (z > hi[2] - 0.42 * L) & (z < hi[2] - 0.16 * L)
            c = self._cluster(view, front)
            if c:
                size = float(np.clip(H * 0.22, 0.25, 0.9))
                side.append({"view": view, "u": c[0], "v": c[1], "size": size})
        if tail:
            spots["deriva"] = tail
        if side:
            spots["lateral"] = side

        wings = []
        f = self.facing("topo")
        top = self.vis["topo"] & (f > 0.6)
        for sgn in (1, -1):
            sel = top & (sgn * x > 0.45 * half)
            c = self._cluster("topo", sel)
            if c:
                wings.append({"view": "topo", "u": c[0], "v": c[1], "size": float(np.clip(half * 0.32, 0.4, 2.2))})
        if wings:
            spots["asas"] = wings

        f = self.facing("baixo")
        sel = self.vis["baixo"] & (f > 0.6) & (np.abs(x) < 0.25 * half) & (z > lo[2] + 0.3 * L) & (z < hi[2] - 0.3 * L)
        c = self._cluster("baixo", sel)
        if c:
            spots["barriga"] = [{"view": "baixo", "u": c[0], "v": c[1], "size": float(np.clip(half * 0.45, 0.5, 2.5))}]
        return spots


_geo_cache: dict[str, Geo] = {}
_geo_lock = threading.Lock()


def get_geo(glb: str, cache_dir: str) -> Geo:
    with _geo_lock:
        g = _geo_cache.get(glb)
        if g is None or g.mtime != os.path.getmtime(glb):
            g = Geo(glb, cache_dir)
            _geo_cache[glb] = g
        return g


# ---------------------------------------------------------------- amostragem


def _mirror(t):
    """Repetição espelhada: a imagem repete sem costura dura."""
    t = np.mod(t, 2.0)
    return 1.0 - np.abs(t - 1.0)


def sample_wrap(img: np.ndarray, s: np.ndarray, t: np.ndarray, mirror=True) -> np.ndarray:
    H, W = img.shape[:2]
    if mirror:
        s, t = _mirror(s), _mirror(t)
    else:
        s, t = np.mod(s, 1.0), np.mod(t, 1.0)
    return st.sample(img, s * (W - 1) + 0.5, t * (H - 1) + 0.5)


def triplanar(img: np.ndarray, pos, nrm, scale, rot_deg, offset, mirror=True) -> np.ndarray:
    """Imagem projetada pelos três eixos, misturada pela normal (sem emendas entre vistas)."""
    H, W = img.shape[:2]
    aspect = H / W
    r = math.radians(rot_deg)
    cr, sr = math.cos(r), math.sin(r)
    w = np.abs(nrm) ** 4
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    out = np.zeros((len(pos), img.shape[2]), np.float32)
    # (eixo da normal, coordenadas no plano)
    planes = ((0, pos[:, 2], pos[:, 1]), (1, pos[:, 2], pos[:, 0]), (2, pos[:, 0], pos[:, 1]))
    for axis, a, b in planes:
        sel = w[:, axis] > 1e-3
        if not sel.any():
            continue
        ra = cr * a[sel] - sr * b[sel]
        rb = sr * a[sel] + cr * b[sel]
        s = ra / scale + offset[0]
        t = -rb / (scale * aspect) + offset[1]
        out[sel] += sample_wrap(img, s, t, mirror).astype(np.float32) * w[sel, axis : axis + 1]
    return out


def recolor(rgb: np.ndarray, palette: list[np.ndarray]) -> np.ndarray:
    """Troca os tons da imagem pela paleta (ordenada por brilho), em faixas de luminância."""
    pal = sorted(palette, key=lambda c: float(luma(c)))
    if len(pal) == 1:
        return np.tile(pal[0], (len(rgb), 1))
    lum = luma(rgb)
    lo, hi = np.percentile(lum, 3), np.percentile(lum, 97)
    t = np.clip((lum - lo) / max(hi - lo, 1e-4), 0, 0.9999) * len(pal)
    idx = t.astype(int)
    return np.stack(pal)[idx]


def remove_background(img: Image.Image, tol: float = 0.16) -> Image.Image:
    """Fundo da cor dos cantos vira transparente (logo em fundo liso)."""
    a = np.asarray(img.convert("RGBA"), np.float32) / 255.0
    if (a[..., 3] < 0.98).mean() > 0.02:
        return img.convert("RGBA")  # já tem transparência
    corners = np.stack([a[0, 0, :3], a[0, -1, :3], a[-1, 0, :3], a[-1, -1, :3]])
    bg = np.median(corners, 0)
    d = np.abs(a[..., :3] - bg).sum(-1)
    alpha = np.clip((d - tol) / tol, 0, 1)
    a[..., 3] = np.minimum(a[..., 3], alpha)
    return Image.fromarray((a * 255).astype(np.uint8), "RGBA")


def text_image(text: str, color: str, outline: str | None = None) -> Image.Image:
    font = st.font(220)
    pad = 24
    tmp = Image.new("RGBA", (10, 10))
    box = ImageDraw.Draw(tmp).textbbox((0, 0), text, font=font)
    w, h = box[2] - box[0] + pad * 2, box[3] - box[1] + pad * 2
    im = Image.new("RGBA", (max(w, 1), max(h, 1)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    col = tuple(int(c * 255) for c in hex_rgb(color)) + (255,)
    kw = {}
    if outline:
        kw = {"stroke_width": 10, "stroke_fill": tuple(int(c * 255) for c in hex_rgb(outline)) + (255,)}
    d.text((pad - box[0], pad - box[1]), text, font=font, fill=col, **kw)
    return im


def stamp(
    geo: Geo, col: np.ndarray, decal: np.ndarray, spot: dict, size: float, off_u: float, off_v: float, rot: float, min_facing: float = 0.5
) -> None:
    """Aplica um adesivo RGBA na vista do ponto (só onde a vista enxerga de frente)."""
    view = spot["view"]
    f = geo.facing(view)
    sel = geo.vis[view] & (f > min_facing)
    if not sel.any():
        return
    pu, pv = geo.view_uv(view)
    du = pu[sel] - (spot["u"] + off_u)
    dv = pv[sel] - (spot["v"] + off_v)
    r = math.radians(-rot)
    cr, sr = math.cos(r), math.sin(r)
    lu = cr * du - sr * dv
    lv = sr * du + cr * dv
    H, W = decal.shape[:2]
    w_m = size
    h_m = size * H / W
    s = lu / w_m + 0.5
    t = 0.5 - lv / h_m
    inside = (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
    if not inside.any():
        return
    idx = np.nonzero(sel)[0][inside]
    c = st.sample(decal, s[inside] * W, t[inside] * H).astype(np.float32)
    a = c[:, 3:4] * np.clip((f[idx] - min_facing) / 0.15, 0, 1)[:, None]
    col[idx] = col[idx] * (1 - a) + c[:, :3] * a


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- modelos

TEMPLATES = {
    "estampa": "Estampa no avião todo",
    "dividida": "Estampa em cima, barriga lisa",
    "base_logo": "Cor lisa + logo",
    "faixa": "Cor + faixa dorsal + logo + número",
    "gabarito": "Pintura completa sobre o gabarito",
}

SPOT_LABELS = {"deriva": "Deriva", "lateral": "Laterais (nariz)", "asas": "Asas (em cima)", "barriga": "Barriga"}


def default_params(template: str, palette: list[str], geo: Geo, image_has_alpha: bool) -> dict:
    c = auto_colors(palette)
    L = float(geo.hi[2] - geo.lo[2])
    p = {
        "template": template,
        "seed": 1,
        "base": c["base"],
        "detail": 0.6,
        "keep_canopy": True,
        # Acabamento da pintura no jogo (matte | satin | gloss | metallic): não muda a textura.
        "finish": "satin",
        "pattern": {
            "enabled": template in ("estampa", "dividida"),
            "scale": round(L * 0.33, 2),
            "rotation": 0,
            "offset": [0.0, 0.0],
            "opacity": 1.0,
            "recolor": False,
            "mirror": True,
        },
        "belly": {"enabled": template in ("dividida", "base_logo", "faixa"), "color": c["belly"]},
        "stripe": {"enabled": template == "faixa", "color": c["accent"], "width": round(float(geo.hi[0] - geo.lo[0]) * 0.06, 2)},
        "logo": {
            "enabled": template in ("base_logo", "faixa"),
            "spots": ["deriva"] if "deriva" in geo.spots else list(geo.spots)[:1],
            "scale": 1.0,
            "offset": [0.0, 0.0],
            "rotation": 0,
            "remove_bg": not image_has_alpha,
            # None = a própria imagem da skin; senão, o arquivo de logo enviado à parte.
            "image": None,
        },
        "number": {"enabled": template == "faixa", "text": "01", "color": c["text"], "spots": ["lateral"], "scale": 1.0, "offset": [0.0, 0.0]},
    }
    if template == "base_logo" and "asas" in geo.spots:
        p["logo"]["spots"] = ["deriva", "asas"] if "deriva" in geo.spots else ["asas"]
    return p


def variation(params: dict, palette: list[str], seed: int) -> dict:
    """Outra versão com a mesma imagem: muda sorteio, escala e cores."""
    rng = random.Random(seed)
    p = copy.deepcopy(params)
    p["seed"] = seed
    cols = palette[:] or [p["base"]]
    rng.shuffle(cols)
    auto = auto_colors(cols)
    if p["template"] != "gabarito":
        p["base"] = auto["base"]
        p["belly"]["color"] = auto["belly"]
        p["stripe"]["color"] = auto["accent"]
        p["number"]["color"] = auto["text"]
    pat = p["pattern"]
    pat["rotation"] = rng.choice([0, 15, 30, 45, 60, 90, 120, 135, 150])
    pat["offset"] = [round(rng.random(), 3), round(rng.random(), 3)]
    pat["scale"] = round(pat["scale"] * rng.uniform(0.7, 1.4), 2)
    if pat["enabled"]:
        pat["recolor"] = rng.random() < 0.4
    p["logo"]["scale"] = round(min(2.5, max(0.4, p["logo"]["scale"] * rng.uniform(0.85, 1.2))), 2)
    p["stripe"]["width"] = round(p["stripe"]["width"] * rng.uniform(0.7, 1.4), 2)
    return p


# ---------------------------------------------------------------- composição


def compose(geo: Geo, params: dict, image: Image.Image, logo_image: Image.Image | None = None) -> np.ndarray:
    """Textura final (T, T, 3) em 0..1. `logo_image` substitui a imagem da skin no logo."""
    p = params
    T = geo.T
    if p["template"] == "gabarito":
        sheet = st.to_float(st.fit_sheet(image, geo.lay))
        _tid, cov, colp, _seen = st.project_sheet(geo.model, geo.lay, sheet, T)
        fac = geo.albedo[cov].astype(np.float64)
        a = colp[:, 3:4]
        col = (colp[:, :3] * a + fac * (1 - a)).astype(np.float32)
    else:
        n = len(geo.pos)
        col = np.tile(hex_rgb(p["base"]), (n, 1)).astype(np.float32)
        ny = geo.nrm[:, 1]
        img = st.to_float(image.convert("RGBA")).astype(np.float32)

        pat = p["pattern"]
        if pat["enabled"]:
            c = triplanar(img, geo.pos, geo.nrm, max(0.05, float(pat["scale"])), float(pat["rotation"]), pat["offset"], pat.get("mirror", True))
            rgb = c[:, :3]
            if pat.get("recolor"):
                pal = [hex_rgb(h) for h in p.get("palette", [])] or [hex_rgb(p["base"])]
                rgb = recolor(rgb, pal).astype(np.float32)
            a = c[:, 3] * float(pat["opacity"])
            if p["template"] == "dividida":
                a = a * smooth(ny, -0.25, 0.05)
            col = col * (1 - a[:, None]) + rgb * a[:, None]

        belly = p["belly"]
        if belly["enabled"]:
            b = smooth(-ny, 0.3, 0.55)[:, None]
            col = col * (1 - b) + hex_rgb(belly["color"]) * b

        stripe = p["stripe"]
        if stripe["enabled"]:
            w = max(0.02, float(stripe["width"])) / 2
            m = (1 - smooth(np.abs(geo.pos[:, 0]), w * 0.85, w)) * smooth(ny, 0.15, 0.35)
            col = col * (1 - m[:, None]) + hex_rgb(stripe["color"]) * m[:, None]

        logo = p["logo"]
        if logo["enabled"]:
            li = (logo_image if logo_image is not None else image).convert("RGBA")
            if logo.get("remove_bg"):
                li = remove_background(li)
            bbox = li.getchannel("A").getbbox()
            if bbox:
                li = li.crop(bbox)
            li.thumbnail((1024, 1024), Image.LANCZOS)
            decal = st.to_float(li).astype(np.float32)
            for name in logo["spots"]:
                for spot in geo.spots.get(name, []):
                    stamp(geo, col, decal, spot, spot["size"] * float(logo["scale"]), logo["offset"][0], logo["offset"][1], float(logo["rotation"]))

        num = p["number"]
        if num["enabled"] and str(num["text"]).strip():
            ti = text_image(str(num["text"]).strip()[:6], num["color"])
            decal = st.to_float(ti).astype(np.float32)
            for name in num["spots"]:
                for spot in geo.spots.get(name, []):
                    stamp(geo, col, decal, spot, spot["size"] * 1.7 * float(num["scale"]), num["offset"][0], num["offset"][1], 0.0, 0.3)
        cov = geo.cov

    detail = float(p.get("detail", 0.6))
    if detail > 0:
        col = col * (geo.ratio[cov] ** detail)[:, None]
    out = np.zeros((T, T, 3), np.float32)
    out[cov] = col
    if p.get("keep_canopy", True):
        out[geo.canopy] = geo.albedo[geo.canopy]
    flat = out.reshape(-1, 3)
    flat[geo.fill_dst] = flat[geo.fill_src]
    return np.clip(out, 0, 1)


def save_outputs(geo: Geo, tex: np.ndarray, base_path: str) -> dict:
    """<base>.webp (jogo) e <base>_thumb.webp (hangar/loja)."""
    img = st.to_img(tex)
    img.save(base_path + ".webp", "WEBP", quality=88, method=4)
    st.make_thumb(geo.model, tex.astype(np.float64), base_path + "_thumb.webp")
    return {"texture": os.path.basename(base_path) + ".webp", "thumb": os.path.basename(base_path) + "_thumb.webp"}
