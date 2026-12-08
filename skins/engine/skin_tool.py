"""
Skins de textura inteira por vistas (topo, baixo, lados, frente, trás).

O artista pinta sobre o gabarito de vistas ortográficas do avião; este script
projeta essa pintura na textura (UV) original do GLB. Não precisa de Blender nem
de mexer no UV: lê o GLB direto (numpy + Pillow).

Uso:
  python skin_tool.py template <modelo.glb> <pasta_saida> [--name f22]
      -> <name>_gabarito.png      vistas sombreadas + contornos + rótulos (guia)
         <name>_base_fabrica.png  as mesmas vistas com a pintura de fábrica, sem luz
         <name>_contorno.png      só contornos e rótulos, fundo transparente (camada)
         preview/*.png            renders do modelo de fábrica

  python skin_tool.py apply <modelo.glb> <pintura.png> <pasta_saida> [--name x]
      [--detail 0.6] [--tex 2048] [--keep-canopy 1]
      -> <name>_albedo.png (textura final), <name>.webp (para o jogo),
         preview/*.png, e um relatório de cobertura.

  python skin_tool.py preview <modelo.glb> <pasta_saida> [--tex textura.png]

Convenção do GLB (a do jogo): Y para cima, nariz em +Z, asa ESQUERDA do piloto em +X.
"""
from __future__ import annotations

import json
import math
import os
import struct
import sys
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SHEET_W = 4096
MARGIN = 0.6  # metros entre painéis
LABEL = 0.42  # metros reservados ao rótulo acima de cada painel
VIEW_EPS = 0.06  # tolerância de profundidade (m) no teste de visibilidade
SHARP = 8.0  # expoente do peso por ângulo: maior = transição mais curta entre vistas

F = np.array([0.0, 0.0, 1.0])  # nariz
U = np.array([0.0, 1.0, 0.0])  # cima
L = np.array([1.0, 0.0, 0.0])  # asa esquerda

# nome, rótulo, direção do olhar d, eixo u (direita na imagem), eixo v (cima na imagem)
VIEWS = [
    ("topo", "TOPO  (visto de cima, nariz →)", -U, F, L),
    ("baixo", "BAIXO  (visto de baixo, nariz →)", U, F, -L),
    ("esquerda", "LADO ESQUERDO  (← nariz)", -L, -F, U),
    ("frente", "FRENTE", -F, L, U),
    ("direita", "LADO DIREITO  (nariz →)", L, F, U),
    ("tras", "TRÁS", F, -L, U),
]


# ---------------------------------------------------------------- GLB


def _accessor(gl, binchunk, idx):
    acc = gl["accessors"][idx]
    bv = gl["bufferViews"][acc["bufferView"]]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    dtype = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[acc["componentType"]]
    itemsize = np.dtype(dtype).itemsize * ncomp
    stride = bv.get("byteStride", itemsize)
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    count = acc["count"]
    if stride == itemsize:
        arr = np.frombuffer(binchunk, dtype, count * ncomp, start).reshape(count, ncomp)
    else:
        raw = np.frombuffer(binchunk, np.uint8, stride * (count - 1) + itemsize, start)
        arr = np.lib.stride_tricks.as_strided(raw, (count, itemsize), (stride, 1)).copy()
        arr = arr.view(dtype).reshape(count, ncomp)
    return arr.astype(np.float64 if dtype == np.float32 else np.int64)


def _node_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], np.float64).reshape(4, 4).T
    t = np.array(node.get("translation", [0, 0, 0]), np.float64)
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    s = np.array(node.get("scale", [1, 1, 1]), np.float64)
    r = np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    )
    m = np.eye(4)
    m[:3, :3] = r * s
    m[:3, 3] = t
    return m


class Model:
    """Triângulos do GLB no referencial do glTF + a textura de cor base."""

    def __init__(self, path: str):
        data = open(path, "rb").read()
        magic, _ver, length = struct.unpack_from("<III", data, 0)
        if magic != 0x46546C67:
            raise SystemExit(f"{path} não é GLB")
        off, gl, binchunk = 12, None, b""
        while off < length:
            clen, ctype = struct.unpack_from("<II", data, off)
            off += 8
            chunk = data[off : off + clen]
            off += clen
            if ctype == 0x4E4F534A:
                gl = json.loads(chunk)
            elif ctype == 0x004E4942:
                binchunk = chunk
        pos, nrm, uv, tris, images = [], [], [], [], set()
        base = 0

        def walk(ni, parent):
            nonlocal base
            node = gl["nodes"][ni]
            m = parent @ _node_matrix(node)
            if "mesh" in node:
                for prim in gl["meshes"][node["mesh"]]["primitives"]:
                    a = prim["attributes"]
                    p = _accessor(gl, binchunk, a["POSITION"])
                    n = _accessor(gl, binchunk, a["NORMAL"]) if "NORMAL" in a else None
                    t = _accessor(gl, binchunk, a["TEXCOORD_0"])
                    idx = _accessor(gl, binchunk, prim["indices"]).reshape(-1, 3)
                    p = p @ m[:3, :3].T + m[:3, 3]
                    if n is None:
                        n = np.zeros_like(p)
                    else:
                        n = n @ np.linalg.inv(m[:3, :3])
                    pos.append(p)
                    nrm.append(n)
                    uv.append(t)
                    tris.append(idx + base)
                    base += len(p)
                    mat = gl["materials"][prim.get("material", 0)]
                    tex = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture")
                    if tex is not None:
                        images.add(gl["textures"][tex["index"]]["source"])
            for c in node.get("children", []):
                walk(c, m)

        scene = gl["scenes"][gl.get("scene", 0)]
        for ni in scene["nodes"]:
            walk(ni, np.eye(4))
        if len(images) != 1:
            raise SystemExit(f"esperava 1 textura de cor base, achei {len(images)}")
        img = gl["images"][images.pop()]
        bv = gl["bufferViews"][img["bufferView"]]
        start = bv.get("byteOffset", 0)
        self.albedo = Image.open(BytesIO(binchunk[start : start + bv["byteLength"]])).convert("RGB")
        self.pos = np.concatenate(pos)
        self.uv = np.concatenate(uv)
        self.tri = np.concatenate(tris)
        n = np.concatenate(nrm)
        # Normais ausentes: usa a normal da face.
        fn = self.face_normals()
        if not np.any(np.linalg.norm(n, axis=1) > 0):
            n = np.zeros_like(self.pos)
            for k in range(3):
                np.add.at(n, self.tri[:, k], fn)
        self.nrm = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        self.lo = self.pos.min(0)
        self.hi = self.pos.max(0)

    def face_normals(self):
        p = self.pos[self.tri]
        n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# ---------------------------------------------------------------- raster


def raster(P, D, W, H, eps=0.0):
    """P (N,3,2) em pixels (x direita, y baixo), D (N,3) profundidade (menor = mais perto).
    Devolve zbuf (H,W), id do triângulo (H,W) e baricêntricas (H,W,3)."""
    zbuf = np.full((H, W), np.inf, np.float64)
    tid = np.full((H, W), -1, np.int64)
    bar = np.zeros((H, W, 3), np.float64)
    for i in range(len(P)):
        p = P[i]
        x0 = max(int(math.floor(p[:, 0].min() - 0.5)), 0)
        x1 = min(int(math.ceil(p[:, 0].max() + 0.5)), W - 1)
        y0 = max(int(math.floor(p[:, 1].min() - 0.5)), 0)
        y1 = min(int(math.ceil(p[:, 1].max() + 0.5)), H - 1)
        if x1 < x0 or y1 < y0:
            continue
        area = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0])
        if abs(area) < 1e-12:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)

        def edge(a, b):
            return (b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])

        w0 = edge(p[1], p[2]) / area
        w1 = edge(p[2], p[0]) / area
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -eps) & (w1 >= -eps) & (w2 >= -eps)
        if not inside.any():
            continue
        z = w0 * D[i, 0] + w1 * D[i, 1] + w2 * D[i, 2]
        zs = zbuf[y0 : y1 + 1, x0 : x1 + 1]
        m = inside & (z < zs)
        zs[m] = z[m]
        tid[y0 : y1 + 1, x0 : x1 + 1][m] = i
        b = bar[y0 : y1 + 1, x0 : x1 + 1]
        b[..., 0][m] = w0[m]
        b[..., 1][m] = w1[m]
        b[..., 2][m] = w2[m]
    return zbuf, tid, bar


def interp(attr, tri, tid, bar):
    """Interpola um atributo por vértice nos pixels cobertos (tid >= 0)."""
    out = np.zeros(tid.shape + (attr.shape[1],), np.float64)
    m = tid >= 0
    t = tri[tid[m]]
    b = bar[m]
    out[m] = attr[t[:, 0]] * b[:, :1] + attr[t[:, 1]] * b[:, 1:2] + attr[t[:, 2]] * b[:, 2:3]
    return out


def sample(img, x, y):
    """Amostra bilinear de img (H,W,C) float nas coordenadas de pixel x, y (centro = +0.5)."""
    H, W = img.shape[:2]
    x = np.clip(x - 0.5, 0, W - 1.0001)
    y = np.clip(y - 0.5, 0, H - 1.0001)
    x0 = np.floor(x).astype(np.int64)
    y0 = np.floor(y).astype(np.int64)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def box_blur(img, r):
    """Box blur (H,W[,C]) por imagem integral."""
    pad = np.pad(img, ((r + 1, r), (r + 1, r)) + ((0, 0),) * (img.ndim - 2), mode="edge")
    c = pad.cumsum(0).cumsum(1)
    k = 2 * r + 1
    s = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return s / (k * k)


def dilate(rgb, mask, steps):
    """Espalha as cores cobertas para as bordas (evita costura escura no mip)."""
    rgb = rgb.copy()
    mask = mask.copy()
    for _ in range(steps):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(mask.shape, np.float64)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sm = np.roll(np.roll(mask, dy, 0), dx, 1)
            acc += np.roll(np.roll(rgb, dy, 0), dx, 1) * sm[..., None]
            cnt += sm
        grow = (~mask) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        mask = mask | grow
    return rgb, mask


# ---------------------------------------------------------------- layout


class Layout:
    """Posição de cada vista na folha. Determinística a partir das medidas do modelo."""

    def __init__(self, model: Model):
        ext = model.hi - model.lo
        self.model = model
        panels = {}
        for name, label, d, u, v in VIEWS:
            pu = model.pos @ u
            pv = model.pos @ v
            panels[name] = dict(label=label, d=d, u=u, v=v, umin=pu.min(), umax=pu.max(), vmin=pv.min(), vmax=pv.max())
        size = {k: (p["umax"] - p["umin"], p["vmax"] - p["vmin"]) for k, p in panels.items()}
        rows = [("topo", "baixo"), ("esquerda", "frente"), ("direita", "tras")]
        width_m = max(MARGIN * 3 + size[a][0] + size[b][0] for a, b in rows)
        s = SHEET_W / width_m
        y = MARGIN
        for a, b in rows:
            h = max(size[a][1], size[b][1])
            x = MARGIN
            for k in (a, b):
                panels[k]["x0"] = x * s
                panels[k]["y0"] = (y + LABEL) * s
                panels[k]["w"] = size[k][0] * s
                panels[k]["h"] = size[k][1] * s
                x += size[k][0] + MARGIN
            y += LABEL + h + MARGIN
        self.scale = s
        self.W = SHEET_W
        self.H = int(math.ceil(y * s / 16) * 16)
        self.panels = panels
        self.ext = ext

    def project(self, name, pts):
        """Pontos 3D -> (x, y) em pixels da folha e profundidade."""
        p = self.panels[name]
        s = self.scale
        x = p["x0"] + (pts @ p["u"] - p["umin"]) * s
        y = p["y0"] + (p["vmax"] - pts @ p["v"]) * s
        z = pts @ p["d"]
        return x, y, z

    def render_view(self, name):
        """Rasteriza o modelo no painel. Devolve zbuf/tid/bar no tamanho da folha inteira (recortado)."""
        m = self.model
        x, y, z = self.project(name, m.pos)
        P = np.stack([x, y], -1)[m.tri]
        D = z[m.tri]
        return raster(P, D, self.W, self.H)


# ---------------------------------------------------------------- helpers


def font(size):
    for f in ("C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/segoeuib.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def to_float(img):
    return np.asarray(img, np.float64) / 255.0


def to_img(a):
    return Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8))


def canopy_mask(albedo: np.ndarray) -> np.ndarray:
    """Cabine dourada/âmbar na textura de fábrica (saturada, matiz laranja/amarela)."""
    r, g, b = albedo[..., 0], albedo[..., 1], albedo[..., 2]
    mx = albedo.max(-1)
    mn = albedo.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    warm = (r >= g) & (g > b) & ((r - b) > 0.08)
    m = warm & (sat > 0.22) & (mx > 0.18)
    # limpa pontos soltos: precisa de vizinhança majoritariamente "cabine"
    dens = box_blur(m.astype(np.float64), 3)
    return dens > 0.45


def uv_raster(model: Model, T: int):
    P = (model.uv * T)[model.tri]
    D = np.zeros(model.tri.shape)
    _z, tid, bar = raster(P, D, T, T, eps=1e-3)
    return tid, bar


def edges(tid, zbuf, thresh=0.12):
    """Contorno (borda com o fundo) e quebras de profundidade."""
    cov = tid >= 0
    e = np.zeros_like(cov)
    zb = np.where(cov, zbuf, 1e9)
    for dy, dx in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        c2 = np.roll(np.roll(cov, dy, 0), dx, 1)
        z2 = np.roll(np.roll(zb, dy, 0), dx, 1)
        e |= cov & (~c2)
        e |= cov & c2 & (z2 - zb > thresh)
    return e


def thicken(mask, r=1):
    out = mask.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out |= np.roll(np.roll(mask, dy, 0), dx, 1)
    return out


# ---------------------------------------------------------------- template


def cmd_template(glb, outdir, name):
    os.makedirs(outdir, exist_ok=True)
    m = Model(glb)
    lay = Layout(m)
    W, H = lay.W, lay.H
    alb = to_float(m.albedo)
    T = alb.shape[0]
    canopy = canopy_mask(alb)
    guide = np.full((H, W, 3), 0.11)
    base = np.full((H, W, 3), 0.11)
    line = np.zeros((H, W), bool)
    hatch = np.zeros((H, W), bool)
    yy, xx = np.mgrid[0:H, 0:W]
    stripes = ((xx + yy) // 10) % 2 == 0
    for vname, *_ in VIEWS:
        zbuf, tid, bar = lay.render_view(vname)
        cov = tid >= 0
        p = lay.panels[vname]
        n = interp(m.nrm, m.tri, tid, bar)
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        light = -p["d"] * 0.75 + p["v"] * 0.45 - p["u"] * 0.3
        light /= np.linalg.norm(light)
        lam = np.abs(n @ light)
        shade = 0.42 + 0.5 * lam
        # Quanto desta área é pintada POR ESTA vista (o resto vem de outra vista).
        ws = {k: np.clip(n[cov] @ (-lay.panels[k]["d"]), 0, 1) ** SHARP for k, *_ in VIEWS}
        share = ws[vname] / np.maximum(sum(ws.values()), 1e-9)
        own = 0.28 + 0.72 * np.clip(share * 1.6, 0, 1)
        guide[cov] = np.array([0.80, 0.82, 0.85]) * shade[cov, None] * own[:, None]
        uvp = interp(m.uv, m.tri, tid, bar)
        c = sample(alb, uvp[cov, 0] * T, uvp[cov, 1] * T)
        base[cov] = c
        cm = sample(canopy[..., None].astype(np.float64), uvp[cov, 0] * T, uvp[cov, 1] * T)[:, 0] > 0.5
        hm = np.zeros((H, W), bool)
        hm[cov] = cm
        hatch |= hm
        line |= edges(tid, zbuf)
    line = thicken(line, 1)
    # cabine: hachura vermelha no guia ("não pinta")
    guide[hatch & stripes] = guide[hatch & stripes] * 0.4 + np.array([0.85, 0.2, 0.2]) * 0.6
    guide[line] = (0.02, 0.03, 0.05)

    over = np.zeros((H, W, 4), np.float64)
    over[line] = (0.0, 0.0, 0.0, 1.0)
    over[hatch & stripes & ~line] = (0.9, 0.15, 0.15, 0.55)

    gimg = to_img(guide)
    oimg = Image.fromarray(np.clip(over * 255, 0, 255).astype(np.uint8), "RGBA")
    for img in (gimg, oimg):
        annotate(img, lay)
    gimg.save(os.path.join(outdir, f"{name}_gabarito.png"))
    oimg.save(os.path.join(outdir, f"{name}_contorno.png"))
    to_img(base).save(os.path.join(outdir, f"{name}_base_fabrica.png"))
    json.dump(
        {"name": name, "size": [W, H], "px_per_m": lay.scale, "panels": {k: {kk: (vv.tolist() if hasattr(vv, "tolist") else vv) for kk, vv in p.items()} for k, p in lay.panels.items()}},
        open(os.path.join(outdir, f"{name}_layout.json"), "w"),
        indent=1,
    )
    render_previews(m, alb, os.path.join(outdir, "preview"))
    print(f"GABARITO {W}x{H} px  escala {lay.scale:.0f} px/m  -> {outdir}")


def annotate(img, lay):
    d = ImageDraw.Draw(img)
    f = font(int(lay.scale * 0.24))
    fs = font(int(lay.scale * 0.15))
    white = (235, 238, 242, 255) if img.mode == "RGBA" else (235, 238, 242)
    dim = (150, 158, 170, 255) if img.mode == "RGBA" else (150, 158, 170)
    for k, p in lay.panels.items():
        d.text((p["x0"], p["y0"] - lay.scale * 0.36), p["label"], font=f, fill=white)
        # régua de 1 m
        x0, y1 = p["x0"], p["y0"] + p["h"] + lay.scale * 0.12
        d.line([(x0, y1), (x0 + lay.scale, y1)], fill=dim, width=3)
        d.text((x0 + lay.scale + 8, y1 - lay.scale * 0.09), "1 m", font=fs, fill=dim)
    foot = (
        "Pinte por cima das silhuetas (fora delas é ignorado). Áreas ESCURAS numa vista são pintadas por outra vista. "
        "Transparente = mantém a fábrica. Listras vermelhas = cabine (não é pintada)."
    )
    d.text((lay.scale * MARGIN, lay.H - lay.scale * 0.32), foot, font=fs, fill=dim)


# ---------------------------------------------------------------- apply


def project_sheet(m: Model, lay: Layout, sheet: np.ndarray, T: int):
    """Para cada texel da textura: média das vistas que o enxergam, pesada pelo ângulo."""
    tid, bar = uv_raster(m, T)
    cov = tid >= 0
    pos = interp(m.pos, m.tri, tid, bar)[cov]
    nrm = interp(m.nrm, m.tri, tid, bar)[cov]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-9)
    n = len(pos)
    acc = np.zeros((n, 4))
    wsum = np.zeros(n)
    best_w = np.full(n, -1.0)
    best_c = np.zeros((n, 4))
    bestvis_w = np.full(n, -1.0)
    bestvis_c = np.zeros((n, 4))
    for vname, *_ in VIEWS:
        p = lay.panels[vname]
        zbuf, vtid, _ = lay.render_view(vname)
        x, y, z = lay.project(vname, pos)
        facing = np.clip(nrm @ (-p["d"]), 0, 1)
        w = facing**SHARP
        xi = np.clip(x.astype(np.int64), 0, lay.W - 1)
        yi = np.clip(y.astype(np.int64), 0, lay.H - 1)
        # Visível se, em algum pixel 3x3 vizinho, a superfície da frente não está
        # à frente do texel (o fundo conta como infinito). Tolera a borda da silhueta.
        zmax = zbuf.copy()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                zmax = np.maximum(zmax, np.roll(np.roll(zbuf, dy, 0), dx, 1))
        vis = z <= zmax[yi, xi] + VIEW_EPS
        c = sample(sheet, x, y)
        wv = w * vis
        acc += c * wv[:, None]
        wsum += wv
        better = facing > best_w
        best_w[better] = facing[better]
        best_c[better] = c[better]
        bv = vis & (facing > 0.02) & (facing > bestvis_w)
        bestvis_w[bv] = facing[bv]
        bestvis_c[bv] = c[bv]
    out = best_c.copy()  # ninguém enxerga (ex.: dentro da entrada de ar): vista mais de frente
    seen = bestvis_w > 0
    out[seen] = bestvis_c[seen]  # visto só de raspão: a vista visível mais de frente
    blend = wsum > 1e-9
    out[blend] = acc[blend] / wsum[blend, None]
    return tid, cov, out, seen


def cmd_apply(glb, sheet_path, outdir, name, detail, T, keep_canopy):
    os.makedirs(outdir, exist_ok=True)
    m = Model(glb)
    lay = Layout(m)
    try:
        sheet_img = fit_sheet(Image.open(sheet_path), lay)
    except ValueError as e:
        raise SystemExit(f"ERRO: {e}")
    sheet = to_float(sheet_img)
    alb_src = to_float(m.albedo)
    if alb_src.shape[0] != T:
        alb_src = to_float(m.albedo.resize((T, T), Image.LANCZOS))
    tid, cov, col, seen = project_sheet(m, lay, sheet, T)
    fac = alb_src[cov]
    a = col[:, 3:4]
    rgb = col[:, :3] * a + fac * (1 - a)

    # Detalhe fino da fábrica (linhas de painel, sujeira): passa-alta da luminância.
    if detail > 0:
        luma = alb_src @ np.array([0.2126, 0.7152, 0.0722])
        covf = cov.astype(np.float64)
        lo = box_blur(luma * covf, 4) / np.maximum(box_blur(covf, 4), 1e-6)
        # Só escurece: mantém linhas de painel e some com letras claras de fábrica.
        ratio = np.clip(luma / np.maximum(lo, 1e-3), 0.7, 1.0)
        rgb = rgb * (ratio[cov] ** detail)[:, None]

    out = np.zeros((T, T, 3))
    out[cov] = rgb
    if keep_canopy:
        cm = canopy_mask(alb_src)
        out[cm] = alb_src[cm]
    out, _ = dilate(out, cov, 12)
    img = to_img(out)
    png = os.path.join(outdir, f"{name}_albedo.png")
    img.save(png)
    webp = os.path.join(outdir, f"{name}.webp")
    img.save(webp, "WEBP", quality=88, method=6)
    opaque = float((sheet[..., 3] > 0.5).mean())
    print(f"COBERTURA texels={int(cov.sum())} vistos={seen.mean() * 100:.1f}% sem_vista(fallback)={(~seen).mean() * 100:.1f}%  folha_opaca={opaque * 100:.0f}%")
    print(f"TEXTURA {png}  ({T}px)  webp={os.path.getsize(webp) // 1024} KB")
    render_previews(m, to_float(img), os.path.join(outdir, "preview"))
    make_thumb(m, to_float(img), os.path.join(outdir, f"{name}_thumb.webp"))
    print(f"MINIATURA {name}_thumb.webp")
    return out


def fit_sheet(sheet_img: Image.Image, lay: "Layout") -> Image.Image:
    """Confere a proporção da pintura com o gabarito e ajusta o tamanho."""
    sheet_img = sheet_img.convert("RGBA")
    sw, sh = sheet_img.size
    if (sw, sh) != (lay.W, lay.H):
        if abs(sw / sh - lay.W / lay.H) > 0.01:
            raise ValueError(f"a pintura tem {sw}x{sh}; o gabarito tem {lay.W}x{lay.H} (proporção diferente)")
        sheet_img = sheet_img.resize((lay.W, lay.H), Image.LANCZOS)
    return sheet_img


def make_thumb(m: "Model", tex: np.ndarray, path: str, size=(360, 228)) -> None:
    """Miniatura do seletor do hangar (vista 3/4, recortada no avião)."""
    d, up = PREVIEWS["tres_quartos"]
    tq = render(m, tex, d, up, W=900, H=570)
    arr = np.asarray(tq, np.float64)
    # o fundo é um degradê vertical: compara cada pixel com a primeira coluna da linha
    ys, xs = np.nonzero(np.abs(arr - arr[:, :1]).sum(-1) > 12)
    if len(xs):
        pad = 14
        tq = tq.crop((max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad, tq.width), min(ys.max() + pad, tq.height)))
    tq.thumbnail(size, Image.LANCZOS)
    tq.save(path, "WEBP", quality=85)


# ---------------------------------------------------------------- preview


def frame(d, up):
    d = d / np.linalg.norm(d)
    u = np.cross(up, -d)
    u /= np.linalg.norm(u)
    v = np.cross(-d, u)
    return d, u, v


def render(m: Model, tex: np.ndarray, d, up, W=1200, H=760):
    d, u, v = frame(np.asarray(d, float), np.asarray(up, float))
    pu, pv, pz = m.pos @ u, m.pos @ v, m.pos @ d
    s = min(W / (pu.max() - pu.min()), H / (pv.max() - pv.min())) * 0.9
    cx, cy = (pu.max() + pu.min()) / 2, (pv.max() + pv.min()) / 2
    x = W / 2 + (pu - cx) * s
    y = H / 2 - (pv - cy) * s
    zbuf, tid, bar = raster(np.stack([x, y], -1)[m.tri], pz[m.tri], W, H)
    cov = tid >= 0
    T = tex.shape[0]
    uvp = interp(m.uv, m.tri, tid, bar)[cov]
    n = interp(m.nrm, m.tri, tid, bar)[cov]
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    # luz do sol de cima/lado + céu
    sun = np.array([0.4, 0.85, 0.35])
    sun /= np.linalg.norm(sun)
    lam = np.clip(n @ sun, 0, 1)
    face = np.where((n @ -d) < 0, -1.0, 1.0)  # duas faces
    lam = np.clip((n * face[:, None]) @ sun, 0, 1)
    ny = (n * face[:, None])[:, 1]
    sky = 0.42 + 0.12 * ny + 0.25 * np.clip(-ny, 0, 1)  # céu + luz rebatida do chão
    c = sample(tex[..., :3], uvp[:, 0] * T, uvp[:, 1] * T)
    img = np.zeros((H, W, 3))
    grad = np.linspace(0.62, 0.40, H)[:, None, None]
    img[:] = np.array([0.55, 0.65, 0.78]) * grad / 0.62
    img[cov] = c * (sky + 0.85 * lam)[:, None]
    e = thicken(edges(tid, zbuf, 0.25), 0)
    img[e & cov] *= 0.55
    return to_img(img)


PREVIEWS = {
    "tres_quartos": ((-0.9, -0.75, -1.0), (0, 1, 0)),
    "topo": ((0, -1, 0), (0, 0, 1)),
    "baixo": ((0, 1, 0), (0, 0, 1)),
    "lado": ((1, 0, 0), (0, 1, 0)),
    "traseira_3q": ((0.8, -0.6, 1.0), (0, 1, 0)),
}


def render_previews(m, tex, outdir):
    os.makedirs(outdir, exist_ok=True)
    for k, (d, up) in PREVIEWS.items():
        render(m, tex, d, up).save(os.path.join(outdir, f"{k}.png"))
    # folha de contato
    ims = [Image.open(os.path.join(outdir, f"{k}.png")) for k in PREVIEWS]
    w, h = ims[0].size
    sheet = Image.new("RGB", (w * 2, h * 3), (20, 24, 30))
    for i, im in enumerate(ims):
        sheet.paste(im, ((i % 2) * w, (i // 2) * h))
    sheet.resize((w, int(h * 1.5))).save(os.path.join(outdir, "contato.png"))


def cmd_preview(glb, outdir, tex):
    m = Model(glb)
    t = to_float(Image.open(tex).convert("RGB")) if tex else to_float(m.albedo)
    render_previews(m, t, outdir)
    print("PREVIEW", outdir)


# ---------------------------------------------------------------- cli


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return
    cmd = argv[0]
    pos = [a for a in argv[1:] if not a.startswith("--")]
    opts = {}
    rest = argv[1:]
    i = 0
    pos = []
    while i < len(rest):
        if rest[i].startswith("--"):
            opts[rest[i]] = rest[i + 1]
            i += 2
        else:
            pos.append(rest[i])
            i += 1
    if cmd == "template":
        cmd_template(pos[0], pos[1], opts.get("--name", "aviao"))
    elif cmd == "apply":
        cmd_apply(
            pos[0], pos[1], pos[2], opts.get("--name", "skin"),
            float(opts.get("--detail", "0.6")), int(opts.get("--tex", "2048")), opts.get("--keep-canopy", "1") == "1",
        )
    elif cmd == "preview":
        cmd_preview(pos[0], pos[1], opts.get("--tex"))
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
