"""Gera public/svg com o tema do jogo. Texto vira curva (abre igual em qualquer editor).

    pip install fonttools
    python scripts/gerar_svgs.py
"""
import math
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

PACK = Path(__file__).resolve().parent.parent
OUT = PACK / "public" / "svg"
FONTS = PACK / "public" / "fonts"

BLACK, PANEL, LINE, LINE_HOT = "#0e0e10", "#1a1a1e", "#3a3a3e", "#55555c"
GREY, WHITE, RED, HOT = "#8c8c93", "#f5f5f7", "#d11e24", "#f22e29"
OK, WARN, CYAN = "#7dffa0", "#ff8c1e", "#2ff3e0"

_fonts: dict = {}


def largura(s: str, size: float, track: float = 0.04, font: str = "BebasNeue-Regular") -> float:
    f = TTFont(FONTS / f"{font}.ttf")
    glyphs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm
    return sum(glyphs[cmap[ord(ch)]].width + track * upm for ch in s) * size / upm


def text(s: str, x: float, y: float, size: float, fill: str = WHITE, track: float = 0.04,
         font: str = "BebasNeue-Regular", anchor: str = "start") -> str:
    if font not in _fonts:
        f = TTFont(FONTS / f"{font}.ttf")
        _fonts[font] = (f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm)
    glyphs, cmap, upm = _fonts[font]
    k = size / upm
    cx, parts = 0.0, []
    for ch in s:
        name = cmap.get(ord(ch), cmap[ord(" ")])
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        d = pen.getCommands()
        if d:
            parts.append(f'<path transform="translate({cx:.1f} 0)" d="{d}"/>')
        cx += glyphs[name].width + track * upm
    width = (cx - track * upm) * k
    x -= {"start": 0, "middle": width / 2, "end": width}[anchor]
    return (f'<g fill="{fill}" transform="translate({x:.1f} {y:.1f}) scale({k:.5f} {-k:.5f})">'
            + "".join(parts) + "</g>")


def save(name: str, w: int, h: int, body: str) -> None:
    dst = OUT / f"{name}.svg"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}">{body}</svg>\n', encoding="utf-8")


def poly(pts, fill="none", stroke=None, sw=2, extra=""):
    p = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    s = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ""
    return f'<polygon points="{p}" fill="{fill}"{s} {extra}/>'


def line(x1, y1, x2, y2, c=OK, sw=3, extra=""):
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{c}" stroke-width="{sw}" {extra}/>'


def circle(cx, cy, r, stroke=OK, sw=3, fill="none", extra=""):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>'


def cut(x, y, w, h, c=18):
    """Painel com canto cortado em cima à direita e embaixo à esquerda."""
    return [(x, y), (x + w - c, y), (x + w, y + c), (x + w, y + h), (x + c, y + h), (x, y + h - c)]


# Planta de um caça de 5ª geração, nariz para cima, caixa 200×240.
JET = [(100, 0), (109, 34), (113, 74), (128, 96), (196, 146), (196, 160), (134, 156), (130, 176),
       (166, 210), (164, 224), (122, 214), (114, 232), (104, 220), (100, 226), (96, 220),
       (86, 232), (78, 214), (36, 224), (34, 210), (70, 176), (66, 156), (4, 160), (4, 146),
       (72, 96), (87, 74), (91, 34)]


def jet(x, y, s, fill=WHITE, rot=0, extra=""):
    pts = " ".join(f"{px},{py}" for px, py in JET)
    return (f'<g transform="translate({x} {y}) rotate({rot}) scale({s}) translate(-100 -120)" {extra}>'
            f'<polygon points="{pts}" fill="{fill}"/></g>')


def marca() -> None:
    def wordmark(fg):
        return (text("AIR FORCE", 40, 190, 190, fg) + text("DASHI", 40, 360, 190, HOT)
                + poly([(40, 392), (520, 392), (498, 416), (40, 416)], RED))

    save("marca/wordmark-empilhado", 800, 450, wordmark(WHITE))
    save("marca/wordmark-empilhado-escuro", 800, 450, wordmark(BLACK))
    save("marca/wordmark-linha", int(60 + largura("AIR FORCE DASHI", 180)), 220,
         text("AIR FORCE", 30, 160, 180) + text("DASHI", 30 + largura("AIR FORCE ", 180), 160, 180, HOT)
         + poly([(30, 184), (30 + largura("AIR FORCE", 180), 184), (12 + largura("AIR FORCE", 180), 202), (30, 202)], RED))

    hexa = [(300, 20), (542, 160), (542, 440), (300, 580), (58, 440), (58, 160)]
    inner = [(300, 52), (514, 176), (514, 424), (300, 548), (86, 424), (86, 176)]
    save("marca/emblema-hex", 600, 600,
         poly(hexa, "#9aa0a8") + poly(inner, PANEL, LINE_HOT, 4)
         + jet(300, 268, 1.35, "#3c424b", 45) + jet(296, 262, 1.28, "#c9ced6", 45)
         + poly([(110, 410), (490, 410), (468, 480), (132, 480)], BLACK, "#9aa0a8", 5)
         + text("AIR FORCE DASHI", 300, 466, 58, WHITE, 0.04, anchor="middle"))
    save("marca/silhueta-caca", 200, 240, f'<polygon points="{" ".join(f"{x},{y}" for x, y in JET)}" fill="{WHITE}"/>')
    save("marca/cauda-vermelha", 360, 40, poly([(0, 0), (360, 0), (318, 40), (0, 40)], RED))


def hud() -> None:
    c = 200
    reticle = circle(c, c, 70) + circle(c, c, 5, fill=OK)
    for a in (0, 90, 180, 270):
        dx, dy = math.cos(math.radians(a)), math.sin(math.radians(a))
        reticle += line(c + dx * 80, c + dy * 80, c + dx * 140, c + dy * 140)
    save("hud/mira", 400, 400, reticle)

    for nome, cor in (("trava-buscando", OK), ("trava-travado", HOT)):
        b = ""
        for sx in (-1, 1):
            for sy in (-1, 1):
                x, y = c + sx * 150, c + sy * 150
                b += f'<path d="M{x - sx * 70} {y}H{x}V{y - sy * 70}" fill="none" stroke="{cor}" stroke-width="10"/>'
        if "travado" in nome:
            b += poly([(c, c - 60), (c + 60, c), (c, c + 60), (c - 60, c)], "none", cor, 8)
            b += text("LOCK", c, 392, 56, cor, 0.2, anchor="middle")
        save(f"hud/{nome}", 400, 400, b)

    radar = circle(c, c, 190, LINE_HOT, 4, "#101216")
    for r in (60, 125):
        radar += circle(c, c, r, LINE, 2)
    radar += line(c, 10, c, 390, LINE, 2) + line(10, c, 390, c, LINE, 2)
    save("hud/radar-base", 400, 400, radar)
    save("hud/radar-varredura", 400, 400,
         f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="{OK}" stop-opacity="0"/>'
         f'<stop offset="1" stop-color="{OK}" stop-opacity="0.55"/></linearGradient></defs>'
         f'<path d="M200 200L105 35A190 190 0 0 1 200 10Z" fill="url(#g)"/>' + line(c, c, c, 10))

    for nome, rotulo, base, passo in (("fita-velocidade", "VEL KT", 400, 25), ("fita-altitude", "ALT M", 500, 50)):
        esq = "vel" in nome
        ex = 190 if esq else 70
        d = line(ex, 90, ex, 710, OK, 3, 'opacity="0.6"')
        for i in range(13):
            y = 700 - i * 50
            longo = i % 4 == 0
            comp = 34 if longo else 18
            d += line(ex - comp if esq else ex, y, ex if esq else ex + comp, y)
            if longo:
                d += text(str(base + i * passo), ex - 48 if esq else ex + 48, y + 12, 36, OK, 0.06,
                          "Barlow-SemiBold", "end" if esq else "start")
        d += text(rotulo, 130, 56, 42, OK, 0.12, anchor="middle")
        save(f"hud/{nome}", 260, 740, d)

    anel = (circle(c, c, 160, "#27343a", 46) + circle(c, c, 160, CYAN, 12)
            + circle(c, c, 190, "#6b747c", 6, extra='stroke-dasharray="60 39"'))
    save("hud/anel-checkpoint", 400, 400, anel)

    stripes = "".join(poly([(x, 0), (x + 30, 0), (x - 10, 40), (x - 40, 40)], BLACK) for x in range(40, 940, 60))
    for nome, cor, msg in (("alerta-missil", HOT, "MÍSSIL — SOLTE FLARES"), ("alerta-altitude", WARN, "PUXE PARA CIMA")):
        save(f"hud/{nome}", 900, 220,
             f'<rect width="900" height="40" fill="{cor}"/>{stripes}'
             f'<rect y="40" width="900" height="140" fill="{BLACK}" opacity="0.92"/>'
             + text(msg, 450, 144, 100, cor, 0.08, anchor="middle")
             + f'<rect y="180" width="900" height="40" fill="{cor}"/><g transform="translate(0 180)">{stripes}</g>')

    save("hud/marcador-alvo", 200, 200,
         poly([(100, 20), (180, 100), (100, 180), (20, 100)], "none", HOT, 10)
         + circle(100, 100, 10, HOT, 0, HOT))


def molduras() -> None:
    save("molduras/painel", 900, 500,
         poly(cut(3, 3, 894, 494, 40), PANEL, LINE, 3) + line(3, 3, 857, 3, RED, 8))
    save("molduras/painel-vermelho", 900, 500,
         poly(cut(3, 3, 894, 494, 40), "#2a1114", RED, 4))
    save("molduras/lower-third", 1000, 200,
         poly(cut(0, 0, 1000, 200, 34), BLACK, extra='opacity="0.9"')
         + f'<rect width="14" height="166" fill="{HOT}"/>' + line(14, 2, 966, 2, LINE, 3))
    save("molduras/cantos-hud", 1080, 1920, "".join(
        f'<path d="{d}" fill="none" stroke="{WHITE}" stroke-width="6" opacity="0.75"/>' for d in (
            "M48 168V48H168", "M912 48H1032V168", "M48 1752V1872H168", "M912 1872H1032V1752")))
    save("molduras/botao-jogue-agora", 720, 180,
         poly(cut(0, 0, 720, 180, 38), RED)
         + text("JOGUE AGORA", 360, 128, 112, WHITE, 0.08, anchor="middle"))
    save("molduras/selo-gratis-no-navegador", 640, 130,
         poly(cut(3, 3, 634, 124, 26), BLACK, WHITE, 4)
         + text("DIRETO NO NAVEGADOR", 320, 90, 68, WHITE, 0.08, anchor="middle"))
    save("molduras/etiqueta-novo", 300, 100,
         poly([(0, 0), (300, 0), (270, 100), (0, 100)], RED) + text("NOVO", 128, 76, 72, WHITE, 0.1, anchor="middle"))
    # Guia: o que a interface do Reels/TikTok/Shorts cobre. Só para edição, não exportar.
    save("molduras/guia-area-segura", 1080, 1920,
         f'<rect width="1080" height="220" fill="{HOT}" opacity="0.25"/>'
         f'<rect y="1500" width="1080" height="420" fill="{HOT}" opacity="0.25"/>'
         f'<rect x="940" y="220" width="140" height="1280" fill="{HOT}" opacity="0.18"/>'
         + text("ÁREA COBERTA PELA REDE", 540, 140, 56, WHITE, anchor="middle"))


def fundos() -> None:
    g = "".join(line(x, 0, x, 1920, WHITE, 1, 'opacity="0.05"') for x in range(0, 1081, 72))
    g += "".join(line(0, y, 1080, y, WHITE, 1, 'opacity="0.05"') for y in range(0, 1921, 72))
    glow = (f'<defs><radialGradient id="r" cx="0.15" cy="0" r="0.9"><stop offset="0" stop-color="{RED}" stop-opacity="0.35"/>'
            f'<stop offset="1" stop-color="{RED}" stop-opacity="0"/></radialGradient></defs>')
    save("fundos/grade-vertical", 1080, 1920,
         glow + f'<rect width="1080" height="1920" fill="{BLACK}"/><rect width="1080" height="1920" fill="url(#r)"/>' + g)
    save("fundos/listras-perigo", 1080, 80,
         f'<rect width="1080" height="80" fill="{RED}"/>'
         + "".join(poly([(x, 0), (x + 40, 0), (x - 40, 80), (x - 80, 80)], BLACK) for x in range(80, 1240, 90)))
    vel = "".join(
        line(80 + (i * 197) % 920, (i * 431) % 1700, 80 + (i * 197) % 920, (i * 431) % 1700 + 120 + (i * 67) % 260,
             WHITE, 2 + i % 3, f'opacity="{0.08 + (i % 5) * 0.04:.2f}"') for i in range(46))
    save("fundos/linhas-de-velocidade", 1080, 1920, vel)


def icone(nome: str, body: str) -> None:
    save(f"icones/{nome}", 128, 128,
         f'<g fill="none" stroke="{WHITE}" stroke-width="7" stroke-linejoin="miter">{body}</g>')


def icones() -> None:
    icone("modo-checkpoint", f'<ellipse cx="64" cy="64" rx="34" ry="50"/><ellipse cx="64" cy="64" rx="16" ry="30" stroke="{HOT}"/>')
    icone("modo-anti-drone", f'<path d="M30 30L98 98M98 30L30 98"/><circle cx="26" cy="26" r="16"/><circle cx="102" cy="26" r="16"/>'
          f'<circle cx="26" cy="102" r="16"/><circle cx="102" cy="102" r="16"/><rect x="48" y="48" width="32" height="32" fill="{HOT}" stroke="none"/>')
    icone("modo-tiro-ao-alvo", f'<circle cx="64" cy="64" r="48"/><circle cx="64" cy="64" r="28"/><circle cx="64" cy="64" r="8" fill="{HOT}" stroke="none"/>')
    icone("modo-ataque", f'<path d="M12 112H116M24 112V70H52V112M64 112V50H100V112"/><path d="M26 14L62 50M62 28V50H40" stroke="{HOT}"/>')
    icone("modo-time-vs-time", jet(40, 64, 0.34, WHITE, 90, 'stroke="none"') + jet(88, 64, 0.34, HOT, -90, 'stroke="none"'))
    icone("modo-voo-livre", f'<path d="M8 104L44 56L66 84L84 62L120 104Z"/>' + jet(76, 30, 0.26, HOT, 70, 'stroke="none"'))
    icone("navegador", f'<rect x="12" y="22" width="104" height="84"/><path d="M12 44H116"/><path d="M52 60L84 76L52 92Z" fill="{HOT}" stroke="none"/>')
    icone("multiplayer", f'<circle cx="64" cy="64" r="50"/><path d="M14 64H114M64 14C32 40 32 88 64 114M64 14C96 40 96 88 64 114"/>')
    icone("sem-pay-to-win", f'<path d="M64 12L108 28V64C108 90 90 108 64 118C38 108 20 90 20 64V28Z"/><path d="M42 64L58 80L88 48" stroke="{HOT}"/>')
    icone("mapa-real", f'<path d="M64 116C40 86 28 68 28 50A36 36 0 0 1 100 50C100 68 88 86 64 116Z"/><circle cx="64" cy="50" r="13" fill="{HOT}" stroke="none"/>')
    icone("frota", jet(64, 64, 0.48, WHITE, 0, 'stroke="none"'))
    icone("medalha", f'<path d="M42 10L64 52L86 10"/><circle cx="64" cy="82" r="34"/><path d="M64 64L70 76L83 78L74 87L76 100L64 94L52 100L54 87L45 78L58 76Z" fill="{HOT}" stroke="none"/>')
    icone("patente", f'<path d="M24 46L64 20L104 46M24 76L64 50L104 76"/><path d="M24 106L64 80L104 106" stroke="{HOT}"/>')
    icone("hud", f'<circle cx="64" cy="64" r="22"/><path d="M64 14V42M64 86V114M14 64H42M86 64H114"/><circle cx="64" cy="64" r="5" fill="{HOT}" stroke="none"/>')
    icone("camera", f'<rect x="14" y="36" width="72" height="56"/><path d="M86 54L116 40V88L86 74"/><circle cx="34" cy="56" r="7" fill="{HOT}" stroke="none"/>')
    icone("skin", f'<path d="M20 20H92V50H20Z"/><path d="M92 34H108V66H62V82"/><rect x="52" y="82" width="20" height="32" fill="{HOT}" stroke="none"/>')


def teclas() -> None:
    def tecla(nome, rotulo, w=140, cor=WHITE):
        save(f"teclas/{nome}", w, 140,
             poly(cut(4, 4, w - 8, 132, 22), PANEL, LINE_HOT, 5)
             + f'<rect x="4" y="124" width="{w - 30}" height="12" fill="{RED}"/>'
             + text(rotulo, w / 2, 96, 72, cor, 0.06, anchor="middle"))

    for k in "wasdxfecqrvm":
        tecla(k, k.upper())
    tecla("shift", "SHIFT", 260)
    tecla("espaco", "ESPAÇO", 340)
    tecla("esc", "ESC", 180)
    tecla("enter", "ENTER", 260)
    save("teclas/mouse", 140, 200,
         f'<rect x="20" y="10" width="100" height="180" rx="50" fill="{PANEL}" stroke="{LINE_HOT}" stroke-width="5"/>'
         f'<path d="M70 10V80M20 80H120" stroke="{LINE_HOT}" stroke-width="5" fill="none"/>'
         f'<path d="M68 14C42 16 24 36 23 76H68Z" fill="{RED}"/>')


if __name__ == "__main__":
    marca()
    hud()
    molduras()
    fundos()
    icones()
    teclas()
    print(len(list(OUT.rglob("*.svg"))), "SVGs em", OUT)
