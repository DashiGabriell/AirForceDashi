import { Composition, Folder, Still } from "remotion";
import { duracao, Reel, temClipe } from "./componentes";
import { Capa, FolhaSvg, RenderJato } from "./extras";
import { Partida, QUADROS_PARTIDA } from "./partida/Partida";
import { PartidaPro, QUADROS_PRO } from "./partida/PartidaPro";
import { FPS } from "./tema";
import { VIDEOS } from "./videos";

const VERTICAL = { width: 1080, height: 1920 };
const FEED = { width: 1080, height: 1350 };
const DEITADO = { width: 1920, height: 1080 };

export const Root = () => (
  <>
    <Folder name="Vertical">
      {VIDEOS.map((v) => (
        <Composition key={v.id} id={v.id} component={() => <Reel {...v.roteiro} />} fps={FPS} durationInFrames={duracao(v.roteiro, FPS)} {...VERTICAL} />
      ))}
    </Folder>
    {temClipe("partida-sp") ? (
      <Folder name="Partida">
        <Composition id="V09-Partida" component={Partida} fps={FPS} durationInFrames={QUADROS_PARTIDA} {...VERTICAL} />
      </Folder>
    ) : null}
    {temClipe("partida-sp-16x9") ? (
      <Folder name="Partida-16x9">
        <Composition id="V09-Partida-16x9" component={() => <Partida largo />} fps={FPS} durationInFrames={QUADROS_PARTIDA} {...DEITADO} />
      </Folder>
    ) : null}
    {temClipe("partida-pro") ? (
      <Folder name="Partida-pro">
        <Composition id="V10-Partida-Pro" component={PartidaPro} fps={FPS} durationInFrames={QUADROS_PRO} {...VERTICAL} />
      </Folder>
    ) : null}
    <Folder name="Outros-formatos">
      <Composition id="V01-Trailer-16x9" component={() => <Reel {...VIDEOS[0]!.roteiro} />} fps={FPS} durationInFrames={duracao(VIDEOS[0]!.roteiro, FPS)} {...DEITADO} />
      <Composition id="V02-Modos-4x5" component={() => <Reel {...VIDEOS[1]!.roteiro} />} fps={FPS} durationInFrames={duracao(VIDEOS[1]!.roteiro, FPS)} {...FEED} />
    </Folder>
    <Folder name="Capas">
      {VIDEOS.map((v) => (
        <Composition key={v.id} id={`Capa-${v.id}`} component={() => <Capa kicker={v.capa[0]} linhas={v.capa[1]} arte={v.capa[2]} />} fps={FPS} durationInFrames={60} {...VERTICAL} />
      ))}
    </Folder>
    <Folder name="Ferramentas">
      <Still id="RenderJato" component={RenderJato} defaultProps={{ id: "f22" }} width={1600} height={1000} />
      <Still id="FolhaSvg" component={FolhaSvg} width={1858} height={2100} />
    </Folder>
  </>
);
