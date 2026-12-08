// Fase S (§5): medições sobre os dados crus, sem gravar dados do jogo.
// Uso: npx tsx tools/sao-paulo/probe.mts [--dem] [--osm] [--radius=4]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SP_GRID_N, SP_STEP, SP_HALF, spGeoToWorld } from "../../packages/game-core/src/world/saoPaulo.ts";
import { gaussianBlur, morphOpen, percentile } from "../../packages/game-core/src/world/saoPauloRaster.ts";
import { SRC, log, type OsmDump, type OsmNode, type OsmWay } from "./common.mts";
import { DEM_CLEAN, loadRawGrid } from "./dem.mts";
import { parseHeight } from "./osm-parse.mts";

const n = SP_GRID_N;
const at = (g: Float32Array, x: number, z: number) => {
  const fx = (x + SP_HALF) / SP_STEP;
  const fz = (z + SP_HALF) / SP_STEP;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const v = (a: number, b: number) => g[b * n + a]!;
  return (
    v(i, j) * (1 - tx) * (1 - tz) + v(i + 1, j) * tx * (1 - tz) + v(i, j + 1) * (1 - tx) * tz + v(i + 1, j + 1) * tx * tz
  );
};
const maxIn = (g: Float32Array, x: number, z: number, r: number) => {
  let m = -Infinity;
  for (let dz = -r; dz <= r; dz += SP_STEP) for (let dx = -r; dx <= r; dx += SP_STEP) if (dx * dx + dz * dz <= r * r) m = Math.max(m, at(g, x + dx, z + dz));
  return m;
};
const excess = (g: Float32Array) => {
  const vals: number[] = [];
  for (let dz = -500; dz <= 500; dz += SP_STEP) for (let dx = -500; dx <= 500; dx += SP_STEP) vals.push(at(g, -2305 + dx, 1211 + dz));
  return percentile(vals, 95) - percentile(vals, 10);
};

function report(label: string, g: Float32Array) {
  const se = at(g, 0, 0);
  const masp = at(g, -2305, 1211);
  const jar = maxIn(g, -13551, -10266, 300);
  const tie = at(g, 389, -2897);
  const sp = at(g, 0, -5000);
  log(
    `${label}: Sé ${se.toFixed(1)} · MASP ${masp.toFixed(1)} · Jaraguá ${jar.toFixed(1)} · Tietê ${tie.toFixed(1)} · partida ${sp.toFixed(1)} · excedente centro ${excess(g).toFixed(1)} · Jaraguá−Tietê ${(jar - tie).toFixed(1)}`,
  );
}

async function probeDem() {
  const raw = await loadRawGrid();
  report("DEM cru", raw);
  const radArg = process.argv.find((a) => a.startsWith("--radius="));
  const radii = radArg ? [Number(radArg.slice(9))] : [3, 4, 5];
  for (const r of radii) {
    const clean = gaussianBlur(morphOpen(raw, n, r), n, DEM_CLEAN.blurSigmaNodes);
    report(`limpo r=${r}`, clean);
  }
}

function loadDump(name: string): OsmDump | null {
  const f = join(SRC, `osm-${name}.json`);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as OsmDump) : null;
}

function probeOsm() {
  const b = loadDump("buildings");
  if (b) {
    let ways = 0;
    let rels = 0;
    let parts = 0;
    let ge18 = 0;
    for (const el of b.elements) {
      if (!el.tags) continue;
      if (el.type === "way" && el.tags["building:part"]) parts++;
      else if (el.type === "way" && el.tags.building) ways++;
      else if (el.type === "relation" && el.tags.building) rels++;
      else continue;
      const h = parseHeight(el.tags);
      if (h !== null && h >= 18) ge18++;
    }
    log(`prédios: ways ${ways}, relations ${rels}, partes ${parts}, com h ≥ 18 m (tags) ${ge18}; ts ${b.osm3s?.timestamp_osm_base}`);
  }
  const r = loadDump("roads");
  if (r) {
    const nodes = new Map<number, OsmNode>();
    for (const el of r.elements) if (el.type === "node") nodes.set(el.id, el);
    const byKind = new Map<string, { count: number; km: number; lanes: number; width: number; bridges: number; bridgeLayer: number }>();
    for (const el of r.elements) {
      if (el.type !== "way" || !el.tags?.highway) continue;
      const k = el.tags.highway;
      const s = byKind.get(k) ?? { count: 0, km: 0, lanes: 0, width: 0, bridges: 0, bridgeLayer: 0 };
      s.count++;
      if (el.tags.lanes) s.lanes++;
      if (el.tags.width) s.width++;
      if (el.tags.bridge && el.tags.bridge !== "no") {
        s.bridges++;
        if (el.tags.layer) s.bridgeLayer++;
      }
      s.km += wayLen(el, nodes) / 1000;
      byKind.set(k, s);
    }
    let total = 0;
    for (const [k, s] of byKind) {
      total += s.km;
      log(
        `via ${k}: ${s.count} ways, ${s.km.toFixed(0)} km, lanes ${((100 * s.lanes) / s.count).toFixed(0)} %, width ${((100 * s.width) / s.count).toFixed(0)} %, pontes ${s.bridges} (layer ${s.bridges ? ((100 * s.bridgeLayer) / s.bridges).toFixed(0) : 0} %)`,
      );
    }
    log(`vias: ${total.toFixed(0)} km no total (inclui trechos fora do quadrado)`);
  }
  const w = loadDump("water");
  if (w) {
    const names = ["Tietê", "Pinheiros", "Tamanduateí"];
    for (const nm of names) {
      const poly = w.elements.filter(
        (e) => e.tags?.natural === "water" && /river|canal/.test(e.tags.water ?? "") && (e.tags.name ?? "").includes(nm),
      );
      const line = w.elements.filter((e) => e.type === "way" && e.tags?.waterway && (e.tags.name ?? "").includes(nm));
      log(`rio ${nm}: polígonos ${poly.length} (${poly.map((p) => p.type[0] + p.id).join(" ")}), linhas ${line.length}`);
    }
    const lakes = w.elements.filter(
      (e) => e.tags?.natural === "water" && !/river|canal|stream/.test(e.tags.water ?? ""),
    );
    log(`lagos candidatos (sem filtro de área): ${lakes.length}`);
  }
}

function wayLen(w: OsmWay, nodes: Map<number, OsmNode>): number {
  let L = 0;
  let prev: { x: number; z: number } | null = null;
  for (const id of w.nodes) {
    const nd = nodes.get(id);
    if (!nd) continue;
    const p = spGeoToWorld(nd.lat, nd.lon);
    if (prev) L += Math.hypot(p.x - prev.x, p.z - prev.z);
    prev = p;
  }
  return L;
}

async function main() {
  const all = !process.argv.includes("--dem") && !process.argv.includes("--osm");
  if (all || process.argv.includes("--osm")) probeOsm();
  if (all || process.argv.includes("--dem")) await probeDem();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
