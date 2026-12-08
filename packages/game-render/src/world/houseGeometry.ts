import { BufferGeometry, Float32BufferAttribute } from "three";

/** Wall share of the height; the gabled roof takes the rest. */
const EAVE = 0.66;
/** Roof overhang past the walls, in unit-footprint terms. */
const OVER = 0.06;

const WALL: [number, number, number] = [0.94, 0.92, 0.88];
const ROOF: [number, number, number] = [0.66, 0.3, 0.2];
const DOOR: [number, number, number] = [0.32, 0.22, 0.16];
const GLASS: [number, number, number] = [0.22, 0.28, 0.34];

/**
 * Unit house for instancing: footprint x, z in [-0.5, 0.5], y in [0, 1], ridge
 * along X. Vertex colours carry white walls, a terracotta roof, a door and two
 * windows on the +Z front; the instance colour tints them.
 */
export function createHouseGeometry(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    color: [number, number, number],
  ) => {
    pos.push(...a, ...b, ...c);
    col.push(...color, ...color, ...color);
  };
  const quad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    color: [number, number, number],
  ) => {
    tri(a, b, c, color);
    tri(a, c, d, color);
  };
  const h = 0.5;
  // Walls (counter-clockwise seen from outside).
  quad([-h, 0, h], [h, 0, h], [h, EAVE, h], [-h, EAVE, h], WALL); // front +Z
  quad([h, 0, -h], [-h, 0, -h], [-h, EAVE, -h], [h, EAVE, -h], WALL); // back
  quad([h, 0, h], [h, 0, -h], [h, EAVE, -h], [h, EAVE, h], WALL); // +X
  quad([-h, 0, -h], [-h, 0, h], [-h, EAVE, h], [-h, EAVE, -h], WALL); // -X
  // Gable ends.
  tri([h, EAVE, h], [h, EAVE, -h], [h, 1, 0], WALL);
  tri([-h, EAVE, -h], [-h, EAVE, h], [-h, 1, 0], WALL);
  // Door and windows, a hair proud of the front wall.
  const f = h + 0.004;
  quad([-0.07, 0.04, f], [0.07, 0.04, f], [0.07, 0.4, f], [-0.07, 0.4, f], DOOR);
  quad([-0.38, 0.24, f], [-0.2, 0.24, f], [-0.2, 0.48, f], [-0.38, 0.48, f], GLASS);
  quad([0.2, 0.24, f], [0.38, 0.24, f], [0.38, 0.48, f], [0.2, 0.48, f], GLASS);
  // Roof slopes with overhang, plus their undersides.
  const rx = h + OVER;
  const rz = h + OVER;
  const drop = (EAVE - 1) * (OVER / h); // keep the slope through the overhang
  const ey = EAVE + drop;
  quad([-rx, ey, rz], [rx, ey, rz], [rx, 1, 0], [-rx, 1, 0], ROOF);
  quad([rx, ey, -rz], [-rx, ey, -rz], [-rx, 1, 0], [rx, 1, 0], ROOF);
  quad([rx, ey, rz], [-rx, ey, rz], [-rx, 1, 0], [rx, 1, 0], ROOF);
  quad([-rx, ey, -rz], [rx, ey, -rz], [rx, 1, 0], [-rx, 1, 0], ROOF);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
