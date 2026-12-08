// Baixa do Overpass as 4 consultas do mapa de São Paulo (§6.1) e guarda a
// resposta crua em assets/maps/sao-paulo/source/osm-<consulta>.json.
// Uso: npx tsx tools/sao-paulo/fetch-osm.mts [--refresh] [--only=roads,water]
//
// Sem --refresh, uma consulta já em cache não toca a rede. Se o servidor
// recusar (timeout, 429, 502/504) o bbox é dividido em 4 e depois em 16, com
// espera de 30 s e até 5 tentativas por pedaço. Pedaços são juntados pelos ids.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spBBox } from "../../packages/game-core/src/world/saoPaulo.ts";
import { SRC, log, type OsmDump, type OsmElement } from "./common.mts";

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

// Prédios: só `height` ≥ 18 m ou `building:levels` ≥ 6 (6 × 3,2 = 19,2 m). SP tem alturas
// importadas em massa (até casas): sem o filtro de altura a área passa de 500 MB.
const QUERIES: Record<string, string> = {
  roads: `(
  way["highway"~"^(motorway|trunk|primary|motorway_link|trunk_link)$"]({{bbox}});
);`,
  water: `(
  way["waterway"~"^(river|canal)$"]({{bbox}});
  way["natural"="water"]({{bbox}});
  relation["natural"="water"]({{bbox}});
);`,
  areas: `(
  way["leisure"="park"]({{bbox}});
  relation["leisure"="park"]({{bbox}});
  way["landuse"="forest"]({{bbox}});
  relation["landuse"="forest"]({{bbox}});
  way["natural"="wood"]({{bbox}});
  relation["natural"="wood"]({{bbox}});
  way["aeroway"="aerodrome"]({{bbox}});
  relation["aeroway"="aerodrome"]({{bbox}});
);`,
  // Pistas de Congonhas e Guarulhos (B4).
  runways: `(
  way["aeroway"="runway"]({{bbox}});
);`,
  buildings: `(
  way["building"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  way["building"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
  relation["building"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  relation["building"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
  way["building:part"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  way["building:part"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
);`,
};

// Ruas no chão: só a geometria, sem tags; a classe vem da consulta.
QUERIES["streets-major"] = `(
  way["highway"~"^(secondary|tertiary|secondary_link|tertiary_link|primary_link)$"]({{bbox}});
);`;
QUERIES["streets-minor"] = `(
  way["highway"~"^(residential|unclassified|living_street)$"]({{bbox}});
);`;
/** Saída por consulta (padrão: tags + nós em separado). */
const OUTS: Record<string, string> = {
  "streets-major": "out skel geom qt;",
  "streets-minor": "out skel geom qt;",
};
const DEFAULT_OUT = "out body;\n>;\nout skel qt;";

type Box = { s: number; w: number; n: number; e: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runQuery(body: string, box: Box, attempts: number, out = DEFAULT_OUT): Promise<OsmDump> {
  const q = `[out:json][timeout:180];\n${body.replaceAll("{{bbox}}", `${box.s},${box.w},${box.n},${box.e}`)}\n${out}`;
  let lastErr = "";
  for (let attempt = 0; attempt < attempts; attempt++) {
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "User-Agent": "afd-map-tools", "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(q),
          signal: AbortSignal.timeout(240_000),
        });
        const text = await res.text();
        if (!res.ok || !text.trimStart().startsWith("{")) {
          lastErr = `${url}: HTTP ${res.status} ${text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(-160)}`;
          log(`  ${lastErr}`);
          continue;
        }
        if (text.length > 200 * 1024 * 1024) throw new Error("resposta > 200 MB");
        const json = JSON.parse(text) as OsmDump & { remark?: string };
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) {
          lastErr = `${url}: ${json.remark}`;
          continue;
        }
        return json;
      } catch (e) {
        lastErr = `${url}: ${(e as Error).message}`;
        log(`  ${lastErr}`);
      }
    }
    if (attempt + 1 < attempts) {
      log(`  tentativa ${attempt + 1} falhou; esperando 30 s`);
      await sleep(30_000);
    }
  }
  throw new Error(lastErr);
}

function split(box: Box): Box[] {
  const mn = (box.s + box.n) / 2;
  const me = (box.w + box.e) / 2;
  return [
    { s: box.s, w: box.w, n: mn, e: me },
    { s: box.s, w: me, n: mn, e: box.e },
    { s: mn, w: box.w, n: box.n, e: me },
    { s: mn, w: me, n: box.n, e: box.e },
  ];
}

async function fetchSplit(body: string, box: Box, depth: number, outMode?: string): Promise<OsmDump[]> {
  try {
    return [await runQuery(body, box, depth >= 2 ? 5 : 2, outMode)];
  } catch (e) {
    if (depth >= 2) throw e;
    log(`  dividindo o bbox em 4 (nível ${depth + 1})`);
    const out: OsmDump[] = [];
    for (const b of split(box)) out.push(...(await fetchSplit(body, b, depth + 1, outMode)));
    return out;
  }
}

function merge(parts: OsmDump[]): OsmDump {
  const seen = new Map<string, OsmElement>();
  let ts = "";
  for (const p of parts) {
    const t = p.osm3s?.timestamp_osm_base ?? "";
    if (t > ts) ts = t;
    for (const el of p.elements) {
      const k = `${el.type}/${el.id}`;
      const prev = seen.get(k);
      // A versão com tags/nodes vence a versão "skel".
      if (!prev || (!("tags" in prev && prev.tags) && "tags" in el && el.tags)) seen.set(k, el);
    }
  }
  return { osm3s: { timestamp_osm_base: ts }, elements: [...seen.values()] };
}

async function main() {
  mkdirSync(SRC, { recursive: true });
  const refresh = process.argv.includes("--refresh");
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg ? onlyArg.slice(7).split(",") : Object.keys(QUERIES);
  const bb = spBBox();
  const box: Box = { s: bb.south, w: bb.west, n: bb.north, e: bb.east };
  log("bbox", box);
  for (const name of only) {
    const body = QUERIES[name];
    if (!body) throw new Error(`consulta desconhecida: ${name}`);
    const file = join(SRC, `osm-${name}.json`);
    if (!refresh && existsSync(file)) {
      log(`${name}: cache (${file})`);
      continue;
    }
    log(`${name}: baixando…`);
    const t0 = performance.now();
    const dump = merge(await fetchSplit(body, box, 0, OUTS[name]));
    writeFileSync(file, JSON.stringify(dump));
    log(`${name}: ${dump.elements.length} elementos em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
  // Confere que todos os caches abrem.
  for (const name of Object.keys(QUERIES)) {
    const file = join(SRC, `osm-${name}.json`);
    if (existsSync(file)) JSON.parse(readFileSync(file, "utf8"));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
