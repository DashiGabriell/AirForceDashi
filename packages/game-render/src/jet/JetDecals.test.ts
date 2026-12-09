import { describe, expect, it } from "vitest";
import {
  Aircraft,
  DECAL_ANCHORS,
  DECAL_SLOT_IDS,
  aircraftDecalSlots,
  aircraftSupportsDecalSlot,
} from "@afd/shared-types";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { anchorQuaternion, buildDecalGeometry } from "./JetDecals";

describe("JetDecals — âncoras e orientação", () => {
  it("F-22 e F-15 têm âncoras para os 5 pontos, com E/D em tail e fuselage", () => {
    for (const ac of [Aircraft.F22_RAPTOR, Aircraft.F15_EAGLE]) {
      expect(aircraftDecalSlots(ac)).toEqual([...DECAL_SLOT_IDS]);
      expect(DECAL_ANCHORS[ac]?.tail?.length).toBe(2);
      expect(DECAL_ANCHORS[ac]?.fuselage?.length).toBe(2);
    }
  });

  it("B-2 não tem cauda vertical nem fuselagem lateral", () => {
    expect(aircraftSupportsDecalSlot(Aircraft.B2, "tail")).toBe(false);
    expect(aircraftSupportsDecalSlot(Aircraft.B2, "fuselage")).toBe(false);
    expect(aircraftSupportsDecalSlot(Aircraft.B2, "wing_wide")).toBe(true);
  });

  it("orientação lateral E/D mantém texto lendo da esquerda para a direita", () => {
    // Lado esquerdo (-X): quem olha de -X para +X vê nariz (-Z) à esquerda e cauda (+Z) à direita → +X_box = (0,0,+1)
    const qL = anchorQuaternion([-1, 0, 0], 0);
    const xL = new Vector3(1, 0, 0).applyQuaternion(qL);
    const yL = new Vector3(0, 1, 0).applyQuaternion(qL);
    expect(xL.z).toBeCloseTo(1, 5);
    expect(yL.y).toBeCloseTo(1, 5);

    // Lado direito (+X): quem olha de +X para -X vê cauda (+Z) à esquerda e nariz (-Z) à direita → +X_box = (0,0,-1)
    const qR = anchorQuaternion([1, 0, 0], 0);
    const xR = new Vector3(1, 0, 0).applyQuaternion(qR);
    const yR = new Vector3(0, 1, 0).applyQuaternion(qR);
    expect(xR.z).toBeCloseTo(-1, 5);
    expect(yR.y).toBeCloseTo(1, 5);
  });

  it("orientação no topo da asa aponta +Y_box para o nariz (-Z) e +X_box para estibordo (+X)", () => {
    const qTop = anchorQuaternion([0, 1, 0], 0);
    const xTop = new Vector3(1, 0, 0).applyQuaternion(qTop);
    const yTop = new Vector3(0, 1, 0).applyQuaternion(qTop);
    expect(xTop.x).toBeCloseTo(1, 5);
    expect(yTop.z).toBeCloseTo(-1, 5);
  });

  it("buildDecalGeometry devolve vértices no espaço local de paintMesh mesmo com root girado e model escalado", () => {
    const pivot = new Group();
    pivot.rotation.y = 0.8;
    const root = new Group();
    pivot.add(root);

    // Simula um GLB escalado e transladado por alignAirframe
    const model = new Group();
    model.scale.set(2.5, 2.5, 2.5);
    model.position.set(0, -0.5, 0);
    const paintMesh = new Mesh(new BoxGeometry(2, 0.2, 2), new MeshStandardMaterial());
    paintMesh.position.set(0, 0.2, 0);
    model.add(paintMesh);
    root.add(model);
    pivot.updateMatrixWorld(true);

    const geo = buildDecalGeometry(paintMesh, root, {
      position: [0, 0.25, 0],
      normal: [0, 1, 0],
      roll: 0,
      size: [1, 1],
      depth: 0.6,
    });
    const pos = geo.getAttribute("position");
    expect(pos.count).toBeGreaterThan(0);

    // Ao transformar o vértice local de volta para o espaço de root, ele deve estar perto de (0, 0.25, 0)
    const invRoot = root.matrixWorld.clone().invert();
    const v = new Vector3().fromBufferAttribute(pos, 0);
    v.applyMatrix4(paintMesh.matrixWorld).applyMatrix4(invRoot);
    expect(Math.abs(v.x)).toBeLessThanOrEqual(0.6);
    expect(Math.abs(v.y - 0.25)).toBeLessThanOrEqual(0.4);
    expect(Math.abs(v.z)).toBeLessThanOrEqual(0.6);
    geo.dispose();
  });
});
