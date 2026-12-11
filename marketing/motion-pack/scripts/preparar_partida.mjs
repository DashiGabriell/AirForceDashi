// Gera public/clips/partida-sp.mp4 a partir da gravação e de src/partida/edicao.json:
// corta os trechos, acelera os vazios, recorta o centro (vertical) e fixa 30 fps.
//   node scripts/preparar_partida.mjs [caminho-da-gravacao.mp4] [--16x9]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACK = join(dirname(fileURLToPath(import.meta.url)), "..");
const ed = JSON.parse(readFileSync(join(PACK, "src/partida/edicao.json"), "utf8"));
const largo = process.argv.includes("--16x9");
const origem = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? ed.origem;
const { x, largura } = ed.corte;
const larguraSaida = largo ? 1920 : 1080;
const alt = Math.round((larguraSaida * 582) / (largo ? 1366 : largura));

const filtros = ed.segmentos.map(
  (s, i) =>
    `[0:v]trim=start=${s.de}:end=${s.ate},setpts=(PTS-STARTPTS)/${s.vel},fps=30,crop=${largo ? 1366 : largura}:582:${largo ? 0 : x}:0,scale=${larguraSaida}:${alt}:flags=lanczos[v${i}]`,
);
const juntar = `${ed.segmentos.map((_, i) => `[v${i}]`).join("")}concat=n=${ed.segmentos.length}:v=1:a=0[saida]`;
execFileSync(
  "ffmpeg",
  [
    "-y", "-loglevel", "error", "-i", origem,
    "-filter_complex", [...filtros, juntar].join(";"),
    "-map", "[saida]", "-an", "-c:v", "libx264", "-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", join(PACK, largo ? "public/clips/partida-sp-16x9.mp4" : "public/clips/partida-sp.mp4"),
  ],
  { stdio: "inherit" },
);
console.log(`ok: ${larguraSaida}x${alt}`);
