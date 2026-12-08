/**
 * Ruas de São Paulo pintadas no chão. As avenidas (motorway a primary) são
 * malhas; as ruas (secondary para baixo) entram como um campo de distância
 * com sinal numa textura de 4096² (9,77 m por texel) que o material do
 * terreno lê. Custa uma leitura de textura no terreno: nenhuma chamada de
 * desenho nem vértice a mais. Funções puras.
 */
import { SP_HALF } from "./saoPaulo";

/** Lado da textura das ruas (texels). */
export const SP_STREET_TEX = 4096;
/** Meia largura das ruas (m): secundária/terciária e residencial. */
export const SP_STREET_HW = { major: 5.5, minor: 3.8 } as const;
/**
 * Codificação: byte = 128 + distância × 4 (1/4 m). Fora da rua satura em
 * +8 m: o limiar só precisa do campo perto da borda, e o campo saturado
 * comprime bem (4,7 MB com gzip, contra 7,1 MB a 1/8 m até 16 m).
 */
export const SP_STREET_ZERO = 128;
export const SP_STREET_PER_M = 4;
export const SP_STREET_MAX_D = 8;

export interface SpStreetLine {
  pts: ReadonlyArray<readonly [number, number]>;
  /** Meia largura (m). */
  hw: number;
}

/** Distância (m) de um byte do campo: negativa dentro da rua. */
export function spStreetSdf(v: number): number {
  return (v - SP_STREET_ZERO) / SP_STREET_PER_M;
}

/**
 * Campo de distância com sinal à borda da rua mais próxima, um byte por
 * texel (linha 0 = norte, z = −half). O texel (i, j) tem centro em
 * x = −half + (i + 0,5)·cel, z = −half + (j + 0,5)·cel.
 */
export function buildSpStreetField(
  lines: ReadonlyArray<SpStreetLine>,
  tex: number = SP_STREET_TEX,
  half: number = SP_HALF,
): Uint8Array {
  const cell = (2 * half) / tex;
  const range = SP_STREET_MAX_D; // além disso satura
  const field = new Float32Array(tex * tex).fill(range);
  for (const { pts, hw } of lines) {
    const reach = hw + range;
    for (let s = 0; s + 1 < pts.length; s++) {
      const [ax, az] = pts[s]!;
      const [bx, bz] = pts[s + 1]!;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach + half) / cell - 0.5));
      const i1 = Math.min(tex - 1, Math.ceil((Math.max(ax, bx) + reach + half) / cell - 0.5));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach + half) / cell - 0.5));
      const j1 = Math.min(tex - 1, Math.ceil((Math.max(az, bz) + reach + half) / cell - 0.5));
      if (i0 > i1 || j0 > j1) continue;
      const dx = bx - ax;
      const dz = bz - az;
      const L2 = dx * dx + dz * dz;
      for (let j = j0; j <= j1; j++) {
        const z = -half + (j + 0.5) * cell;
        for (let i = i0; i <= i1; i++) {
          const x = -half + (i + 0.5) * cell;
          let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(ax + dx * t - x, az + dz * t - z) - hw;
          const k = j * tex + i;
          if (d < field[k]!) field[k] = d;
        }
      }
    }
  }
  const out = new Uint8Array(tex * tex);
  for (let k = 0; k < out.length; k++) {
    out[k] = Math.max(0, Math.min(255, Math.round(SP_STREET_ZERO + field[k]! * SP_STREET_PER_M)));
  }
  return out;
}

/**
 * Filtro de linha para o gzip (como o "Sub" do PNG): cada byte vira a
 * diferença para o vizinho da esquerda (mod 256). O campo é suave, então as
 * diferenças são pequenas e comprimem bem.
 */
export function encodeSpStreetRows(field: Uint8Array, w: number = SP_STREET_TEX): Uint8Array {
  const out = new Uint8Array(field.length);
  for (let r = 0; r < field.length; r += w) {
    out[r] = field[r]!;
    for (let i = 1; i < w; i++) out[r + i] = (field[r + i]! - field[r + i - 1]! + 256) & 255;
  }
  return out;
}

/** Desfaz `encodeSpStreetRows` (no lugar). */
export function decodeSpStreetRows(bytes: Uint8Array, w: number = SP_STREET_TEX): Uint8Array {
  for (let r = 0; r < bytes.length; r += w) {
    for (let i = 1; i < w; i++) bytes[r + i] = (bytes[r + i]! + bytes[r + i - 1]!) & 255;
  }
  return bytes;
}
