import { useEffect, useMemo, useRef, useState } from "react";
import { FLEET } from "@afd/game-core";
import {
  Aircraft,
  DECAL_SLOT_IDS,
  aircraftDecalAnchors,
  type DecalAnchor,
  type DecalSlotId,
} from "@afd/shared-types";
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix3,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  JET_DECAL_FLAG,
  anchorQuaternion,
  applyJetDecals,
  attachFlightJet,
} from "@afd/game-render";

const SLOT_META: Record<
  DecalSlotId,
  { label: string; aspect: number; bothSides: boolean }
> = {
  tail: { label: "Cauda (E/D)", aspect: 1, bothSides: true },
  nose: { label: "Nariz", aspect: 1, bothSides: false },
  fuselage: { label: "Fuselagem (E/D)", aspect: 2, bothSides: true },
  wing_wide: { label: "Asa — faixa (2:1)", aspect: 2, bothSides: false },
  wing_square: { label: "Asa — quadrado (1:1)", aspect: 1, bothSides: false },
};

/** Gera um PNG dataURL de calibração: grade xadrez + "↑ FRENTE" + "TEXTO". */
function makeTestDecalDataUrl(aspect: number): string {
  const w = aspect >= 2 ? 1024 : 512;
  const h = 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, w, h);
  const pad = Math.round(Math.min(w, h) * 0.05);
  const iw = w - pad * 2;
  const ih = h - pad * 2;

  const cols = aspect >= 2 ? 8 : 4;
  const rows = 4;
  const cw = iw / cols;
  const ch = ih / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      g.fillStyle = (x + y) % 2 === 0 ? "rgba(255,255,255,0.82)" : "rgba(209,30,36,0.82)";
      g.fillRect(pad + x * cw, pad + y * ch, cw, ch);
    }
  }
  g.strokeStyle = "#00e5ff";
  g.lineWidth = 8;
  g.strokeRect(pad, pad, iw, ih);

  g.fillStyle = "#111";
  g.font = "900 72px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("↑ FRENTE", w / 2, h * 0.34);
  g.fillText("TEXTO 123", w / 2, h * 0.68);
  return c.toDataURL("image/png");
}

function mirrorX(a: DecalAnchor): DecalAnchor {
  return {
    position: [-a.position[0], a.position[1], a.position[2]],
    normal: [-a.normal[0], a.normal[1], a.normal[2]],
    roll: -a.roll,
    size: [a.size[0], a.size[1]],
    depth: a.depth,
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function DecalAnchorsDev() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aircraft, setAircraft] = useState<Aircraft>(Aircraft.F22_RAPTOR);
  const [slot, setSlot] = useState<DecalSlotId>("tail");
  const [anchor, setAnchor] = useState<DecalAnchor>(() => {
    const existing = aircraftDecalAnchors(Aircraft.F22_RAPTOR, "tail")[0];
    return (
      existing ?? {
        position: [-1, 0.6, 3],
        normal: [-1, 0, 0],
        roll: 0,
        size: [0.9, 0.9],
        depth: 0.7,
      }
    );
  });
  const [showBox, setShowBox] = useState(true);
  const [copied, setCopied] = useState(false);

  const testImg = useMemo(
    () => makeTestDecalDataUrl(SLOT_META[slot].aspect),
    [slot],
  );

  // Carrega âncora existente ao trocar aeronave ou ponto.
  useEffect(() => {
    const existing = aircraftDecalAnchors(aircraft, slot)[0];
    if (existing) {
      setAnchor({
        position: [...existing.position],
        normal: [...existing.normal],
        roll: existing.roll,
        size: [...existing.size],
        depth: existing.depth,
      });
    } else {
      const aspect = SLOT_META[slot].aspect;
      setAnchor({
        position: [0, 0.4, 0],
        normal: [0, 1, 0],
        roll: 0,
        size: aspect >= 2 ? [1.8, 0.9] : [0.9, 0.9],
        depth: 0.7,
      });
    }
  }, [aircraft, slot]);

  // Referência para o callback de aplicar decalque ao vivo na cena Three.
  const applyRef = useRef<() => void>(() => {});
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const slotRef = useRef(slot);
  slotRef.current = slot;
  const showBoxRef = useRef(showBox);
  showBoxRef.current = showBox;
  const testImgRef = useRef(testImg);
  testImgRef.current = testImg;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new WebGLRenderer({ canvas, antialias: true });
    renderer.setClearColor(0x0b1119, 1);
    renderer.outputColorSpace = SRGBColorSpace;

    const scene = new Scene();
    scene.add(new AmbientLight(0xc2d0de, 0.9));
    const key = new DirectionalLight(0xfff4e8, 2.4);
    key.position.set(5, 9, 6);
    scene.add(key);
    const rim = new DirectionalLight(0x9eb4c8, 1.4);
    rim.position.set(-7, 3, -5);
    scene.add(rim);

    const camera = new PerspectiveCamera(35, 1, 0.1, 120);
    let yaw = 0.75;
    let pitch = 0.28;
    let dist = 13.5;

    const updateCam = () => {
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * dist,
        Math.sin(pitch) * dist,
        Math.cos(yaw) * Math.cos(pitch) * dist,
      );
      camera.lookAt(0, 0, 0);
    };
    updateCam();

    const jetRoot = new Group();
    scene.add(jetRoot);
    const helperGroup = new Group();
    scene.add(helperGroup);

    let disposeDecals: (() => void) | null = null;
    const clearHelpers = () => {
      while (helperGroup.children.length) {
        const c = helperGroup.children[0]!;
        helperGroup.remove(c);
        if (c instanceof LineSegments) {
          c.geometry.dispose();
          (c.material as LineBasicMaterial).dispose();
        }
      }
    };

    const rebuildDecal = () => {
      disposeDecals?.();
      disposeDecals = null;
      clearHelpers();

      const cur = anchorRef.current;
      const curSlot = slotRef.current;
      const anchors = SLOT_META[curSlot].bothSides ? [cur, mirrorX(cur)] : [cur];
      disposeDecals = applyJetDecals(
        jetRoot,
        aircraft,
        [{ slot: curSlot, image: testImgRef.current }],
        { [curSlot]: anchors },
      );

      if (showBoxRef.current) {
        for (const a of anchors) {
          const box = new BoxGeometry(a.size[0], a.size[1], a.depth);
          const edges = new EdgesGeometry(box);
          box.dispose();
          const line = new LineSegments(
            edges,
            new LineBasicMaterial({ color: 0x00e5ff }),
          );
          line.position.set(a.position[0], a.position[1], a.position[2]);
          line.quaternion.copy(anchorQuaternion(a.normal, a.roll));
          helperGroup.add(line);
        }
      }
    };
    applyRef.current = rebuildDecal;

    const jetHandle = attachFlightJet(jetRoot, aircraft, "factory", () => {
      rebuildDecal();
    });

    const resize = () => {
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(canvas);

    let dragging = false;
    let moved = false;
    let lx = 0;
    let ly = 0;
    const raycaster = new Raycaster();
    const ndc = new Vector2();

    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      lx = e.clientX;
      ly = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      yaw -= dx * 0.008;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + dy * 0.008));
      lx = e.clientX;
      ly = e.clientY;
      updateCam();
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      if (moved) return;
      // Clique limpo: raycast no mesh de pintura para posicionar a âncora.
      const rect = canvas.getBoundingClientRect();
      ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(jetRoot.children, true);
      const hit = hits.find(
        (h) => h.object instanceof Mesh && !h.object.userData[JET_DECAL_FLAG],
      );
      if (!hit || !hit.face) return;
      const normalMat = new Matrix3().getNormalMatrix(hit.object.matrixWorld);
      const n = hit.face.normal.clone().applyMatrix3(normalMat).normalize();
      const p = hit.point.clone();
      // Para slots bothSides, normaliza a âncora base para o lado esquerdo (-X)
      // se o usuário clicou no lado direito (+X).
      if (SLOT_META[slotRef.current].bothSides && p.x > 0) {
        p.x = -p.x;
        n.x = -n.x;
      }
      setAnchor((prev) => ({
        ...prev,
        position: [r3(p.x), r3(p.y), r3(p.z)],
        normal: [r3(n.x), r3(n.y), r3(n.z)],
      }));
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      dist = Math.max(4, Math.min(28, dist + Math.sign(e.deltaY) * 0.8));
      updateCam();
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    let alive = true;
    const loop = () => {
      if (!alive) return;
      renderer.render(scene, camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    return () => {
      alive = false;
      obs.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
      disposeDecals?.();
      clearHelpers();
      jetHandle.dispose();
      renderer.dispose();
    };
  }, [aircraft]);

  useEffect(() => {
    applyRef.current();
  }, [anchor, slot, showBox, testImg]);

  const jsonSnippet = useMemo(() => {
    const anchors = SLOT_META[slot].bothSides ? [anchor, mirrorX(anchor)] : [anchor];
    return JSON.stringify({ [slot]: anchors }, null, 2);
  }, [anchor, slot]);

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* fallback silencioso */
    }
  };

  const aspect = SLOT_META[slot].aspect;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 360px",
        width: "100vw",
        height: "100vh",
        background: "#0b1119",
        color: "#eef2f7",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ position: "relative" }}>
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height: "100%", display: "block", cursor: "crosshair" }}
        />
        <div
          style={{
            position: "absolute",
            left: 16,
            top: 16,
            padding: "8px 12px",
            background: "rgba(10,16,24,0.8)",
            border: "1px solid rgba(255,255,255,0.14)",
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          Arraste para girar · Roda para zoom · <b>Clique no avião</b> para posicionar a âncora
        </div>
      </div>

      <aside
        style={{
          padding: 16,
          overflowY: "auto",
          borderLeft: "1px solid rgba(255,255,255,0.12)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 18 }}>Calibrador de Âncoras (Decalques)</h2>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          Aeronave
          <select
            value={aircraft}
            onChange={(e) => setAircraft(Number(e.target.value) as Aircraft)}
            style={{ padding: 6, background: "#141d29", color: "#fff", border: "1px solid #2b3a4f" }}
          >
            {FLEET.map((a) => (
              <option key={a.aircraft} value={a.aircraft}>
                {a.label}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          Ponto (slot)
          <select
            value={slot}
            onChange={(e) => setSlot(e.target.value as DecalSlotId)}
            style={{ padding: 6, background: "#141d29", color: "#fff", border: "1px solid #2b3a4f" }}
          >
            {DECAL_SLOT_IDS.map((s) => (
              <option key={s} value={s}>
                {SLOT_META[s].label}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={showBox}
            onChange={(e) => setShowBox(e.target.checked)}
          />
          Mostrar caixa projetora (BoxHelper)
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          Roll: {anchor.roll}°
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={anchor.roll}
            onChange={(e) => setAnchor((a) => ({ ...a, roll: Number(e.target.value) }))}
          />
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          Tamanho (altura): {anchor.size[1].toFixed(2)} m (largura {(anchor.size[1] * aspect).toFixed(2)} m)
          <input
            type="range"
            min={0.25}
            max={2.6}
            step={0.05}
            value={anchor.size[1]}
            onChange={(e) => {
              const h = r3(Number(e.target.value));
              setAnchor((a) => ({ ...a, size: [r3(h * aspect), h] }));
            }}
          />
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          Profundidade (depth): {anchor.depth.toFixed(2)} m
          <input
            type="range"
            min={0.1}
            max={2.0}
            step={0.05}
            value={anchor.depth}
            onChange={(e) => setAnchor((a) => ({ ...a, depth: r3(Number(e.target.value)) }))}
          />
        </label>

        <div style={{ fontSize: 12, opacity: 0.85 }}>
          Posição: [{anchor.position.join(", ")}]<br />
          Normal: [{anchor.normal.join(", ")}]
        </div>

        <button
          type="button"
          onClick={copyJson}
          style={{
            padding: "8px 12px",
            background: copied ? "#1e8e3e" : "#d11e24",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {copied ? "JSON copiado!" : "Copiar JSON"}
        </button>

        <pre
          style={{
            margin: 0,
            padding: 10,
            background: "#060a0f",
            borderRadius: 6,
            fontSize: 11,
            overflowX: "auto",
            whiteSpace: "pre-wrap",
          }}
        >
          {jsonSnippet}
        </pre>
      </aside>
    </div>
  );
}
