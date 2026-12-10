/**
 * Estúdio de vídeo (protótipo, só no dev server: /studio.html). Reencena o abate
 * gravado por `tools/video/record.ts` quadro a quadro, com câmeras de cinema, e
 * manda cada quadro para `tools/video/server.mjs`.
 */
import { CountermeasureSystem, fleetEntry, weaponById } from "@afd/game-core";
import {
  ExhaustFx,
  FlareField,
  MissileFx,
  NetCombatTracker,
  attachFlightJet,
} from "@afd/game-render";
import {
  JetFlag,
  SIM_HZ,
  sampleClip,
  type JetPose,
  type KillcamClip,
  type PlayerInfo,
  type ReplayFrame,
} from "@afd/net-protocol";
import type { Aircraft } from "@afd/shared-types";
import {
  AdditiveBlending,
  CanvasTexture,
  Group,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { setJetAfterburner } from "../../../../packages/game-render/src/jet/JetMesh";
import { ArenaWorld } from "../../../../packages/game-render/src/world/ArenaWorld";

const SERVER = "http://127.0.0.1:8795";
const W = 1080;
const H = 1920;
const FPS = 30;
/** Segundos finais com a assinatura do jogo sobre a última tomada. */
const END_CARD_SEC = 1.7;

interface Clip extends KillcamClip {
  launchTick: number;
  missileId: number;
  launchDist: number;
  flares: boolean;
  players: PlayerInfo[];
}

type CamKind = "chase" | "missile" | "target" | "flyby";

interface Shot {
  cam: CamKind;
  /** Trecho em segundos relativos ao disparo ("launch") ou ao abate ("kill"). */
  from: number;
  to: number;
  /** Velocidade de reprodução; muda para `lateSpeed` depois de `lateAt` (tick). */
  speed: number;
  lateSpeed?: number;
  lateAt?: number;
}

const status = document.getElementById("status")!;
const view = document.getElementById("view") as HTMLCanvasElement;
const out = view.getContext("2d")!;

const UP = new Vector3(0, 1, 0);
const q = new Quaternion();

const posOf = (p: { px: number; py: number; pz: number }) => new Vector3(p.px, p.py, p.pz);
function axes(p: JetPose) {
  q.set(p.qx, p.qy, p.qz, p.qw);
  return {
    fwd: new Vector3(0, 0, -1).applyQuaternion(q),
    up: new Vector3(0, 1, 0).applyQuaternion(q),
    right: new Vector3(1, 0, 0).applyQuaternion(q),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Clarão do motor do míssil (o jogo só desenha a fumaça). */
function motorGlow(): SpriteMaterial {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,235,1)");
  r.addColorStop(0.25, "rgba(255,180,70,0.9)");
  r.addColorStop(1, "rgba(255,90,20,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new SpriteMaterial({ map: new CanvasTexture(c), blending: AdditiveBlending, depthWrite: false });
}

async function main() {
  const clip = (await (await fetch(`${SERVER}/clip.json`)).json()) as Clip;
  const killerId = clip.kill.killerId!;
  const victimId = clip.kill.victimId;
  const player = (id: string) => clip.players.find((p) => p.id === id)!;
  const weapon = weaponById(clip.kill.weaponId);

  const gl = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const scene = new Scene();
  const world = new ArenaWorld(scene);
  const camera = new PerspectiveCamera(55, W / H, 0.5, 36000);

  // ── Jatos (carregados uma vez; o mesmo elenco em todas as tomadas) ────────
  const loading: Promise<void>[] = [];
  const jets = new Map(
    clip.players.map((p) => {
      const aircraft = p.aircraft as Aircraft;
      const root = new Group();
      const airframe = new Group();
      const exhaust = new ExhaustFx(aircraft);
      root.add(airframe, exhaust.group);
      scene.add(root);
      loading.push(
        new Promise<void>((resolve) => {
          attachFlightJet(airframe, aircraft, p.skinId, resolve);
          setTimeout(resolve, 20000);
        }),
      );
      return [p.id, { root, airframe, exhaust }];
    }),
  );
  await Promise.all(loading);
  await sleep(2500); // céu HDR e texturas dos jatos
  const glowMat = motorGlow();
  await document.fonts.load('120px "Bebas Neue"');
  await document.fonts.load("600 40px Barlow");

  // ── Roteiro de cortes ─────────────────────────────────────────────────────
  const at = (rel: "launch" | "kill", sec: number) =>
    (rel === "launch" ? clip.launchTick : clip.killTick) + sec * SIM_HZ;
  const flight = (clip.killTick - clip.launchTick) / SIM_HZ;
  const shots: Shot[] = [
    { cam: "chase", from: at("launch", -2.2), to: at("launch", 0.12), speed: 0.9 },
    { cam: "missile", from: at("launch", 0.05), to: at("kill", -0.12), speed: Math.min(0.5, flight / 3) },
    { cam: "target", from: at("kill", -0.75), to: at("kill", -0.06), speed: 0.3 },
    {
      cam: "flyby",
      from: at("kill", -0.7),
      to: at("kill", 1.9),
      speed: 0.35,
      lateAt: at("kill", 0.55),
      lateSpeed: 0.75,
    },
  ];

  const stats = { frames: 0, cues: [] as { sfx: string; frame: number }[], shots: [] as number[] };

  async function runShot(shot: Shot, index: number, capture: (c: HTMLCanvasElement) => Promise<void>) {
    // Efeitos novos por tomada: o tempo volta, fumaça e explosão não podem sobrar.
    const missileFx = new MissileFx(12, "high");
    missileFx.setModelUrl(weapon?.modelUrl ?? null);
    const flareFx = new FlareField();
    const glows = Array.from({ length: 12 }, () => new Sprite(glowMat));
    scene.add(missileFx.group, flareFx.group, ...glows);
    await sleep(700); // modelo do míssil e texturas
    const tracker = new NetCombatTracker(12, "", (id) => ({ callsign: id, team: null }));
    const magazines = new Map<string, CountermeasureSystem>();
    const dead = new Set<string>();

    // Pré-rolagem sem gravar: monta o rastro e os flares que já estavam no ar.
    let tick = Math.max(clip.fromTick, Math.min(shot.from - SIM_HZ, clip.launchTick - 3));
    let nowMs = 0;
    let shake = -1;
    let anchor: Vector3 | null = null;
    let holdPoint: Vector3 | null = null;

    const victimAtKill = sampleClip(clip, clip.killTick - 1).jets.find((j) => j.id === victimId)!;
    const killAxes = axes(victimAtKill);
    const impact = posOf(victimAtKill);

    const step = (frame: ReplayFrame, dt: number) => {
      for (const p of frame.jets) {
        const j = jets.get(p.id);
        if (!j) continue;
        j.root.position.copy(posOf(p));
        j.root.quaternion.set(p.qx, p.qy, p.qz, p.qw);
        j.exhaust.setDrive(
          (p.flags & JetFlag.AFTERBURNER) !== 0,
          Math.min(1, Math.hypot(p.vx, p.vy, p.vz) / 420),
        );
        j.exhaust.update(dt);
        setJetAfterburner(j.airframe, j.exhaust.intensity);
        const isDead = (p.flags & JetFlag.DEAD) !== 0;
        if (isDead && !dead.has(p.id)) {
          const where = p.id === victimId ? impact : posOf(p);
          missileFx.boom(where.x, where.y, where.z, "air");
          if (p.id === victimId) shake = 0;
        }
        if (isDead) dead.add(p.id);
        else dead.delete(p.id);
        j.root.visible = !isDead;
      }
      const picture = {
        self: null,
        jets: clip.snaps.find((s) => s.tick >= frame.tick)?.jets ?? [],
        missiles: frame.missiles,
        atMs: nowMs,
        score: [0, 0] as [number, number],
        timeLeft: 0,
      };
      tracker.syncMissiles(picture, nowMs, () => {}, () => {});
      missileFx.sync(tracker.slots);
      tracker.slots.forEach((slot, i) => {
        const g = glows[i]!;
        g.visible = slot.active;
        if (!slot.active) return;
        const back = new Vector3(slot.vx, slot.vy, slot.vz).normalize().multiplyScalar(-1.35);
        g.position.set(slot.x, slot.y, slot.z).add(back);
        g.scale.setScalar(1.1 + Math.random() * 0.35);
      });
      for (const j of tracker.flareDumps(picture)) {
        const cm = magazines.get(j.id) ?? new CountermeasureSystem(j.id.length * 7919);
        magazines.set(j.id, cm);
        cm.ready = Math.max(cm.ready, 1);
        cm.tryDeploy({ x: j.px, y: j.py, z: j.pz, vx: j.vx, vy: j.vy, vz: j.vz });
      }
      const pellets = [];
      for (const cm of magazines.values()) {
        cm.tick(dt);
        pellets.push(...cm.pellets);
      }
      flareFx.sync(pellets);
      flareFx.tick(dt);
      missileFx.tick(dt);
    };

    const speedAt = (t: number) => (shot.lateAt && t >= shot.lateAt ? shot.lateSpeed! : shot.speed);

    const aim = (frame: ReplayFrame, outSec: number) => {
      const k = frame.jets.find((j) => j.id === killerId)!;
      const v = frame.jets.find((j) => j.id === victimId)!;
      const m = frame.missiles.find((x) => x.id === clip.missileId);
      const length = (shot.to - shot.from) / SIM_HZ;
      const u = Math.min(1, Math.max(0, (frame.tick - shot.from) / SIM_HZ / length));
      let fov = 55;
      if (shot.cam === "chase") {
        const a = axes(k);
        camera.position
          .copy(posOf(k))
          .addScaledVector(a.fwd, -24 + u * 4)
          .addScaledVector(a.up, 5.5 - u * 1.2)
          .addScaledVector(a.right, 5 - u * 4.5);
        camera.up.copy(a.up).lerp(UP, 0.5).normalize();
        camera.lookAt(posOf(k).addScaledVector(a.fwd, 40).addScaledVector(a.up, -6));
        fov = 50;
      } else if (shot.cam === "missile") {
        const pos = m ? posOf(m) : (holdPoint ?? posOf(v));
        holdPoint = pos.clone();
        const dir = m ? new Vector3(m.vx, m.vy, m.vz).normalize() : posOf(v).sub(pos).normalize();
        const side = new Vector3().crossVectors(dir, UP).normalize();
        camera.position
          .copy(pos)
          .addScaledVector(dir, -6.5 + u * 1.5)
          .addScaledVector(UP, 0.45)
          .addScaledVector(side, 0.35 - u * 0.2);
        camera.up.copy(UP);
        camera.lookAt(pos.clone().addScaledVector(dir, 40).lerp(posOf(v), 0.75));
        fov = 46 - u * 8;
      } else if (shot.cam === "target") {
        // À frente do alvo, olhando para trás: o míssil sempre entra no fundo.
        if (!anchor) {
          const first = sampleClip(clip, shot.from);
          const v0 = first.jets.find((j) => j.id === victimId)!;
          const m0 = first.missiles.find((x) => x.id === clip.missileId);
          const away = m0 ? posOf(v0).sub(posOf(m0)).normalize() : axes(v0).fwd;
          const side = new Vector3().crossVectors(away, UP).normalize();
          anchor = away.multiplyScalar(33).addScaledVector(side, 13).addScaledVector(UP, 6);
        }
        camera.position.copy(posOf(v)).add(anchor);
        camera.up.copy(UP);
        const lean = m ? posOf(m).sub(posOf(v)).normalize().multiplyScalar(3) : new Vector3();
        camera.lookAt(posOf(v).add(lean));
        fov = 54 - u * 8;
      } else {
        // Câmera parada no céu: o alvo passa e explode.
        anchor ??= impact
          .clone()
          .addScaledVector(killAxes.right, 62)
          .addScaledVector(killAxes.fwd, 34)
          .addScaledVector(UP, -12);
        camera.position.copy(anchor);
        camera.up.copy(UP);
        const down = (v.flags & JetFlag.DEAD) !== 0;
        camera.lookAt(down ? impact : posOf(v));
        // Teleobjetiva que abre conforme o alvo chega: ele nunca vira um ponto.
        const dist = camera.position.distanceTo(down ? impact : posOf(v));
        const lens = Math.min(48, Math.max(9, (Math.atan(24 / dist) * 360) / Math.PI));
        fov = down ? lens + Math.min(1, outSec / 4) * 14 : lens;
        if (shake >= 0) {
          const amp = 2.4 * Math.exp(-shake / 0.4);
          camera.position.x += Math.sin(shake * 49) * amp;
          camera.position.y += Math.sin(shake * 63 + 1) * amp * 0.8;
        }
      }
      camera.fov = fov;
      camera.updateProjectionMatrix();
    };

    const draw = (dt: number) => {
      const c = camera.position;
      world.update(dt, c.x, c.z, c.y);
      missileFx.setViewOrigin(c.x, c.y, c.z);
      flareFx.setViewOrigin(c.x, c.y, c.z);
      renderer.render(scene, camera);
    };

    await world.warm(impact.x, impact.z);

    while (tick < shot.from) {
      const dt = 1 / FPS;
      nowMs += dt * 1000;
      const frame = sampleClip(clip, tick);
      step(frame, dt);
      aim(frame, 0);
      draw(dt);
      tick += (dt * SIM_HZ) / 2;
      if (tick > shot.from) break;
    }
    tick = shot.from;

    let outSec = 0;
    let n = 0;
    let launched = false;
    while (tick <= shot.to) {
      const speed = speedAt(tick);
      const dt = speed / FPS;
      nowMs += 1000 / FPS;
      if (shake >= 0) shake += 1 / FPS;
      const frame = sampleClip(clip, tick);
      step(frame, dt);
      aim(frame, outSec);
      draw(dt);

      // Marcas de som, em quadros do vídeo final.
      if (shot.cam === "chase" && !launched && tick >= clip.launchTick) {
        launched = true;
        stats.cues.push({ sfx: "missile", frame: stats.frames });
        if (clip.flares) stats.cues.push({ sfx: "flare", frame: stats.frames + 4 });
      }
      if (shot.cam === "target" && n === 0) stats.cues.push({ sfx: "flare", frame: stats.frames });
      if (shot.cam === "flyby" && shake === 0) {
        stats.cues.push({ sfx: "boom", frame: stats.frames });
      }

      overlay(shot, tick, outSec);
      await capture(view);
      stats.frames++;
      n++;
      outSec += 1 / FPS;
      tick += speed * (SIM_HZ / FPS);
    }
    stats.shots[index] = n;

    scene.remove(missileFx.group, flareFx.group, ...glows);
    missileFx.dispose();
    flareFx.dispose();
  }

  // ── Texto por cima da imagem ──────────────────────────────────────────────
  const text = (
    s: string,
    y: number,
    size: number,
    font: "display" | "ui",
    color = "#f5f5f7",
    spacing = 2,
  ) => {
    out.font = font === "display" ? `${size}px "Bebas Neue"` : `600 ${size}px Barlow`;
    out.letterSpacing = `${spacing}px`;
    out.textAlign = "center";
    out.fillStyle = color;
    out.shadowColor = "rgba(0,0,0,0.65)";
    out.shadowBlur = 18;
    out.fillText(s, W / 2, y);
    out.shadowBlur = 0;
  };

  function overlay(shot: Shot, tick: number, outSec: number) {
    out.drawImage(gl, 0, 0);
    // Entrada curta do texto em cada corte.
    const ease = 1 - Math.pow(1 - Math.min(1, outSec / 0.22), 3);
    const left = (shot.to - tick) / SIM_HZ / (shot.lateSpeed ?? shot.speed);
    const endCard = shot.cam === "flyby" && left < END_CARD_SEC;
    out.save();
    out.globalAlpha = ease;
    out.translate(0, (1 - ease) * 30);
    const killer = player(killerId);
    const victim = player(victimId);
    const jetName = (p: PlayerInfo) => fleetEntry(p.aircraft as Aircraft)?.label ?? "";
    const bar = () => {
      out.fillStyle = "#d11e24";
      out.fillRect(W / 2 - 70, 1372, 140, 8);
    };
    const dist = `${(clip.launchDist / 1000).toFixed(1).replace(".", ",")} KM`;
    if (shot.cam === "chase") {
      bar();
      if (tick < clip.launchTick) {
        text(killer.callsign, 1490, 110, "display");
        text(`${jetName(killer)} · ALVO TRAVADO`, 1550, 40, "ui");
      } else {
        text(weapon?.category === "wvr" ? "FOX 2" : "FOX 3", 1500, 140, "display");
        text(`${weapon?.label ?? "MÍSSIL"} · ${dist}`, 1560, 40, "ui");
      }
    } else if (shot.cam === "missile") {
      bar();
      text("NA CAUDA DO MÍSSIL", 1490, 100, "display");
      text(`ALVO: ${victim.callsign} · ${jetName(victim)}`, 1550, 40, "ui");
    } else if (shot.cam === "target") {
      bar();
      text(clip.flares ? "FLARES!" : "SEM SAÍDA", 1500, 140, "display", "#ff8c1e");
    } else if (tick >= clip.killTick && !endCard) {
      bar();
      text("ABATIDO", 1530, 190, "display", "#f22e29", 6);
      text(`${killer.callsign}  ›  ${victim.callsign}`, 1590, 40, "ui");
    }
    out.restore();

    if (endCard) {
      const a = Math.min(1, (END_CARD_SEC - left) / 0.4);
      out.globalAlpha = a;
      out.fillStyle = "rgba(14,14,16,0.72)";
      out.fillRect(0, 0, W, H);
      out.fillStyle = "#d11e24";
      out.fillRect(W / 2 - 90, 790, 180, 10);
      text("AIR FORCE", 960, 190, "display", "#f5f5f7", 8);
      text("DASHI", 1160, 250, "display", "#f22e29", 14);
      text("COMBATE AÉREO NO NAVEGADOR", 1260, 42, "ui", "#f5f5f7", 4);
      out.globalAlpha = 1;
    } else {
      text("AIR FORCE DASHI", 190, 62, "display", "#f5f5f7", 10);
    }
  }

  async function send(path: string, body: BodyInit) {
    const r = await fetch(`${SERVER}${path}`, { method: "POST", body });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
  }

  /** Grava todas as tomadas e manda os quadros para o servidor local. */
  async function render() {
    stats.frames = 0;
    stats.cues = [];
    stats.shots = [];
    await send("/reset", "");
    for (const [i, shot] of shots.entries()) {
      await runShot(shot, i, async (c) => {
        const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.92));
        await send(`/frame?n=${stats.frames}`, blob);
        if (stats.frames % 15 === 0) status.textContent = `tomada ${i + 1}/${shots.length} · quadro ${stats.frames}`;
      });
    }
    await send("/cues", JSON.stringify({ fps: FPS, ...stats }));
    status.textContent = `pronto · ${stats.frames} quadros`;
    return stats;
  }

  Object.assign(window, { studio: { render } });
  status.textContent = "pronto para gravar";
  if (new URLSearchParams(location.search).has("render")) await render();
}

main().catch((e: unknown) => {
  status.textContent = `erro: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
});
