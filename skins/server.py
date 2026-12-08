"""
Estúdio de skins — servidor local do painel Ops (sem IA, só Python + numpy + Pillow).

  python skins/server.py            (porta 8790; SKINS_PORT muda)

O painel Ops (aba Skins) fala com este servidor para: listar aeronaves, criar um
projeto a partir de uma imagem, gerar versões (ajuste / variação), aprovar ou
reprovar e confirmar. Publicar (Storage + banco + loja) é feito pelo painel na
API do jogo, com a textura confirmada daqui.

Escuta só em 127.0.0.1. Os arquivos ficam em skins/data/ (fora do git).
"""
from __future__ import annotations

import base64
import io
import json
import mimetypes
import os
import re
import secrets
import shutil
import sys
import threading
import time
import traceback
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "engine"))

from PIL import Image  # noqa: E402

import compose as cp  # noqa: E402
import skin_tool as st  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, ".."))
MODELS = os.path.join(ROOT, "apps", "web", "public", "models")
DATA = os.path.join(HERE, "data")
PROJECTS = os.path.join(DATA, "projects")
CACHE = os.path.join(DATA, "cache")
TEMPLATES = os.path.join(DATA, "templates")
PORT = int(os.environ.get("SKINS_PORT", "8790"))
VERSION = "1.0"
MAX_BODY = 60 * 1024 * 1024

# id = valor do enum Aircraft (packages/shared-types); arquivo = *_MODEL_URL do JetModel.ts
AIRCRAFT = [
    (0, "f22", "F-22 Raptor", "f22_game.glb"),
    (1, "f15", "F-15 Eagle", "f15_game.glb"),
    (2, "f16", "F-16 Fighting Falcon", "f16_game.glb"),
    (3, "fa18", "F/A-18F Super Hornet", "fa18_game.glb"),
    (4, "typhoon", "Eurofighter Typhoon", "typhoon_game.glb"),
    (5, "rafale", "Rafale M", "rafale_game.glb"),
    (6, "su35", "Su-35", "su35_game.glb"),
    (7, "f35", "F-35 Lightning II", "f35_game.glb"),
    (8, "f14", "F-14 Tomcat", "f14_game.glb"),
    (9, "gripen", "JAS 39 Gripen", "gripen_game.glb"),
    (10, "mirage2000", "Mirage 2000", "mirage2000_game.glb"),
    (11, "f2", "Mitsubishi F-2", "f2_game.glb"),
    (12, "mig29", "MiG-29", "mig29_game.glb"),
    (13, "mig35", "MiG-35", "mig35_game.glb"),
    (14, "su57", "Su-57 Felon", "su57_game.glb"),
    (15, "yf23", "YF-23 Black Widow II", "yf23_game.glb"),
    (16, "f4", "F-4 Phantom II", "f4_game.glb"),
    (17, "su34", "Su-34 Fullback", "su34_game.glb"),
    (18, "a10", "A-10 Thunderbolt II", "a10_game.glb"),
    (19, "b2", "B-2 Spirit", "b2_game.glb"),
    (20, "u2", "U-2 Dragon Lady", "u2_game.glb"),
]
BY_KEY = {a[1]: a for a in AIRCRAFT}

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{3,60}$")
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


class HttpError(Exception):
    def __init__(self, status: int, code: str, detail: str = ""):
        super().__init__(code)
        self.status = status
        self.code = code
        self.detail = detail


def lock_for(key: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(key, threading.Lock())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def glb_path(key: str) -> str:
    a = BY_KEY.get(key)
    if not a:
        raise HttpError(404, "unknown_aircraft")
    p = os.path.join(MODELS, a[3])
    if not os.path.isfile(p):
        raise HttpError(404, "model_missing", a[3])
    return p


def geo_for(key: str) -> cp.Geo:
    return cp.get_geo(glb_path(key), os.path.join(CACHE, key))


def decode_image(data_url: str) -> Image.Image:
    if not isinstance(data_url, str) or "," not in data_url:
        raise HttpError(400, "invalid_image")
    try:
        raw = base64.b64decode(data_url.split(",", 1)[1])
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Exception as e:  # noqa: BLE001
        raise HttpError(400, "invalid_image", str(e)) from e
    if img.width < 16 or img.height < 16:
        raise HttpError(400, "image_too_small")
    if img.width * img.height > 8192 * 8192:
        raise HttpError(400, "image_too_large")
    return img.convert("RGBA")


def has_alpha(img: Image.Image) -> bool:
    a = img.getchannel("A")
    return a.getextrema()[0] < 250


# ---------------------------------------------------------------- projetos


def pdir(pid: str) -> str:
    if not ID_RE.match(pid):
        raise HttpError(400, "invalid_project")
    d = os.path.join(PROJECTS, pid)
    if not os.path.isdir(d):
        raise HttpError(404, "project_not_found")
    return d


def load_project(pid: str) -> dict:
    with open(os.path.join(pdir(pid), "project.json"), encoding="utf8") as f:
        return json.load(f)


def save_project(p: dict) -> None:
    d = os.path.join(PROJECTS, p["id"])
    tmp = os.path.join(d, "project.json.tmp")
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(p, f, ensure_ascii=False, indent=1)
    os.replace(tmp, os.path.join(d, "project.json"))


def is_sheet(img: Image.Image, geo: cp.Geo) -> bool:
    return abs(img.width / img.height - geo.lay.W / geo.lay.H) < 0.01 and img.width >= 1024


def render_version(p: dict, params: dict, origin: str, note: str = "") -> dict:
    """Gera a próxima versão do projeto com `params`."""
    d = os.path.join(PROJECTS, p["id"])
    geo = geo_for(p["aircraft"])
    img = Image.open(os.path.join(d, p["image"])).convert("RGBA")
    params = dict(params)
    params["palette"] = p["palette"]
    if params["template"] == "gabarito" and not is_sheet(img, geo):
        raise HttpError(400, "not_a_sheet", f"a imagem precisa ter a proporção do gabarito ({geo.lay.W}x{geo.lay.H})")
    logo_img = None
    logo_file = (params.get("logo") or {}).get("image")
    if logo_file:
        if logo_file not in [l["file"] for l in p.get("logos", [])]:
            raise HttpError(400, "invalid_logo")
        logo_img = Image.open(os.path.join(d, logo_file)).convert("RGBA")
    t0 = time.time()
    tex = cp.compose(geo, params, img, logo_img)
    n = max([v["n"] for v in p["versions"]], default=0) + 1
    files = cp.save_outputs(geo, tex, os.path.join(d, f"v{n}"))
    v = {
        "n": n,
        "params": params,
        "origin": origin,
        "note": note,
        "status": "pending",
        "created_at": now_iso(),
        "seconds": round(time.time() - t0, 1),
        **files,
    }
    p["versions"].append(v)
    p["updated_at"] = now_iso()
    return v


def new_project(body: dict) -> dict:
    key = str(body.get("aircraft", ""))
    geo = geo_for(key)
    img = decode_image(body.get("image"))
    ref = decode_image(body["reference"]) if body.get("reference") else None
    logo = decode_image(body["logo"]) if body.get("logo") else None
    pid = f"{key}-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(2)}"
    d = os.path.join(PROJECTS, pid)
    os.makedirs(d, exist_ok=True)
    sheet = is_sheet(img, geo)
    if not sheet:
        img.thumbnail((2048, 2048), Image.LANCZOS)
    img.save(os.path.join(d, "imagem.png"))
    if ref is not None:
        ref.thumbnail((2048, 2048), Image.LANCZOS)
        ref.save(os.path.join(d, "referencia.png"))
    logos = []
    if logo is not None:
        logos.append(save_logo(d, logo, 1))
    template = str(body.get("template") or "")
    if template not in cp.TEMPLATES:
        template = "gabarito" if sheet else ("base_logo" if has_alpha(img) else "estampa")
    # Logo: a cor do fundo não entra na paleta.
    source = img if template not in ("base_logo", "faixa") else cp.remove_background(img)
    palette = cp.extract_palette(ref if ref is not None else source)
    p = {
        "id": pid,
        "aircraft": key,
        "aircraft_id": BY_KEY[key][0],
        "aircraft_name": BY_KEY[key][2],
        "name": str(body.get("name") or "").strip()[:40] or "Nova skin",
        "image": "imagem.png",
        "reference": "referencia.png" if ref is not None else None,
        "logos": logos,
        "is_sheet": sheet,
        "palette": palette,
        "status": "draft",
        "confirmed_version": None,
        "published": None,
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "versions": [],
    }
    params = cp.default_params(template, palette, geo, has_alpha(img))
    if logos and template != "gabarito":
        # Logo enviado à parte: já entra ligado, com a imagem dele.
        params["logo"].update({"enabled": True, "image": logos[0]["file"], "remove_bg": not logos[0]["has_alpha"]})
    try:
        render_version(p, params, "auto")
        save_project(p)
    except BaseException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    return p


def save_logo(d: str, img: Image.Image, n: int) -> dict:
    """Grava uma imagem de logo do projeto (logo-N.png)."""
    img.thumbnail((2048, 2048), Image.LANCZOS)
    name = f"logo-{n}.png"
    img.save(os.path.join(d, name))
    return {"file": name, "has_alpha": has_alpha(img), "created_at": now_iso()}


def summary(p: dict) -> dict:
    last = p["versions"][-1] if p["versions"] else None
    conf = next((v for v in p["versions"] if v["n"] == p.get("confirmed_version")), None)
    shown = conf or last
    return {
        "id": p["id"],
        "name": p["name"],
        "aircraft": p["aircraft"],
        "aircraft_id": p["aircraft_id"],
        "aircraft_name": p["aircraft_name"],
        "status": p["status"],
        "versions": len(p["versions"]),
        "thumb": f"/files/{p['id']}/{shown['thumb']}" if shown else None,
        "published": p.get("published"),
        "updated_at": p["updated_at"],
    }


def list_projects() -> list[dict]:
    out = []
    if not os.path.isdir(PROJECTS):
        return out
    for pid in os.listdir(PROJECTS):
        f = os.path.join(PROJECTS, pid, "project.json")
        if os.path.isfile(f):
            try:
                with open(f, encoding="utf8") as fh:
                    out.append(summary(json.load(fh)))
            except (OSError, ValueError, KeyError):
                continue
    return sorted(out, key=lambda s: s["updated_at"], reverse=True)


def version_of(p: dict, n) -> dict:
    v = next((v for v in p["versions"] if v["n"] == int(n)), None)
    if v is None:
        raise HttpError(404, "version_not_found")
    return v


# ---------------------------------------------------------------- HTTP


class Handler(BaseHTTPRequestHandler):
    server_version = "AfdSkins/" + VERSION

    def log_message(self, fmt, *args):  # menos ruído
        sys.stderr.write("[skins] " + (fmt % args) + "\n")

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, status: int, data) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise HttpError(413, "body_too_large")
        try:
            data = json.loads(self.rfile.read(n) or b"{}")
        except ValueError as e:
            raise HttpError(400, "invalid_json") from e
        if not isinstance(data, dict):
            raise HttpError(400, "invalid_json")
        return data

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        self._route("GET")

    def do_POST(self):
        self._route("POST")

    def do_DELETE(self):
        self._route("DELETE")

    def _file(self, path: str) -> None:
        real = os.path.realpath(path)
        if not real.startswith(os.path.realpath(DATA)) or not os.path.isfile(real):
            raise HttpError(404, "file_not_found")
        ctype = mimetypes.guess_type(real)[0] or "application/octet-stream"
        if real.endswith(".webp"):
            ctype = "image/webp"
        with open(real, "rb") as f:
            raw = f.read()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(raw)

    def _route(self, method: str) -> None:
        try:
            path = unquote(urlparse(self.path).path).rstrip("/") or "/"
            parts = [x for x in path.split("/") if x]
            self._dispatch(method, parts)
        except HttpError as e:
            self._json(e.status, {"error": e.code, "detail": e.detail})
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self._json(500, {"error": "internal", "detail": str(e)})

    def _dispatch(self, method: str, parts: list[str]) -> None:
        if method == "GET" and parts == ["health"]:
            return self._json(200, {"ok": True, "service": "afd-skins", "version": VERSION})

        if method == "GET" and parts == ["aircraft"]:
            out = []
            for aid, key, name, f in AIRCRAFT:
                out.append({
                    "id": aid, "key": key, "name": name,
                    "available": os.path.isfile(os.path.join(MODELS, f)),
                    "ready": os.path.isfile(os.path.join(CACHE, key, "geo.npz")),
                })
            return self._json(200, {"aircraft": out, "templates": cp.TEMPLATES, "spots": cp.SPOT_LABELS})

        # Gabarito de vistas (pintura completa feita fora): gera na 1ª vez.
        if method == "GET" and len(parts) == 3 and parts[0] == "aircraft" and parts[2] == "template":
            key = parts[1]
            gp = glb_path(key)
            outdir = os.path.join(TEMPLATES, key)
            with lock_for("tpl-" + key):
                if not os.path.isfile(os.path.join(outdir, f"{key}_gabarito.png")):
                    st.cmd_template(gp, outdir, key)
            lay = json.load(open(os.path.join(outdir, f"{key}_layout.json"), encoding="utf8"))
            base = f"/files/templates/{key}/{key}"
            return self._json(200, {
                "size": lay["size"],
                "px_per_m": lay["px_per_m"],
                "files": {"gabarito": base + "_gabarito.png", "base_fabrica": base + "_base_fabrica.png", "contorno": base + "_contorno.png"},
            })

        if method == "GET" and len(parts) == 3 and parts[0] == "aircraft" and parts[2] == "spots":
            geo = geo_for(parts[1])
            return self._json(200, {"spots": {k: len(v) for k, v in geo.spots.items()}})

        if parts[:1] == ["files"] and method == "GET":
            return self._file(os.path.join(DATA, *parts[1:]) if parts[1:2] == ["templates"] else os.path.join(PROJECTS, *parts[1:]))

        if parts == ["projects"]:
            if method == "GET":
                return self._json(200, {"projects": list_projects()})
            if method == "POST":
                body = self._body()
                with lock_for("new-" + str(body.get("aircraft"))):
                    p = new_project(body)
                return self._json(200, {"project": p})

        if len(parts) >= 2 and parts[0] == "projects":
            pid = parts[1]
            if len(parts) == 2 and method == "GET":
                return self._json(200, {"project": load_project(pid)})
            if len(parts) == 2 and method == "DELETE":
                p = load_project(pid)
                p["status"] = "archived"
                save_project(p)
                return self._json(200, {"ok": True, "project": p})
            with lock_for(pid):
                p = load_project(pid)
                if p["status"] == "archived":
                    raise HttpError(409, "project_archived")
                body = self._body() if method == "POST" else {}

                # Ajuste: nova versão com os parâmetros editados.
                if parts[2:] == ["versions"] and method == "POST":
                    params = body.get("params")
                    if not isinstance(params, dict) or params.get("template") not in cp.TEMPLATES:
                        raise HttpError(400, "invalid_params")
                    base = version_of(p, body["from"]) if body.get("from") else p["versions"][-1]
                    start = base["params"]
                    if params["template"] != start.get("template"):
                        # Outro modelo: parte das camadas padrão dele, mantendo as cores escolhidas.
                        img = Image.open(os.path.join(PROJECTS, pid, p["image"])).convert("RGBA")
                        fresh = cp.default_params(params["template"], p["palette"], geo_for(p["aircraft"]), has_alpha(img))
                        fresh["base"] = start.get("base", fresh["base"])
                        fresh["detail"] = start.get("detail", fresh["detail"])
                        fresh["finish"] = start.get("finish", fresh["finish"])
                        fresh["logo"]["image"] = (start.get("logo") or {}).get("image")
                        start = fresh
                    merged = merge_params(start, params)
                    v = render_version(p, merged, "ajuste", str(body.get("note") or "")[:200])
                    p["status"] = "draft"
                    save_project(p)
                    return self._json(200, {"project": p, "version": v})

                # Outra imagem para o logo (independente da imagem da skin).
                if parts[2:] == ["logos"] and method == "POST":
                    logos = p.setdefault("logos", [])
                    if len(logos) >= 12:
                        raise HttpError(409, "too_many_logos")
                    n = max([int(l["file"][5:-4]) for l in logos], default=0) + 1
                    entry = save_logo(os.path.join(PROJECTS, pid), decode_image(body.get("image")), n)
                    logos.append(entry)
                    p["updated_at"] = now_iso()
                    save_project(p)
                    return self._json(200, {"project": p, "logo": entry})

                # Variação: mesmo modelo, outro sorteio de cores/estampa/escala.
                if parts[2:] == ["variation"] and method == "POST":
                    base = version_of(p, body["from"]) if body.get("from") else p["versions"][-1]
                    seed = secrets.randbelow(10**9)
                    params = cp.variation(base["params"], p["palette"], seed)
                    v = render_version(p, params, "variacao", str(body.get("note") or "")[:200])
                    p["status"] = "draft"
                    save_project(p)
                    return self._json(200, {"project": p, "version": v})

                # Aprovar / reprovar uma versão.
                if len(parts) == 5 and parts[2] == "versions" and parts[4] == "status" and method == "POST":
                    v = version_of(p, parts[3])
                    status = body.get("status")
                    if status not in ("approved", "rejected", "pending"):
                        raise HttpError(400, "invalid_status")
                    v["status"] = status
                    v["note"] = str(body.get("note") or v.get("note") or "")[:200]
                    if p.get("confirmed_version") == v["n"] and status != "approved":
                        p["confirmed_version"] = None
                        p["status"] = "draft"
                    p["updated_at"] = now_iso()
                    save_project(p)
                    return self._json(200, {"project": p})

                # Confirmar: só uma versão aprovada.
                if parts[2:] == ["confirm"] and method == "POST":
                    v = version_of(p, body.get("version"))
                    if v["status"] != "approved":
                        raise HttpError(409, "version_not_approved")
                    p["confirmed_version"] = v["n"]
                    p["status"] = "confirmed"
                    if body.get("name"):
                        p["name"] = str(body["name"]).strip()[:40]
                    p["updated_at"] = now_iso()
                    save_project(p)
                    return self._json(200, {"project": p})

                # O painel avisa que publicou (id da skin na loja).
                if parts[2:] == ["published"] and method == "POST":
                    if p["status"] not in ("confirmed", "published"):
                        raise HttpError(409, "not_confirmed")
                    p["published"] = {"skin_id": str(body.get("skin_id") or ""), "at": now_iso(), "version": p["confirmed_version"]}
                    p["status"] = "published"
                    p["updated_at"] = now_iso()
                    save_project(p)
                    return self._json(200, {"project": p})

                if parts[2:] == ["rename"] and method == "POST":
                    p["name"] = str(body.get("name") or p["name"]).strip()[:40] or p["name"]
                    save_project(p)
                    return self._json(200, {"project": p})

        raise HttpError(404, "not_found")


def merge_params(base: dict, patch: dict) -> dict:
    """Junta os parâmetros recebidos sobre os da versão de origem (1 nível de profundidade)."""
    out = json.loads(json.dumps(base))
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k].update(v)
        else:
            out[k] = v
    return out


def main() -> None:
    os.makedirs(PROJECTS, exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    srv.daemon_threads = True
    print(f"[skins] estúdio de skins em http://127.0.0.1:{PORT}  (dados em {DATA})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
