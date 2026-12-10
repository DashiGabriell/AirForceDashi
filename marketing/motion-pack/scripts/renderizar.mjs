// Renderiza o pack em out/ (empacota o projeto uma vez só).
//   npm run render                 todos os vídeos
//   npm run render -- V03          só os que contêm "V03"
//   npm run render:capas           capas (PNG)
//   npm run render:jatos           public/jets/*.png a partir dos modelos do jogo
//   node scripts/renderizar.mjs --quadros [V03]   um PNG no meio de cada cena, em out/quadros
import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { execFileSync } from "node:child_process";
import { readdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACK = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const filtro = args.find((a) => !a.startsWith("--"));
const chromiumOptions = { gl: "angle" };

/** Deixa o áudio em -14 LUFS com pico -1,5 dB (padrão das redes), sem recodificar o vídeo. */
function nivelar(arquivo) {
  const tmp = arquivo.replace(/\.mp4$/, ".nivel.mp4");
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-i", arquivo, "-c:v", "copy",
    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000",
    "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", tmp,
  ]);
  renameSync(tmp, arquivo);
}

if (args.includes("--nivelar")) {
  for (const f of readdirSync(join(PACK, "out"))) if (f.endsWith(".mp4")) nivelar(join(PACK, "out", f));
  process.exit(0);
}

const serveUrl = await bundle({ entryPoint: join(PACK, "src/index.ts"), publicDir: join(PACK, "public") });
const todas = await getCompositions(serveUrl, { chromiumOptions });
const escolher = (teste) => todas.filter((c) => teste(c.id) && (!filtro || c.id.includes(filtro)));

const still = (composition, output, frame = 0, inputProps = {}) =>
  renderStill({ serveUrl, composition, output, frame, inputProps, chromiumOptions, imageFormat: "png" });

if (args.includes("--jatos")) {
  const jatos = [
    "f22", "f15", "f16", "fa18", "typhoon", "rafale", "su35", "f35", "f14", "gripen", "mirage2000",
    "f2", "mig29", "mig35", "su57", "yf23", "f4", "su34", "a10", "b2", "u2",
  ].filter((j) => !filtro || j === filtro);
  for (const id of jatos) {
    const inputProps = { id };
    const composition = await selectComposition({ serveUrl, id: "RenderJato", inputProps, chromiumOptions });
    await still(composition, join(PACK, `public/jets/${id}.png`), 0, inputProps);
    console.log("jato", id);
  }
} else if (args.includes("--capas")) {
  for (const c of escolher((id) => id.startsWith("Capa-"))) {
    await still(c, join(PACK, `out/capas/${c.id}.png`), 45);
    console.log(c.id);
  }
} else if (args.includes("--quadros")) {
  for (const c of escolher((id) => id.startsWith("V") || id === "FolhaSvg")) {
    const passo = c.id === "FolhaSvg" ? 1 : 60;
    for (let f = Math.min(48, c.durationInFrames - 1); f < c.durationInFrames; f += passo) {
      await still(c, join(PACK, `out/quadros/${c.id}/${String(f).padStart(4, "0")}.png`), f);
    }
    console.log(c.id);
  }
} else {
  for (const c of escolher((id) => id.startsWith("V"))) {
    let ultimo = -1;
    await renderMedia({
      serveUrl,
      composition: c,
      codec: "h264",
      crf: 19,
      outputLocation: join(PACK, `out/${c.id}.mp4`),
      chromiumOptions,
      onProgress: ({ progress }) => {
        const p = Math.floor(progress * 4);
        if (p !== ultimo) console.log(c.id, `${p * 25}%`);
        ultimo = p;
      },
    });
    nivelar(join(PACK, `out/${c.id}.mp4`));
  }
}
