import { CHUNK_RES, generateChunkMesh, terrainMapById } from "@afd/game-core";

type Req = { id: number; cx: number; cz: number; res?: number; mapId: string };

const ctx: Worker = self as unknown as Worker;

ctx.onmessage = (ev: MessageEvent<Req>) => {
  const { id, cx, cz, res, mapId } = ev.data;
  const data = generateChunkMesh(cx, cz, res ?? CHUNK_RES, terrainMapById(mapId));
  ctx.postMessage(
    {
      id,
      cx,
      cz,
      vertices: data.vertices,
      indices: data.indices,
      res: data.res,
    },
    [data.vertices.buffer, data.indices.buffer],
  );
};
