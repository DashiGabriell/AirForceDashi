import {
  METRO_DETAIL_BUDGET,
  METRO_HLOD_BUDGET,
  METRO_TREE_DETAIL_BUDGET,
  buildMetroHlod,
  indexMetroSectors,
  isAlwaysOn,
  metroDetailWindow,
  metroSectorKey,
  metroWindowItems,
  nextMetroSectorCentre,
  thinTrees,
  type MetroBuilding,
  type MetroSectorIndex,
  type MetroTree,
  type SectorCoord,
} from "@afd/game-core";
import type { InstancedMesh, MeshLambertMaterial, Scene } from "three";
import {
  buildStreamedBlockoutMesh,
  buildTreeMesh,
  fillBlockout,
  fillTrees,
} from "./MetropolitanBlockoutMesh";

export interface CityStreamStats {
  detail: number;
  hlod: number;
  trees: number;
  farTrees: number;
  centre: SectorCoord | null;
}

/**
 * Sector streaming of the Metropolitan (B2/B9): the 3 × 3 sectors around the
 * jet show every volume and tree clump; the other sectors show their HLOD
 * (tallest volumes exact, the rest merged by cell) and a thinned forest.
 * Four instanced meshes, refilled only when the centre sector changes.
 */
export class MetropolitanCityStream {
  private readonly scene: Scene;
  private readonly buildings: MetroSectorIndex<MetroBuilding>;
  private readonly hlod: Map<number, MetroBuilding[]>;
  private readonly trees: MetroSectorIndex<MetroTree>;
  private readonly farTrees: Map<number, MetroTree[]>;
  private readonly detailMesh: InstancedMesh;
  private readonly hlodMesh: InstancedMesh;
  private readonly treeMesh: InstancedMesh;
  private readonly farTreeMesh: InstancedMesh;
  private centre: SectorCoord | null = null;
  readonly stats: CityStreamStats = { detail: 0, hlod: 0, trees: 0, farTrees: 0, centre: null };

  constructor(scene: Scene, buildings: readonly MetroBuilding[], trees: readonly MetroTree[]) {
    this.scene = scene;
    this.buildings = indexMetroSectors(buildings, isAlwaysOn);
    this.hlod = buildMetroHlod(this.buildings);
    this.trees = indexMetroSectors(trees);
    this.farTrees = new Map();
    for (const [k, list] of this.trees.bySector) this.farTrees.set(k, thinTrees(list));
    let farTreeCount = 0;
    for (const list of this.farTrees.values()) farTreeCount += list.length;

    this.detailMesh = buildStreamedBlockoutMesh("MetropolitanBlockout", METRO_DETAIL_BUDGET);
    this.hlodMesh = buildStreamedBlockoutMesh("MetropolitanHlod", METRO_HLOD_BUDGET);
    this.treeMesh = buildTreeMesh("MetropolitanTrees", METRO_TREE_DETAIL_BUDGET);
    this.farTreeMesh = buildTreeMesh("MetropolitanFarTrees", farTreeCount);
    for (const m of this.meshes()) scene.add(m);
  }

  private meshes(): InstancedMesh[] {
    return [this.detailMesh, this.hlodMesh, this.treeMesh, this.farTreeMesh];
  }

  /** Call every frame; work happens only when the centre sector moves. */
  update(x: number, z: number): void {
    const next = nextMetroSectorCentre(this.centre, x, z);
    if (this.centre && next.i === this.centre.i && next.j === this.centre.j) return;
    this.centre = next;
    const window = metroDetailWindow(next);

    const detail = [...this.buildings.always, ...metroWindowItems(this.buildings, window)];
    fillBlockout(this.detailMesh, detail);
    const far: MetroBuilding[] = [];
    for (const [k, list] of this.hlod) if (!window.has(k)) far.push(...list);
    fillBlockout(this.hlodMesh, far);

    const near = metroWindowItems(this.trees, window);
    fillTrees(this.treeMesh, near);
    const farT: MetroTree[] = [];
    for (const [k, list] of this.farTrees) if (!window.has(k)) farT.push(...list);
    fillTrees(this.farTreeMesh, farT);

    Object.assign(this.stats, {
      detail: this.detailMesh.count,
      hlod: this.hlodMesh.count,
      trees: this.treeMesh.count,
      farTrees: this.farTreeMesh.count,
      centre: { ...next },
    });
  }

  /** Sector key of the current centre, or -1 before the first update. */
  get centreKey(): number {
    return this.centre ? metroSectorKey(this.centre) : -1;
  }

  dispose(): void {
    for (const m of this.meshes()) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as MeshLambertMaterial).dispose();
      m.dispose();
    }
  }
}
