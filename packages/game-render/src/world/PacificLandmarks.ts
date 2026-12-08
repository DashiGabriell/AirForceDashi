import {
  CARRIER,
  LIGHTHOUSE,
  NORTH_RADAR,
  WATER_LEVEL,
  sampleHeight,
  type MapDefinition,
} from "@afd/game-core";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Shape,
  SphereGeometry,
} from "three";

type V2 = readonly [number, number];

/** Lowest and highest ground within `r` of (x, z). */
function groundSpan(x: number, z: number, r: number, map: MapDefinition): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const rr of [0, r * 0.5, r]) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const h = sampleHeight(x + Math.cos(a) * rr, z + Math.sin(a) * rr, map);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { lo, hi };
}

/** Builder that tracks every geometry and material for dispose(). */
class Kit {
  readonly geos: BufferGeometry[] = [];
  readonly mats: Material[] = [];

  mat(color: number, roughness: number, metalness: number): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color, roughness, metalness });
    this.mats.push(m);
    return m;
  }

  add<G extends BufferGeometry>(
    parent: Object3D,
    geo: G,
    mat: Material,
    x: number,
    y: number,
    z: number,
  ): Mesh<G, Material> {
    this.geos.push(geo);
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /** Box by its centre. */
  box(parent: Object3D, mat: Material, w: number, h: number, d: number, x: number, y: number, z: number): Mesh {
    return this.add(parent, new BoxGeometry(w, h, d), mat, x, y, z);
  }

  /** Thin flat strip from (ax, az) to (bx, bz) at height y. */
  strip(parent: Object3D, mat: Material, ax: number, az: number, bx: number, bz: number, width: number, y: number): Mesh {
    const len = Math.hypot(bx - ax, bz - az);
    const m = this.box(parent, mat, width, 0.06, len, (ax + bx) / 2, y, (az + bz) / 2);
    m.rotation.y = Math.atan2(bx - ax, bz - az);
    return m;
  }

  /** Vertical prism of an XZ outline between y0 and y1. */
  prism(parent: Object3D, mat: Material, outline: readonly V2[], y0: number, y1: number): Mesh {
    const shape = new Shape();
    // Extrusion runs along +Z and is turned up: shape y becomes world -z.
    shape.moveTo(outline[0]![0], -outline[0]![1]);
    for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i]![0], -outline[i]![1]);
    shape.closePath();
    const geo = new ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    return this.add(parent, geo, mat, 0, y0, 0);
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}

/**
 * Pacific set pieces: the carrier at anchor (landable deck), the North Radar
 * station on the south island's summit and the lighthouse on the main island's
 * south headland. Local carrier frame: bow toward -Z, starboard +X.
 */
export class PacificLandmarks {
  readonly carrier = new Group();
  readonly radar = new Group();
  readonly lighthouse = new Group();
  private readonly kit = new Kit();
  private readonly spinners: Object3D[] = [];
  private beam: Group | null = null;
  private lantern: MeshStandardMaterial | null = null;
  private beamMat: MeshBasicMaterial | null = null;
  private time = 0;

  constructor(map: MapDefinition) {
    this.carrier.name = "Carrier";
    this.radar.name = "NorthRadar";
    this.lighthouse.name = "Lighthouse";
    this.buildCarrier();
    this.buildRadar(map);
    this.buildLighthouse(map);
  }

  /** Spins the radars and, at night, lights the lighthouse lantern and its beam. */
  update(dt: number, dayFactor: number): void {
    this.time += dt;
    for (const s of this.spinners) s.rotation.y += dt * 1.6;
    const night = Math.min(1, Math.max(0, (0.45 - dayFactor) / 0.3));
    if (this.lantern) this.lantern.emissiveIntensity = 0.25 + night * 2.2;
    if (this.beam && this.beamMat) {
      this.beam.visible = night > 0.02;
      this.beam.rotation.y = this.time * 0.9;
      this.beamMat.opacity = 0.1 * night;
    }
  }

  dispose(): void {
    this.carrier.removeFromParent();
    this.radar.removeFromParent();
    this.lighthouse.removeFromParent();
    this.kit.dispose();
  }

  private buildCarrier(): void {
    const k = this.kit;
    const g = this.carrier;
    const hull = k.mat(0x5d6670, 0.7, 0.35);
    const hullLow = k.mat(0x4a1f1c, 0.8, 0.2);
    const deck = k.mat(0x34373c, 0.92, 0.05);
    const white = k.mat(0xe8e6dc, 0.7, 0.02);
    const yellow = k.mat(0xd9b630, 0.7, 0.02);
    const island = k.mat(0x6c7580, 0.6, 0.4);
    const glass = k.mat(0x1c2a36, 0.2, 0.5);
    const jetMat = k.mat(0x7d8790, 0.5, 0.45);
    const red = k.mat(0xff3020, 0.5, 0);
    red.emissive.setHex(0xff2010);
    red.emissiveIntensity = 1.4;

    const halfL = CARRIER.length / 2;
    const top = CARRIER.deckY;
    const b = CARRIER.beam / 2;
    // Lower hull: narrow and pointed, red below the boot-top.
    const lower: V2[] = [
      [0, -halfL - 4],
      [b * 0.55, -halfL + 40],
      [b, -halfL + 110],
      [b, halfL - 10],
      [b * 0.8, halfL],
      [-b * 0.8, halfL],
      [-b, halfL - 10],
      [-b, -halfL + 110],
      [-b * 0.55, -halfL + 40],
    ];
    k.prism(g, hullLow, lower, WATER_LEVEL - 9, WATER_LEVEL + 0.8);
    k.prism(g, hull, lower, WATER_LEVEL + 0.8, top - 7);
    // Upper hull flares out to the gallery deck.
    const upper: V2[] = [
      [-4, -halfL],
      [4, -halfL],
      [26, -halfL + 70],
      [30, halfL - 4],
      [-30, halfL - 4],
      [-30, -halfL + 70],
    ];
    k.prism(g, hull, upper, top - 7, top - 1.5);
    // Flight deck with the angled-deck sponson to port.
    const flight: V2[] = [
      [-10, -halfL],
      [10, -halfL],
      [32, -halfL + 60],
      [34, halfL],
      [-30, halfL],
      [-32, halfL - 40],
      [-46, 70],
      [-42, -30],
      [-30, -80],
      [-26, -halfL + 50],
    ];
    k.prism(g, deck, flight, top - 1.5, top);

    const y = top + 0.04;
    // Angled landing area: centreline dashes and edge lines (~9° to port).
    const ax = -2;
    const az = halfL - 6;
    const bx = -30;
    const bz = -20;
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const px = -uz;
    const pz = ux;
    for (let t = 6; t < len - 6; t += 14) {
      k.strip(g, white, ax + ux * t, az + uz * t, ax + ux * (t + 7), az + uz * (t + 7), 0.9, y);
    }
    for (const side of [-1, 1]) {
      const ox = px * 11 * side;
      const oz = pz * 11 * side;
      k.strip(g, white, ax + ox, az + oz, bx + ox, bz + oz, 0.6, y);
    }
    // Arresting wires.
    for (let i = 0; i < 4; i++) {
      const t = 40 + i * 12;
      const cx = ax + ux * t;
      const cz = az + uz * t;
      k.strip(g, white, cx - px * 13, cz - pz * 13, cx + px * 13, cz + pz * 13, 0.25, y);
    }
    // Bow catapult tracks and the foul lines in yellow.
    for (const cx of [-7, 9]) k.strip(g, white, cx, -40, cx, -halfL + 6, 0.5, y);
    k.strip(g, yellow, 14, halfL - 2, 14, -halfL + 40, 0.5, y);
    // Hull number at the bow, as two block digits would read from the air.
    k.box(g, white, 6, 0.06, 10, -4, y, -halfL + 30);
    k.box(g, white, 6, 0.06, 10, 4, y, -halfL + 30);

    // Island on the starboard edge.
    const ix = 27;
    const iz = 30;
    k.box(g, island, 9, 12, 30, ix, top + 6, iz);
    k.box(g, island, 8, 5, 18, ix, top + 14.5, iz - 4);
    k.box(g, glass, 8.4, 1.6, 18.4, ix, top + 15.5, iz - 4);
    k.box(g, island, 6, 3, 10, ix, top + 18.5, iz - 2);
    k.add(g, new CylinderGeometry(0.5, 0.7, 14, 8), island, ix, top + 27, iz - 2);
    const spin = new Group();
    spin.position.set(ix, top + 31, iz - 2);
    g.add(spin);
    k.box(spin, island, 7, 1.4, 0.5, 0, 0, 0);
    this.spinners.push(spin);
    k.add(g, new SphereGeometry(0.6, 8, 6), red, ix, top + 34.4, iz - 2);

    // Parked jets along the starboard bow and aft of the island.
    const parked: Array<[number, number, number]> = [
      [20, -130, -2.3],
      [21, -108, -2.3],
      [22, -86, -2.3],
      [22, -64, -2.3],
      [24, 70, -2.5],
      [24, 92, -2.5],
      [24, 114, -2.5],
    ];
    for (const [x, z, yaw] of parked) this.parkedJet(g, jetMat, x, top, z, yaw);

    this.carrier.position.set(CARRIER.x, 0, CARRIER.z);
    this.carrier.rotation.y = CARRIER.yaw;
  }

  /** Low-poly fighter on deck, nose toward local -Z before `yaw`. */
  private parkedJet(parent: Group, mat: Material, x: number, y: number, z: number, yaw: number): void {
    const k = this.kit;
    const jet = new Group();
    jet.position.set(x, y, z);
    jet.rotation.y = yaw;
    parent.add(jet);
    k.box(jet, mat, 1.8, 1.7, 16, 0, 1.9, 0);
    // Wings folded up for parking: two thin plates beside the fuselage.
    const wing: V2[] = [
      [0, -2],
      [4.5, 3],
      [4.5, 5],
      [0, 5],
    ];
    k.prism(jet, mat, wing, 1.6, 1.9);
    k.prism(
      jet,
      mat,
      wing.map(([wx, wz]) => [-wx, wz] as V2),
      1.6,
      1.9,
    );
    k.box(jet, mat, 0.3, 3.2, 3, 0.9, 3.6, 6.2).rotation.z = 0.35;
    k.box(jet, mat, 0.3, 3.2, 3, -0.9, 3.6, 6.2).rotation.z = -0.35;
    k.add(jet, new ConeGeometry(0.9, 3, 8), mat, 0, 1.9, -9.5).rotation.x = -Math.PI / 2;
  }

  private buildRadar(map: MapDefinition): void {
    const k = this.kit;
    const g = this.radar;
    const concrete = k.mat(0x8a877e, 0.9, 0.02);
    const dome = k.mat(0xf2f1ec, 0.45, 0.05);
    const steel = k.mat(0x9aa2aa, 0.5, 0.6);
    const shed = k.mat(0xb8b4a8, 0.8, 0.05);
    const red = k.mat(0xff3020, 0.5, 0);
    red.emissive.setHex(0xff2010);
    red.emissiveIntensity = 1.4;

    const { lo, hi } = groundSpan(NORTH_RADAR.x, NORTH_RADAR.z, 34, map);
    const base = hi + 0.6;
    g.position.set(NORTH_RADAR.x, 0, NORTH_RADAR.z);
    // Level pad down into the slope.
    k.add(g, new CylinderGeometry(34, 36, base - lo + 3, 28), concrete, 0, (base + lo - 3) / 2, 0);
    // Radome on its drum.
    k.add(g, new CylinderGeometry(9, 9.5, 7, 20), concrete, 0, base + 3.5, 0);
    k.add(g, new SphereGeometry(10.5, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), dome, 0, base + 7, 0);
    // Lattice mast with a rotating search antenna.
    const mx = 20;
    const mz = -10;
    const H = 30;
    for (const [dx, dz] of [
      [-2, -2],
      [2, -2],
      [-2, 2],
      [2, 2],
    ] as const) {
      const leg = k.add(g, new CylinderGeometry(0.25, 0.35, H, 6), steel, mx + dx * 0.7, base + H / 2, mz + dz * 0.7);
      leg.rotation.set(-dz * 0.03, 0, dx * 0.03);
    }
    for (let yy = 4; yy < H; yy += 5) {
      const w = 2.8 * (1 - (yy / H) * 0.3);
      k.box(g, steel, w * 2, 0.3, 0.3, mx, base + yy, mz - w);
      k.box(g, steel, w * 2, 0.3, 0.3, mx, base + yy, mz + w);
      k.box(g, steel, 0.3, 0.3, w * 2, mx - w, base + yy, mz);
      k.box(g, steel, 0.3, 0.3, w * 2, mx + w, base + yy, mz);
    }
    const spin = new Group();
    spin.position.set(mx, base + H + 1.2, mz);
    g.add(spin);
    k.box(spin, steel, 12, 2.4, 0.6, 0, 0, 0);
    k.box(spin, steel, 0.8, 1.6, 0.8, 0, -1.2, 0);
    this.spinners.push(spin);
    k.add(g, new SphereGeometry(0.6, 8, 6), red, mx, base + H + 3.2, mz);
    // Operations hut.
    k.box(g, shed, 14, 4.5, 8, -18, base + 2.25, 12);
  }

  private buildLighthouse(map: MapDefinition): void {
    const k = this.kit;
    const g = this.lighthouse;
    const concrete = k.mat(0x9a968c, 0.9, 0.02);
    const white = k.mat(0xf3f1ea, 0.6, 0.02);
    const red = k.mat(0xb02a24, 0.6, 0.02);
    const dark = k.mat(0x2a2e34, 0.5, 0.5);
    const roof = k.mat(0x8a3a28, 0.8, 0.02);
    const lamp = k.mat(0xfff2c0, 0.2, 0);
    lamp.emissive.setHex(0xffd27a);
    lamp.emissiveIntensity = 0.25;
    this.lantern = lamp;

    const { lo, hi } = groundSpan(LIGHTHOUSE.x, LIGHTHOUSE.z, 12, map);
    const base = hi + 0.3;
    g.position.set(LIGHTHOUSE.x, 0, LIGHTHOUSE.z);
    k.add(g, new CylinderGeometry(11, 12, base - lo + 2, 20), concrete, 0, (base + lo - 2) / 2, 0);

    // Tapered tower in four bands, red and white.
    const H = 26;
    const bands = 4;
    const r0 = 3.8;
    const r1 = 2.7;
    for (let i = 0; i < bands; i++) {
      const y0 = (i / bands) * H;
      const y1 = ((i + 1) / bands) * H;
      const rb = r0 + (r1 - r0) * (i / bands);
      const rt = r0 + (r1 - r0) * ((i + 1) / bands);
      k.add(g, new CylinderGeometry(rt, rb, y1 - y0, 20), i % 2 ? red : white, 0, base + (y0 + y1) / 2, 0);
    }
    // Gallery, lantern room and cap.
    k.add(g, new CylinderGeometry(3.7, 3.7, 0.6, 20), dark, 0, base + H + 0.3, 0);
    k.add(g, new CylinderGeometry(2.2, 2.2, 3.2, 16), lamp, 0, base + H + 2.2, 0);
    k.add(g, new ConeGeometry(2.7, 2.2, 16), roof, 0, base + H + 4.9, 0);

    // Rotating beams, drawn only at night.
    const beamMat = new MeshBasicMaterial({
      color: 0xfff0c0,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    this.kit.mats.push(beamMat);
    this.beamMat = beamMat;
    const beam = new Group();
    beam.position.set(0, base + H + 2.2, 0);
    beam.visible = false;
    // Light, not structure: ConstructionHit skips it.
    beam.userData.noCollide = true;
    g.add(beam);
    for (const dir of [1, -1]) {
      const cone = k.add(beam, new ConeGeometry(6, 140, 16, 1, true), beamMat, dir * 70, 0, 0);
      cone.rotation.z = dir * (Math.PI / 2);
    }
    this.beam = beam;

    // Keeper's cottage.
    k.box(g, white, 9, 4, 6, 7, base + 2, 7);
    k.prism(
      g,
      roof,
      [
        [2.2, 3.6],
        [11.8, 3.6],
        [11.8, 10.4],
        [2.2, 10.4],
      ],
      base + 4,
      base + 4.3,
    );
  }
}
