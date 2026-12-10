// Capas, render dos caças e folha de conferência dos SVGs.
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import { useEffect, useMemo, useState } from "react";
import { AbsoluteFill, cancelRender, continueRender, delayRender, getStaticFiles, Img, staticFile } from "remotion";
import { Box3, Group, Mesh, MeshStandardMaterial, PMREMGenerator, Vector3 } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Bloco, Cabecalho, Cena, Fundo, Kicker, Titulo } from "./componentes";
import { COR, UI } from "./tema";

/** Miniatura/capa. Os frames 40+ já estão com as animações no fim. */
export const Capa = ({ kicker, linhas, arte }: { kicker: string; linhas: string[]; arte: string }) => (
  <AbsoluteFill>
    {arte.startsWith("jets/") ? (
      <>
        <Fundo />
        <Img src={staticFile(arte)} style={{ position: "absolute", width: "130%", left: "-15%", top: "18%", filter: "drop-shadow(0 40px 50px rgba(0,0,0,0.7))" }} />
      </>
    ) : (
      <Cena src={arte} escuro={0.4} />
    )}
    <Bloco>
      <Kicker>{kicker}</Kicker>
      <Titulo linhas={linhas} tam={170} vermelha={linhas.length - 1} />
    </Bloco>
    <Cabecalho />
  </AbsoluteFill>
);

const Ambiente = () => {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;
  }, [gl, scene]);
  return null;
};

/** Só libera a foto depois de desenhar a cena já com o modelo. */
const Pronto = ({ espera }: { espera: number }) => {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const t = setTimeout(() => {
      gl.render(scene, camera);
      requestAnimationFrame(() => continueRender(espera));
    }, 600);
    return () => clearTimeout(t);
  }, [gl, scene, camera, espera]);
  return null;
};

/** Mesmo alinhamento do jogo (JetModel.alignAirframe): nariz em −Z, centrado. */
function alinhar(model: Group) {
  const box = new Box3().setFromObject(model);
  const size = box.getSize(new Vector3());
  if (size.y >= size.x && size.y >= size.z) model.rotateX(-Math.PI / 2);
  model.updateMatrixWorld(true);
  let z = 0;
  let n = 0;
  const v = new Vector3();
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const pos = o.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i += 12) {
      z += v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).z;
      n += 1;
    }
  });
  if (z / n < 0) model.rotateY(Math.PI);
  model.updateMatrixWorld(true);
  box.setFromObject(model).getSize(size);
  // O maior eixo horizontal cabe no quadro (B-2 e U-2 são muito largos).
  model.scale.multiplyScalar(10 / Math.max(size.x, size.z));
  model.updateMatrixWorld(true);
  model.position.sub(box.setFromObject(model).getCenter(new Vector3()));
}

/** PNG transparente de um caça em três quartos (npm run render:jatos). */
export const RenderJato = ({ id }: { id: string }) => {
  const [model, setModel] = useState<Group | null>(null);
  const [espera] = useState(() => delayRender(`modelo ${id}`));
  useEffect(() => {
    new GLTFLoader().load(
      staticFile(`models/${id}_game.glb`),
      (g) => {
        alinhar(g.scene);
        // O U-2 vem sem textura embutida (preto + emissivo branco): pinta de escuro fosco.
        g.scene.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          const m = o.material as MeshStandardMaterial;
          if (m.map) return;
          m.color.set("#3a3e45");
          m.emissive.set("#000000");
          m.metalness = 0.55;
          m.roughness = 0.45;
        });
        setModel(g.scene);
      },
      undefined,
      (e) => cancelRender(e),
    );
  }, [id]);
  const holder = useMemo(() => {
    if (!model) return null;
    const g = new Group();
    g.add(model);
    return g;
  }, [model]);
  return (
    <AbsoluteFill>
      <ThreeCanvas width={1600} height={1000} camera={{ fov: 28, position: [0, 0, 16.5] }} gl={{ alpha: true, antialias: true }}>
        <Ambiente />
        <ambientLight intensity={0.1} />
        <directionalLight position={[6, 9, 8]} intensity={1.7} />
        <directionalLight position={[-9, 2, -4]} intensity={3} color="#ff3b34" />
        <directionalLight position={[8, -4, -6]} intensity={1.6} color="#7fb4ff" />
        {holder ? <Pronto espera={espera} /> : null}
        {holder ? (
          // Nariz para a direita e para a frente, visto um pouco de cima.
          <group rotation={[0.42, 0, 0]}>
            <group rotation={[0, -Math.PI * 0.68, 0]}>
              <primitive object={holder} />
            </group>
          </group>
        ) : null}
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

export const FolhaSvg = () => {
  const arquivos = getStaticFiles().filter((f) => f.name.startsWith("svg/") && !f.name.includes("guia-"));
  return (
    <AbsoluteFill style={{ background: "#2a2a30", display: "flex", flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", gap: 12, padding: 24 }}>
      {arquivos.map((f) => (
        <div key={f.name} style={{ width: 218, height: 190, background: COR.preto, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Img src={f.src} style={{ width: 200, height: 150, objectFit: "contain" }} />
          <span style={{ fontFamily: UI, fontSize: 13, color: COR.cinza }}>{f.name.slice(4, -4)}</span>
        </div>
      ))}
    </AbsoluteFill>
  );
};
