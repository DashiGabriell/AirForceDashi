/**
 * Protótipo de vídeo: roda uma partida só de bots (sem servidor de rede), grava
 * os snapshots e separa o melhor abate de míssil em `out/clip.json`.
 *
 *   npx tsx tools/video/record.ts [semente]   (sem semente: procura em 8 partidas)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BotBrain, defaultLoadoutFor, sensorFor } from "../../packages/game-core/src/index";
import {
  JetFlag,
  SIM_HZ,
  type KillEvent,
  type ServerMessage,
  type Snapshot,
} from "../../packages/net-protocol/src/index";
import { Room, type Peer } from "../../apps/game-server/src/room";

/** Segundos guardados antes do disparo e depois do abate. */
const BEFORE_LAUNCH = 4;
const AFTER_KILL = 4;
const MATCH_SECONDS = 420;

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

interface Candidate {
  kill: KillEvent;
  killTick: number;
  launchTick: number;
  missileId: number;
  flightSec: number;
  launchDist: number;
  flares: boolean;
  score: number;
}

function runMatch(seed: number) {
  const snaps: Snapshot[] = [];
  const kills: KillEvent[] = [];
  const loadout = defaultLoadoutFor(0);
  const host: Peer = {
    id: "bot-host",
    callsign: "BOT-DASHI",
    aircraft: 0,
    skinId: "factory",
    aaWeaponId: loadout.aaWeaponId,
    agWeaponId: loadout.agWeaponId,
    gunAmmoId: loadout.gunAmmoId ?? "",
    avatarId: 0,
    send: (msg: ServerMessage) => {
      if (msg.t === "snap") snaps.push(msg.snap);
      else if (msg.t === "kill") kills.push(msg.kill);
    },
  };
  const room = new Room("FILME", 4, host, {
    minPlayers: 2,
    seed: () => seed,
    killLimit: 100,
    timeLimitSec: MATCH_SECONDS,
  });
  for (const team of [0, 0, 0, 1, 1, 1, 1] as const) room.addBot(host.id, team, "hard");
  room.setReady(host.id, true);
  // A sala exige um humano para começar. Só aqui, na ferramenta, o dono também
  // ganha um cérebro de bot depois da contagem iniciada.
  const slot = (room as unknown as { slots: Map<string, { brain: BotBrain; botLockRange: number }> })
    .slots.get(host.id)!;
  slot.brain = new BotBrain("hard", seed ^ 0x51ed);
  slot.botLockRange = sensorFor(0).lockRange;

  const players = room.state().players.map((p) => ({ ...p, bot: p.bot ?? "hard" }));
  for (let i = 0; i < (MATCH_SECONDS + 10) * SIM_HZ && room.phase !== "ended"; i++) room.step();
  return { snaps, kills, players };
}

function candidates(snaps: Snapshot[], kills: KillEvent[]): Candidate[] {
  const at = new Map(snaps.map((s, i) => [s.tick, i]));
  const out: Candidate[] = [];
  for (const kill of kills) {
    if (!kill.killerId || !kill.tick || kill.weaponId.startsWith("gun:")) continue;
    const end = at.get(kill.tick);
    if (end === undefined || end < 2) continue;
    // O míssil que matou é o que existia no tick anterior e sumiu no do abate.
    const missile = snaps[end - 1]!.missiles.find(
      (m) =>
        m.owner === kill.killerId &&
        m.target === kill.victimId &&
        !snaps[end]!.missiles.some((x) => x.id === m.id),
    );
    if (!missile) continue;
    let first = end - 1;
    while (first > 0 && snaps[first - 1]!.missiles.some((m) => m.id === missile.id)) first--;
    const launch = snaps[first]!;
    const k = launch.jets.find((j) => j.id === kill.killerId);
    const v = launch.jets.find((j) => j.id === kill.victimId);
    if (!k || !v) continue;
    const flightSec = (kill.tick - launch.tick) / SIM_HZ;
    const launchDist = Math.hypot(k.px - v.px, k.py - v.py, k.pz - v.pz);
    const flares = snaps
      .slice(first, end)
      .some((s) => ((s.jets.find((j) => j.id === kill.victimId)?.flags ?? 0) & JetFlag.FLARES) !== 0);
    // O que rende imagem: míssil com tempo de voo visível (mísseis voam a mais de
    // 1 km/s, então ~2 s já é um tiro longo), flares e ninguém recém-nascido.
    const score = 10 - Math.abs(flightSec - 2) * 4 + (flares ? 3 : 0);
    if (flightSec < 0.8 || launch.tick - snaps[0]!.tick < BEFORE_LAUNCH * SIM_HZ) continue;
    out.push({
      kill,
      killTick: kill.tick,
      launchTick: launch.tick,
      missileId: missile.id,
      flightSec,
      launchDist,
      flares,
      score,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// Sem semente no comando: joga várias partidas e fica com o melhor abate de todas.
const seeds = process.argv[2] ? [Number(process.argv[2])] : [7, 21, 99, 123, 2024, 31, 57, 404];
const matches = seeds.map((seed) => {
  const m = runMatch(seed);
  return { seed, ...m, list: candidates(m.snaps, m.kills) };
});
const pick = matches
  .filter((m) => m.list.length)
  .sort((a, b) => b.list[0]!.score - a.list[0]!.score)[0];
if (!pick) throw new Error(`Nenhum abate de míssil aproveitável (sementes ${seeds.join(", ")}).`);
const { seed, snaps, players, kills, list } = pick;
const best = list[0]!;

const from = best.launchTick - BEFORE_LAUNCH * SIM_HZ;
const to = best.killTick + AFTER_KILL * SIM_HZ;
const window = snaps.filter((s) => s.tick >= from && s.tick <= to);
mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, "clip.json"),
  JSON.stringify({
    seed,
    ...best,
    players,
    fromTick: window[0]!.tick,
    toTick: window[window.length - 1]!.tick,
    snaps: window,
  }),
);
const name = (id: string | null) => players.find((p) => p.id === id)?.callsign ?? id;
console.log(
  `Semente ${seed}: ${kills.length} abates, ${list.length} filmáveis. Escolhido: ${name(best.kill.killerId)} → ` +
    `${name(best.kill.victimId)}, voo ${best.flightSec.toFixed(1)} s, ` +
    `${Math.round(best.launchDist)} m, flares: ${best.flares ? "sim" : "não"}.`,
);
