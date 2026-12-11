// Versão "pro": cortes em múltiplos da batida da trilha, nitidez extra e o áudio real da gravação.
// Gera public/clips/partida-pro.mp4 + partida-pro.wav e src/partida/linha-pro.json.
//   node scripts/preparar_partida_pro.mjs [gravacao.mp4]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACK = join(dirname(fileURLToPath(import.meta.url)), "..");
const ed = JSON.parse(readFileSync(join(PACK, "src/partida/edicao-pro.json"), "utf8"));
const origem = process.argv[2] ?? ed.origem;
const FPS = 30;
const { x, largura } = ed.corte;
const alt = Math.round((1080 * 582) / largura);
const batida = 60 / ed.bpm;

let batidas = 0;
const linha = ed.segmentos.map((s) => {
  const ini = Math.round(batidas * batida * FPS);
  batidas += s.batidas;
  const fim = Math.round(batidas * batida * FPS);
  const dur = (fim - ini) / FPS;
  return { ...s, ini, fim, vel: (s.ate - s.de) / dur };
});
writeFileSync(join(PACK, "src/partida/linha-pro.json"), JSON.stringify({ bpm: ed.bpm, inicioMusica: ed.inicioMusica, segmentos: linha }, null, 1));

const v = linha.map(
  (s, i) =>
    `[0:v]trim=start=${s.de}:end=${s.ate},setpts=(PTS-STARTPTS)/${s.vel},fps=${FPS},tpad=stop_mode=clone:stop=6,trim=end_frame=${s.fim - s.ini},setpts=PTS-STARTPTS,` +
    `crop=${largura}:582:${x}:0,scale=1080:${alt}:flags=lanczos,unsharp=5:5:0.7:5:5:0[v${i}]`,
);
const a = linha.map((s, i) => {
  const dur = (s.fim - s.ini) / FPS;
  return s.vel >= 0.8 && s.vel <= 1.15
    ? `[0:a]atrim=start=${s.de}:end=${s.ate + 0.5},asetpts=PTS-STARTPTS,atempo=${s.vel},aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=end=${dur},afade=t=in:d=0.03,afade=t=out:st=${dur - 0.05}:d=0.05[a${i}]`
    : `anullsrc=r=48000:cl=stereo,atrim=end=${dur}[a${i}]`;
});
const ordem = (p) => linha.map((_, i) => `[${p}${i}]`).join("");
const filtro = [...v, ...a, `${ordem("v")}concat=n=${linha.length}:v=1:a=0[vs]`, `${ordem("a")}concat=n=${linha.length}:v=0:a=1[as]`].join(";");
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-i", origem, "-filter_complex", filtro,
  "-map", "[vs]", "-c:v", "libx264", "-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(PACK, "public/clips/partida-pro.mp4"),
  "-map", "[as]", "-c:a", "pcm_s16le", join(PACK, "public/clips/partida-pro.wav"),
], { stdio: "inherit" });
// quadro para a cartela final (explosão)
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "76.95", "-i", origem, "-frames:v", "1", "-q:v", "2", join(PACK, "public/shots/partida-explosao.jpg")]);
console.log(`ok: ${batidas} batidas, ${(linha.at(-1).fim / FPS).toFixed(2)} s`, linha.map((s) => s.vel.toFixed(2)).join(" "));
