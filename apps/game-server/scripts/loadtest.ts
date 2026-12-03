/**
 * Load test: opens rooms full of bots (dev auth) that fly and shoot, and reports
 * snapshot rate, input lag and bandwidth. Bundled to deploy/loadtest.mjs.
 *
 *   npm run loadtest -w @afd/game-server -- ws://localhost:2567 --rooms 4 --size 4 --seconds 60
 *   node loadtest.mjs ws://afd-game-load:2567 --rooms 8      (on the VPS, see the docs)
 *
 * The target must run AUTH_MODE=dev (bots have no accounts) and a
 * MAX_CONNS_PER_IP above the bot count (all bots share one IP).
 */
import { WebSocket } from "ws";
import { PROTOCOL_VERSION, SIM_HZ } from "@afd/net-protocol";

interface Args {
  url: string;
  rooms: number;
  size: 2 | 4;
  seconds: number;
  origin: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { url: "ws://localhost:2567", rooms: 4, size: 4, seconds: 60, origin: "http://localhost:5173" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (k === "--rooms") a.rooms = Math.max(1, Number(v) || 1), i++;
    else if (k === "--size") a.size = v === "2" ? 2 : 4, i++;
    else if (k === "--seconds") a.seconds = Math.max(5, Number(v) || 60), i++;
    else if (k === "--origin") a.origin = v ?? a.origin, i++;
    else if (!k.startsWith("--")) a.url = k;
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = Math.random().toString(36).slice(2, 7);

interface Bot {
  name: string;
  ws: WebSocket;
  id: string;
  phase: string;
  seq: number;
  ack: number;
  snaps: number;
  bytes: number;
  lagSum: number;
  lagN: number;
  errors: string[];
  closed: number | null;
  inbox: Record<string, unknown>[];
}

function bot(name: string): Promise<Bot> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(args.url, { headers: { origin: args.origin } });
    const b: Bot = {
      name, ws, id: "", phase: "", seq: 0, ack: 0, snaps: 0, bytes: 0, lagSum: 0, lagN: 0,
      errors: [], closed: null, inbox: [],
    };
    ws.on("open", () =>
      ws.send(JSON.stringify({
        t: "hello", v: PROTOCOL_VERSION, token: `load-${run}-${name}`, callsign: name,
        aircraft: 0, skinId: "factory", aaWeaponId: "aim-9-sidewinder", agWeaponId: "jdam",
      })),
    );
    ws.on("unexpected-response", (_req, res) => reject(new Error(`${name}: HTTP ${res.statusCode}`)));
    ws.on("error", (e) => reject(e));
    ws.on("close", (code) => (b.closed = code));
    ws.on("message", (data) => {
      const raw = data.toString();
      b.bytes += raw.length;
      const m = JSON.parse(raw) as { t: string; [k: string]: unknown };
      if (m.t === "snap") {
        b.snaps++;
        b.ack = Number(m.a) || 0;
        if (b.phase === "playing" && b.seq > 0) {
          b.lagSum += b.seq - b.ack;
          b.lagN++;
        }
        return;
      }
      if (m.t === "pong") return;
      if (m.t === "error") b.errors.push(String(m.code));
      if (m.t === "room") {
        const phase = (m.room as { phase: string }).phase;
        // Back in the lobby after a match: ready again.
        if (phase === "lobby" && b.phase && b.phase !== "lobby") send(b, { t: "ready", ready: true });
        b.phase = phase;
      }
      b.inbox.push(m);
      if (m.t === "welcome") {
        b.id = String(m.id);
        resolve(b);
      }
    });
  });
}

function send(b: Bot, m: unknown) {
  if (b.ws.readyState === WebSocket.OPEN) b.ws.send(JSON.stringify(m));
}

async function next(b: Bot, t: string, ms = 15000): Promise<Record<string, unknown>> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const i = b.inbox.findIndex((m) => m.t === t);
    if (i >= 0) return b.inbox.splice(i, 1)[0]!;
    await sleep(20);
  }
  throw new Error(`${b.name}: no "${t}" in ${ms} ms`);
}

async function room(r: number): Promise<Bot[]> {
  const n = args.size * 2;
  const bots: Bot[] = [];
  for (let p = 0; p < n; p++) bots.push(await bot(`B${r}-${p}`));
  const host = bots[0]!;
  send(host, { t: "create", teamSize: args.size });
  const code = ((await next(host, "room")).room as { code: string }).code;
  for (const b of bots.slice(1)) {
    send(b, { t: "join", code });
    await next(b, "room");
  }
  for (const b of bots) send(b, { t: "ready", ready: true });
  return bots;
}

/** One input frame per tick: gentle weaving, trigger pulled now and then. */
function fly(b: Bot, i: number) {
  if (b.phase !== "playing") return;
  b.seq++;
  const t = b.seq / SIM_HZ;
  const bank = Math.round(Math.sin(t * 0.4 + i) * 60);
  const pitch = Math.round(Math.sin(t * 0.25 + i * 2) * 20);
  const fire = b.seq % 45 === i % 45 ? 4 : 0;
  send(b, { t: "input", f: [[b.seq, bank, pitch, fire]] });
}

function healthUrl(ws: string): string {
  const u = new URL(ws.replace(/^ws/, "http"));
  u.pathname = u.pathname.replace(/\/?$/, "/health");
  return u.toString();
}

(async () => {
  console.log(`Teste de carga: ${args.rooms} salas ${args.size}v${args.size} (${args.rooms * args.size * 2} bots), ${args.seconds} s, ${args.url}`);
  const t0 = Date.now();
  const rooms: Bot[][] = [];
  for (let r = 0; r < args.rooms; r++) rooms.push(await room(r));
  const all = rooms.flat();
  console.log(`Salas prontas em ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  const flyTimer = setInterval(() => all.forEach((b, i) => fly(b, i)), 1000 / SIM_HZ);
  const pingTimer = setInterval(() => all.forEach((b) => send(b, { t: "ping", c: Date.now() })), 2000);

  const window = { start: Date.now(), snaps: all.map(() => 0), bytes: 0 };
  const samples: number[] = [];
  const report = () => {
    const secs = (Date.now() - window.start) / 1000;
    const rates = all.map((b, i) => (b.snaps - window.snaps[i]!) / secs);
    const bytes = all.reduce((s, b) => s + b.bytes, 0);
    const lag = all.reduce((s, b) => s + b.lagSum, 0) / Math.max(1, all.reduce((s, b) => s + b.lagN, 0));
    const playing = all.filter((b) => b.phase === "playing").length;
    const avg = rates.reduce((s, x) => s + x, 0) / rates.length;
    samples.push(avg);
    console.log(
      `  snaps/s por bot: média ${avg.toFixed(1)}, mín ${Math.min(...rates).toFixed(1)} · ` +
        `lag de input ${lag.toFixed(1)} quadros · download total ${((bytes - window.bytes) / secs / 1024).toFixed(0)} KB/s · ` +
        `jogando ${playing}/${all.length}`,
    );
    window.start = Date.now();
    window.snaps = all.map((b) => b.snaps);
    window.bytes = bytes;
    for (const b of all) (b.lagSum = 0), (b.lagN = 0);
  };
  const reportTimer = setInterval(report, 10_000);

  await sleep(args.seconds * 1000);
  clearInterval(reportTimer);
  report();
  clearInterval(flyTimer);
  clearInterval(pingTimer);

  const closed = all.filter((b) => b.closed !== null);
  const errors = all.flatMap((b) => b.errors);
  let health: unknown = null;
  try {
    health = await (await fetch(healthUrl(args.url))).json();
  } catch {
    /* behind a proxy without /health */
  }
  const steady = samples.slice(1);
  const avg = steady.length ? steady.reduce((s, x) => s + x, 0) / steady.length : samples[0] ?? 0;
  console.log(`\nResultado: ${avg.toFixed(1)} snapshots/s por bot (alvo ${SIM_HZ})`);
  console.log(`Sockets fechados pelo servidor: ${closed.length}${closed.length ? ` (códigos ${[...new Set(closed.map((b) => b.closed))].join(", ")})` : ""}`);
  console.log(`Erros: ${errors.length ? [...new Set(errors)].join(", ") : "nenhum"}`);
  if (health) console.log(`/health: ${JSON.stringify(health)}`);
  for (const b of all) b.ws.close(1000);
  await sleep(300);
  process.exit(avg >= SIM_HZ * 0.9 && closed.length === 0 ? 0 : 1);
})().catch((e) => {
  console.error("ERRO", e instanceof Error ? e.message : e);
  process.exit(2);
});
