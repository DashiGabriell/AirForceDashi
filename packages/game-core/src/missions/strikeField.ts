/**
 * Ataque em qualquer mapa: espalha antiaéreas, navios e comboios em volta da
 * partida, lendo o chão do mundo. O Pacific tem alvos desenhados à mão
 * (`strikePlan`); os outros mapas (Arena, Metropolitan, São Paulo) usam este
 * gerador, com a mesma mistura de alvos de cada nível.
 */
import { strikePlan, type StrikeKind, type StrikePoint, type StrikeSpec } from "./strikePlan";

/** O que o gerador precisa saber do mundo. */
export interface StrikeSurface {
  /** Topo sólido em (x, z): chão, telhado da malha de terreno ou superfície da água. */
  floor(x: number, z: number): number;
  /** Água navegável em (x, z). */
  water(x: number, z: number): boolean;
  /** Algum prédio ocupa o círculo de raio `r` em volta de (x, z). */
  blocked(x: number, z: number, r: number): boolean;
  /** Dentro da área jogável do mapa (longe da borda). */
  inBounds(x: number, z: number): boolean;
}

export interface StrikeOrigin {
  x: number;
  z: number;
  /** Rumo da partida (0 = -Z). Os alvos ficam à frente, abrindo com o nível. */
  heading: number;
}

/** Um grupo de alvos que o nível pede (comboio = vários caminhões numa via). */
interface StrikeGroup {
  kind: StrikeKind;
  count: number;
}

/** A mistura de cada nível, igual à do Pacific: comboios juntam os caminhões. */
export function strikeGroups(level: number): StrikeGroup[] {
  const out: StrikeGroup[] = [];
  let trucks = 0;
  for (const s of strikePlan(level)) {
    if (s.kind === "truck") trucks += 1;
    else out.push({ kind: s.kind, count: 1 });
  }
  if (trucks) out.push({ kind: "truck", count: trucks });
  return out;
}

/** Mulberry32: o mesmo nível no mesmo mapa gera sempre o mesmo campo. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distância mínima entre dois grupos de alvos (m). */
const GROUP_SEP = 650;
/** Desnível máximo aceito sob uma antiaérea (m). */
const AA_MAX_SLOPE = 6;
/** Comprimento da via de um comboio (m). */
const CONVOY_LEN = 520;
const CONVOY_SAMPLES = 14;
/** Raios testados para a patrulha circular de um navio (m). */
const SHIP_LOOP_RADII = [320, 180];
const SHIP_LOOP_POINTS = 8;

function landAt(s: StrikeSurface, x: number, z: number, r: number): boolean {
  return s.inBounds(x, z) && !s.water(x, z) && !s.blocked(x, z, r);
}

function aaSite(s: StrikeSurface, x: number, z: number): boolean {
  if (!landAt(s, x, z, 14)) return false;
  const h = [s.floor(x, z), s.floor(x + 12, z), s.floor(x - 12, z), s.floor(x, z + 12), s.floor(x, z - 12)];
  return Math.max(...h) - Math.min(...h) <= AA_MAX_SLOPE;
}

function waterDisk(s: StrikeSurface, x: number, z: number, r: number): boolean {
  if (!s.inBounds(x, z) || !s.water(x, z)) return false;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    if (!s.inBounds(px, pz) || !s.water(px, pz) || s.blocked(px, pz, 6)) return false;
  }
  return true;
}

/** Patrulha circular em água aberta, ou null. */
function shipLoop(s: StrikeSurface, x: number, z: number): StrikePoint[] | null {
  for (const r of SHIP_LOOP_RADII) {
    const pts: StrikePoint[] = [];
    let ok = true;
    for (let i = 0; i < SHIP_LOOP_POINTS * 2 && ok; i++) {
      const a = (i / (SHIP_LOOP_POINTS * 2)) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      // Casco com folga: 30 m de água em volta de cada ponto da volta.
      ok = waterDisk(s, px, pz, 30);
      if (ok && i % 2 === 0) pts.push({ x: px, z: pz });
    }
    if (ok) return pts;
  }
  return null;
}

/** Via reta e plana para um comboio, ou null. */
function convoyRoad(s: StrikeSurface, x: number, z: number, dir: number): StrikePoint[] | null {
  const dx = Math.cos(dir);
  const dz = Math.sin(dir);
  const pts: StrikePoint[] = [];
  let prev = NaN;
  for (let i = 0; i <= CONVOY_SAMPLES; i++) {
    const d = (i / CONVOY_SAMPLES) * CONVOY_LEN;
    const px = x + dx * d;
    const pz = z + dz * d;
    if (!landAt(s, px, pz, 7)) return null;
    const h = s.floor(px, pz);
    // Degrau grande = morro ou telhado no caminho.
    if (Number.isFinite(prev) && Math.abs(h - prev) > 5) return null;
    prev = h;
    if (i % 3 === 0 || i === CONVOY_SAMPLES) pts.push({ x: px, z: pz });
  }
  return pts;
}

/**
 * Gera os alvos do nível em volta da partida. Um tipo que o mapa não comporta
 * (antiaérea na Arena, que é só mar) vira outro que caiba: navio ancorado no
 * lugar da antiaérea, antiaérea no lugar do navio.
 */
export function proceduralStrikePlan(
  level: number,
  origin: StrikeOrigin,
  surface: StrikeSurface,
  seed = 0,
): StrikeSpec[] {
  const lv = Math.max(1, Math.floor(level));
  const rand = rng(0xa77ac + lv * 7919 + seed * 104729);
  const k = Math.min(1, (lv - 1) / 9);
  const near = 2200 + k * 600;
  const far = 4200 + k * 2200;
  const fan = (Math.PI / 180) * (70 + k * 80);
  const out: StrikeSpec[] = [];
  const centers: StrikePoint[] = [];
  let n = 0;

  const free = (x: number, z: number) =>
    centers.every((c) => Math.hypot(c.x - x, c.z - z) >= GROUP_SEP);

  const tryPlace = (kind: StrikeKind, count: number, rings: number): boolean => {
    for (let attempt = 0; attempt < rings; attempt++) {
      // Rumo dentro do leque à frente; o leque cresce se nada couber.
      const widen = attempt > rings * 0.6 ? Math.PI : fan;
      const bearing = origin.heading + (rand() * 2 - 1) * widen;
      const dist = near + rand() * (far - near) * (attempt > rings * 0.8 ? 1.6 : 1);
      const x = origin.x - Math.sin(bearing) * dist;
      const z = origin.z - Math.cos(bearing) * dist;
      if (!free(x, z)) continue;
      const yaw = rand() * Math.PI * 2;
      if (kind === "aa") {
        if (!aaSite(surface, x, z)) continue;
        out.push({ id: `aa-${++n}`, kind, x, z, yaw });
      } else if (kind === "ship") {
        if (!surface.water(x, z) || !surface.inBounds(x, z)) continue;
        const loop = shipLoop(surface, x, z);
        if (loop) {
          out.push({ id: `ship-${++n}`, kind, x: loop[0]!.x, z: loop[0]!.z, yaw: 0, path: loop, speed: 7 + rand() * 3 });
        } else if (waterDisk(surface, x, z, 30)) {
          // Rio ou canal estreito: navio ancorado.
          out.push({ id: `ship-${++n}`, kind, x, z, yaw });
        } else continue;
      } else {
        const road = convoyRoad(surface, x, z, rand() * Math.PI * 2);
        if (!road) continue;
        const id = ++n;
        for (let i = 0; i < count; i++) {
          out.push({
            id: `truck-${id}-${i}`,
            kind,
            x: road[0]!.x,
            z: road[0]!.z,
            yaw: 0,
            path: road,
            speed: 11 + rand() * 3,
            offset: 260 - i * 30,
          });
        }
      }
      centers.push({ x, z });
      return true;
    }
    return false;
  };

  // Ordem de troca quando o mapa não tem lugar para o tipo pedido.
  const fallback: Record<StrikeKind, StrikeKind[]> = {
    aa: ["aa", "ship", "truck"],
    ship: ["ship", "aa", "truck"],
    truck: ["truck", "aa", "ship"],
  };
  for (const g of strikeGroups(lv)) {
    let placed = false;
    for (const kind of fallback[g.kind]) {
      // Comboio vira alvos avulsos quando muda de tipo (mesmo total do nível).
      const reps = kind === "truck" ? 1 : kind === g.kind ? 1 : g.count;
      const per = kind === "truck" ? g.count : 1;
      const keepOut = out.length;
      const keepCenters = centers.length;
      let ok = true;
      for (let r = 0; r < reps && ok; r++) ok = tryPlace(kind, per, 420);
      if (ok) {
        placed = true;
        break;
      }
      // Meio grupo não serve: desfaz e tenta o próximo tipo.
      out.length = keepOut;
      centers.length = keepCenters;
    }
    if (!placed) throw new Error(`Ataque: o mapa não tem onde pôr ${g.kind} (nível ${lv})`);
  }
  return out;
}
