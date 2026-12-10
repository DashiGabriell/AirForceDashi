// Ponte local do estúdio: entrega o clipe e recebe os quadros. Só em 127.0.0.1.
//   node tools/video/server.mjs
import { createReadStream, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");
const FRAMES = join(OUT, "frames");
const ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

createServer((req, res) => {
  const origin = req.headers.origin ?? "";
  if (origin && !ORIGIN.test(origin)) return res.writeHead(403).end();
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  const url = new URL(req.url ?? "/", "http://127.0.0.1");

  // O quadro vai como image/jpeg, o que faz o navegador perguntar antes (preflight).
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.writeHead(204).end();
  }

  if (req.method === "GET" && url.pathname === "/clip.json") {
    res.setHeader("Content-Type", "application/json");
    return createReadStream(join(OUT, "clip.json")).pipe(res);
  }
  if (req.method !== "POST") return res.writeHead(404).end();

  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (url.pathname === "/reset") {
      rmSync(FRAMES, { recursive: true, force: true });
      mkdirSync(FRAMES, { recursive: true });
    } else if (url.pathname === "/frame") {
      const n = Number(url.searchParams.get("n"));
      if (!Number.isInteger(n) || n < 0 || n > 99999) return res.writeHead(400).end();
      writeFileSync(join(FRAMES, `${String(n).padStart(5, "0")}.jpg`), body);
    } else if (url.pathname === "/cues") {
      writeFileSync(join(OUT, "cues.json"), body);
    } else return res.writeHead(404).end();
    res.writeHead(204).end();
  });
}).listen(8795, "127.0.0.1", () => console.log("estúdio: http://127.0.0.1:8795"));
