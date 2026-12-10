// Copia a arte do jogo para public/ (rode de novo quando o jogo mudar).
//   node scripts/preparar_assets.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACK = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(PACK, "..", "..");
const WEB = join(REPO, "apps/web/public");
const PUB = join(PACK, "public");

const copy = (from, to) => {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
};
const copyDir = (from, to, ext) => {
  for (const f of readdirSync(from)) if (ext.test(f)) copy(join(from, f), join(to, f));
};

copy(join(WEB, "ui/logo.png"), join(PUB, "brand/logo-fundo-preto.png"));
copy(join(REPO, "docs/images/brand-emblem.png"), join(PUB, "brand/emblema.png"));
copy(join(WEB, "ui/title_bg.jpg"), join(PUB, "art/titulo.jpg"));
copyDir(join(WEB, "ui/brief"), join(PUB, "art"), /\.(png|jpg)$/);
copyDir(join(WEB, "ui/maps"), join(PUB, "maps"), /\.jpg$/);
copyDir(join(WEB, "ui/currency"), join(PUB, "currency"), /\.png$/);
copyDir(join(WEB, "icons/medals"), join(PUB, "medals"), /\.png$/);
copyDir(join(WEB, "icons/ranks"), join(PUB, "ranks"), /\.png$/);
copyDir(join(WEB, "models"), join(PUB, "models"), /_game\.glb$/);

// Telas do README sem a faixa de legenda embaixo (900 px úteis de 1010).
mkdirSync(join(PUB, "shots"), { recursive: true });
const shots = join(REPO, "docs/images/readme");
for (const f of readdirSync(shots).filter((n) => n.startsWith("shot-"))) {
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-i", join(shots, f),
    "-vf", "crop=1600:900:0:0", "-q:v", "2", join(PUB, "shots", f.replace("shot-", "")),
  ]);
}

// Clipe de abate do protótipo tools/video, se já tiver sido gerado.
const abate = join(REPO, "tools/video/out/abate.mp4");
if (existsSync(abate)) copy(abate, join(PUB, "clips/abate.mp4"));
console.log("assets copiados para", PUB);
