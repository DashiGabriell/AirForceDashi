// Junta os quadros do estúdio com os sons do jogo em out/abate.mp4 (precisa de FFmpeg).
//   node tools/video/encode.mjs [--sem-musica]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "out");
const AUDIO = join(here, "../../apps/web/public/audio");
const { fps, frames, cues } = JSON.parse(readFileSync(join(OUT, "cues.json"), "utf8"));
const seconds = frames / fps;
const music = !process.argv.includes("--sem-musica");

const SFX = {
  missile: { file: "AFD-missile-74.wav", volume: 0.9 },
  flare: { file: "AFD-flare-74.wav", volume: 0.7 },
  boom: { file: "AFD-boom-air-74.wav", volume: 1.4 },
};

const inputs = ["-framerate", String(fps), "-i", join(OUT, "frames", "%05d.jpg")];
const filters = [];
const labels = [];
let index = 1;
const add = (file, chain, loop = false) => {
  if (loop) inputs.push("-stream_loop", "-1");
  inputs.push("-i", join(AUDIO, file));
  filters.push(`[${index}:a]aresample=48000,${chain}[a${index}]`);
  labels.push(`[a${index}]`);
  index++;
};

add("AFD-engine-42.wav", "volume=0.35", true);
if (music) add("AFD-fight-1.wav", "volume=0.55", true);
for (const cue of cues) {
  const s = SFX[cue.sfx];
  const ms = Math.round((cue.frame / fps) * 1000);
  add(s.file, `volume=${s.volume},adelay=${ms}:all=1`);
}
filters.push(
  `${labels.join("")}amix=inputs=${labels.length}:duration=longest:normalize=0,` +
    `atrim=0:${seconds},afade=t=out:st=${seconds - 0.8}:d=0.8,alimiter=limit=0.95,` +
    `loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[mix]`,
);

const target = join(OUT, "abate.mp4");
execFileSync(
  "ffmpeg",
  [
    "-y", "-loglevel", "error",
    ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", "0:v", "-map", "[mix]",
    "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
    "-t", String(seconds), "-movflags", "+faststart",
    target,
  ],
  { stdio: "inherit" },
);
console.log(`${target} · ${seconds.toFixed(1)} s`);
