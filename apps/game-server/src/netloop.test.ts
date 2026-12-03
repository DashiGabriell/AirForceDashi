import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  FixedStepper,
  JetPredictor,
  JetSimulation,
  Vec3,
  quatToBasis,
  resolveLoadoutPerformance,
  ARENA_HALF,
  ARENA_MARGIN,
} from "@afd/game-core";
import {
  Btn,
  PROTOCOL_VERSION,
  SIM_DT,
  decodeServer,
  encodeClient,
  quantizeInput,
  type InputFrame,
  type MatchStart,
  type ServerMessage,
} from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { devAuthenticator } from "./auth";
import { startGameServer, type GameServerHandle } from "./server";

/**
 * End-to-end netcode check over a real socket: a headless client predicts its
 * own jet exactly like FlightScene (same step, same predictor) while the real
 * server loop runs. With a steady client, prediction must agree with the
 * server — corrections only at the very start (server ticks before input #1).
 */
let server: GameServerHandle | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

function stepJet(jet: JetSimulation, f: InputFrame) {
  jet.updateInput(
    SIM_DT,
    f.bank,
    f.pitch,
    (f.buttons & Btn.AFTERBURNER) !== 0,
    (f.buttons & Btn.AIRBRAKE) !== 0,
  );
  if (f.buttons & Btn.BARREL_ROLL) jet.triggerBarrelRoll();
  jet.integrate(SIM_DT);
  jet.containBox(ARENA_HALF, ARENA_MARGIN, SIM_DT);
  jet.tickTelemetry(SIM_DT);
}

async function client(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const inbox: ServerMessage[] = [];
  const listeners: ((m: ServerMessage) => void)[] = [];
  ws.on("message", (d) => {
    const m = decodeServer(d.toString());
    if (!m) return;
    inbox.push(m);
    for (const l of listeners) l(m);
  });
  await new Promise((r) => ws.once("open", r));
  const send = (m: Parameters<typeof encodeClient>[0]) => ws.send(encodeClient(m));
  const next = <T extends ServerMessage["t"]>(t: T) =>
    new Promise<Extract<ServerMessage, { t: T }>>((resolve) => {
      const i = inbox.findIndex((m) => m.t === t);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0] as never);
      const l = (m: ServerMessage) => {
        if (m.t !== t) return;
        listeners.splice(listeners.indexOf(l), 1);
        resolve(m as never);
      };
      listeners.push(l);
    });
  send({
    t: "hello",
    v: PROTOCOL_VERSION,
    token: null,
    callsign: "BOT",
    aircraft: Aircraft.F22_RAPTOR,
    skinId: "factory",
    aaWeaponId: "aim-9-sidewinder",
    agWeaponId: "jdam",
    gunAmmoId: "",
  });
  const welcome = await next("welcome");
  return { ws, send, next, listeners, id: welcome.id };
}

describe("netcode loop (real socket)", () => {
  it("a client predicts its jet with no corrections, even across a short hitch", async () => {
    server = await startGameServer({
      port: 0,
      auth: devAuthenticator(),
      minPlayers: 1,
      allowedOrigins: /.*/,
    });
    const c = await client(server.port);
    c.send({ t: "create", teamSize: 2 });
    const room = await c.next("room");
    c.send({ t: "ready", ready: true });
    const start: MatchStart = (await c.next("start")).match;
    const spawn = start.spawns[c.id]!;
    // Skip the 5 s countdown.
    const r = server.lobby.get(room.room.code)!;
    while (r.phase === "countdown") r.step();

    const jet = new JetSimulation();
    const perf = resolveLoadoutPerformance(Aircraft.F22_RAPTOR, {
      aaWeaponId: "aim-9-sidewinder",
      agWeaponId: "jdam",
      gunAmmoId: "",
    });
    jet.setHandling(perf.handling);
    jet.resetPose(new Vec3(spawn.x, spawn.y, spawn.z), spawn.heading, perf.handling.baseSpeed);
    const predictor = new JetPredictor<InputFrame>();
    const stepper = new FixedStepper(SIM_DT, 30); // same catch-up cap as FlightScene online
    const corrections: number[] = [];
    let latest: { ack: number; snap: Extract<ServerMessage, { t: "snap" }>["snap"] } | null = null;
    c.listeners.push((m) => {
      if (m.t === "snap") latest = { ack: m.snap.ack, snap: m.snap };
    });

    let seq = 0;
    let hitched = false;
    let last = performance.now();
    const t0 = last;
    const basis = jet.basis.clone();
    await new Promise<void>((done) => {
      // ~60 fps render loop with real (jittery) timers, like a browser tab.
      const frame = () => {
        const now = performance.now();
        const dt = (now - last) / 1000;
        last = now;
        if (latest) {
          const me = latest.snap.jets.find((j) => j.id === c.id)!;
          quatToBasis({ x: me.qx, y: me.qy, z: me.qz, w: me.qw }, basis);
          const res = predictor.reconcile(
            jet,
            latest.ack,
            {
              position: new Vec3(me.px, me.py, me.pz),
              basis,
              velocity: new Vec3(me.vx, me.vy, me.vz),
              kinematics: { speed: me.speed, steerX: me.sx, steerY: me.sy, rollAnim: me.roll },
            },
            (f) => stepJet(jet, f),
          );
          if (res.corrected) corrections.push(now - t0);
          if (res.corrected && process.env.NETDBG) console.log("corr", Math.round(now - t0), latest.ack, res.error.toFixed(4), res.replayed);
          latest = null;
        }
        const n = stepper.advance(dt);
        const out: InputFrame[] = [];
        for (let i = 0; i < n; i++) {
          seq++;
          const f: InputFrame = quantizeInput({
            seq,
            bank: Math.sin(seq * 0.05),
            pitch: Math.cos(seq * 0.03) * 0.6,
            buttons: (seq % 90 < 40 ? Btn.AFTERBURNER : 0) | (seq === 60 ? Btn.BARREL_ROLL : 0),
          });
          stepJet(jet, f);
          predictor.record(jet, f);
          out.push(f);
        }
        if (out.length) c.send({ t: "input", frames: out });
        if (now - t0 > 4000) done();
        // One 150 ms hitch mid-flight (GC, asset load): must not desync.
        else setTimeout(frame, !hitched && now - t0 > 2000 ? ((hitched = true), 150) : 16);
      };
      frame();
    });
    c.ws.close();
    // Warm-up: the server may tick before input #1 lands → one early snap.
    const late = corrections.filter((t) => t > 1000);
    expect(seq).toBeGreaterThan(100);
    expect(late).toEqual([]);
  }, 20000);
});
