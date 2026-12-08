import { describe, expect, it } from "vitest";
import {
  SP_STREET_MAX_D,
  SP_STREET_PER_M,
  SP_STREET_ZERO,
  buildSpStreetField,
  decodeSpStreetRows,
  encodeSpStreetRows,
  spStreetSdf,
} from "./saoPauloStreets";

const TEX = 64;
const HALF = 320; // 10 m por texel
const CELL = (2 * HALF) / TEX;

function at(field: Uint8Array, x: number, z: number): number {
  const i = Math.floor((x + HALF) / CELL);
  const j = Math.floor((z + HALF) / CELL);
  return spStreetSdf(field[j * TEX + i]!);
}

describe("São Paulo: ruas no chão", () => {
  it("campo de distância com sinal: negativo na rua, cresce com a distância e satura", () => {
    const f = buildSpStreetField([{ pts: [[-300, 5], [300, 5]], hw: 4 }], TEX, HALF);
    // Texel com centro em z = 5: dentro da rua, −4 m.
    expect(at(f, 0, 5)).toBeCloseTo(-4, 1);
    // 20 m ao sul do eixo: 16 m da borda → satura em SP_STREET_MAX_D.
    expect(at(f, 0, 25)).toBe(SP_STREET_MAX_D);
    // Um texel ao lado (10 m do eixo): 6 m da borda.
    expect(at(f, 0, 15)).toBeCloseTo(6, 1);
    // Longe de tudo: saturado.
    expect(f[0]).toBe(SP_STREET_ZERO + SP_STREET_MAX_D * SP_STREET_PER_M);
    expect(spStreetSdf(SP_STREET_ZERO)).toBe(0);
    expect(spStreetSdf(SP_STREET_ZERO + SP_STREET_PER_M)).toBe(1);
  });

  it("vale a rua mais próxima; ponta fora da textura não quebra", () => {
    const f = buildSpStreetField(
      [
        { pts: [[-1000, -1000], [1000, 1000]], hw: 3 },
        { pts: [[-200, 100], [200, 100]], hw: 6 },
      ],
      TEX,
      HALF,
    );
    expect(at(f, 5, 5)).toBeLessThan(0);
    expect(at(f, -105, 105)).toBeLessThan(0);
  });

  it("filtro de linha ida e volta", () => {
    const f = buildSpStreetField([{ pts: [[-250, -250], [250, 200]], hw: 4 }], TEX, HALF);
    const enc = encodeSpStreetRows(f, TEX);
    expect(enc).not.toEqual(f);
    expect(decodeSpStreetRows(enc.slice(), TEX)).toEqual(f);
  });
});
