import { describe, expect, it } from "vitest";
import { Aircraft } from "@afd/shared-types";
import { JetSimulation } from "../jet/JetSimulation";
import { Vec3 } from "../math/vec3";
import { ARENA_HALF, ARENA_MARGIN } from "../world/maps";
import { TargetLockTracker, sensorFor } from "../combat/targetLock";
import {
  BOT_MAX_ALT,
  BOT_MIN_ALT,
  BotBrain,
  angleBetween,
  type BotCommand,
  type BotContact,
  type BotSkill,
  type BotView,
} from "./BotBrain";

const DT = 1 / 30;

function jetAt(x: number, y: number, z: number, heading: number): JetSimulation {
  const j = new JetSimulation();
  j.resetPose(new Vec3(x, y, z), heading, 300);
  return j;
}

function fly(j: JetSimulation, c: BotCommand): void {
  j.updateInput(DT, c.bank, c.pitch, c.afterburner, false);
  j.integrate(DT);
  j.containBox(ARENA_HALF, ARENA_MARGIN, DT);
  j.tickTelemetry(DT);
}

function viewOf(
  j: JetSimulation,
  enemies: BotContact[],
  extra: Partial<BotView> = {},
): BotView {
  const n = j.basis.nose();
  return {
    pos: { x: j.position.x, y: j.position.y, z: j.position.z },
    vel: { x: j.velocity.x, y: j.velocity.y, z: j.velocity.z },
    nose: { x: n.x, y: n.y, z: n.z },
    speed: j.speed,
    baseSpeed: 300,
    enemies,
    lock: { phase: "none", targetId: null },
    lockRange: 1700,
    missilesReady: 4,
    missileReach: 6000,
    flaresReady: 6,
    threats: [],
    hasGun: true,
    gunAmmo: 500,
    gunRange: 1200,
    gunSpeed: 1000,
    ...extra,
  };
}

const contactOf = (id: string, j: JetSimulation): BotContact => ({
  id,
  pos: { x: j.position.x, y: j.position.y, z: j.position.z },
  vel: { x: j.velocity.x, y: j.velocity.y, z: j.velocity.z },
});

describe("BotBrain", () => {
  it.each<BotSkill>(["easy", "normal", "hard"])(
    "%s: 10 minutes alone stays inside the arena and the altitude band",
    (skill) => {
      const bot = new BotBrain(skill, 7);
      const j = jetAt(9000, 2200, -12000, 0.4);
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < 600 * 30; i++) {
        fly(j, bot.think(viewOf(j, []), DT));
        // After the first minute it must be settled inside the band.
        if (i > 60 * 30) {
          minY = Math.min(minY, j.position.y);
          maxY = Math.max(maxY, j.position.y);
        }
      }
      expect(minY).toBeGreaterThan(BOT_MIN_ALT - 250);
      expect(maxY).toBeLessThan(BOT_MAX_ALT + 500);
      expect(Math.abs(j.position.x)).toBeLessThan(ARENA_HALF);
      expect(Math.abs(j.position.z)).toBeLessThan(ARENA_HALF);
    },
  );

  it.each<BotSkill>(["easy", "normal", "hard"])(
    "%s: chases a target that flies away and gets a radar lock",
    (skill) => {
      const bot = new BotBrain(skill, 3);
      const sensor = sensorFor(Aircraft.F22_RAPTOR);
      const lock = new TargetLockTracker();
      lock.setProfile(sensor);
      // Bot heading north (-z); target 2.5 km away to the east, 600 m higher, flying straight.
      const me = jetAt(0, 2000, 0, 0);
      const tgt = jetAt(2500, 2600, -800, -Math.PI / 2);
      let lockedAt = -1;
      let fired = false;
      for (let i = 0; i < 90 * 30; i++) {
        tgt.updateInput(DT, 0, 0, false, false);
        tgt.integrate(DT);
        tgt.containBox(ARENA_HALF, ARENA_MARGIN, DT);
        const st = lock.state;
        const cmd = bot.think(
          viewOf(me, [contactOf("t", tgt)], {
            lock: { phase: st.phase === "none" ? "none" : st.phase, targetId: st.targetId },
            lockRange: sensor.lockRange,
          }),
          DT,
        );
        if (cmd.fire) fired = true;
        fly(me, cmd);
        lock.tick(DT, me.position, me.basis.nose(), [
          { id: "t", kind: "aa", x: tgt.position.x, y: tgt.position.y, z: tgt.position.z },
        ]);
        if (lock.state.phase === "locked" && lockedAt < 0) lockedAt = i;
      }
      expect(bot.target).toBe("t");
      expect(lockedAt).toBeGreaterThan(0);
      expect(fired).toBe(true);
    },
  );

  it("turns toward a target behind it", () => {
    const bot = new BotBrain("normal", 11);
    const me = jetAt(0, 2200, 0, 0);
    const tgt = { id: "t", pos: { x: 0, y: 2200, z: 3000 }, vel: { x: 0, y: 0, z: 0 } };
    // Starts pointing away (180°); within 15 s the nose must come onto it.
    let best = Math.PI;
    for (let i = 0; i < 15 * 30; i++) {
      fly(me, bot.think(viewOf(me, [tgt]), DT));
      const to = { x: -me.position.x, y: 2200 - me.position.y, z: 3000 - me.position.z };
      best = Math.min(best, angleBetween(me.basis.nose(), to));
    }
    expect(best).toBeLessThan(0.2);
  });

  it("defends against a missile: beam turn, afterburner and flares", () => {
    const bot = new BotBrain("hard", 5);
    const me = jetAt(0, 3000, 0, 0);
    const enemy = { id: "e", pos: { x: 0, y: 3000, z: 2500 }, vel: { x: 0, y: 0, z: -300 } };
    let defended = false;
    let flared = false;
    let afterburner = false;
    // Missile closing from behind the jet, 2.5 km → 100 m over two seconds.
    for (let i = 0; i < 60; i++) {
      const d = 2500 - i * 40;
      const p = me.position;
      const cmd = bot.think(viewOf(me, [enemy], { threats: [{ x: p.x, y: p.y, z: p.z + d }] }), DT);
      if (bot.mode === "defend") defended = true;
      if (cmd.flare) flared = true;
      if (bot.mode === "defend" && cmd.afterburner) afterburner = true;
      fly(me, cmd);
    }
    expect(defended).toBe(true);
    expect(afterburner).toBe(true);
    expect(flared).toBe(true);
  });

  it("does not shoot without a lock, and fires the gun only on target", () => {
    const bot = new BotBrain("hard", 9);
    const me = jetAt(0, 2200, 0, 0);
    // Straight ahead, 600 m, same speed and heading.
    const tgt = { id: "t", pos: { x: 0, y: 2200, z: -600 }, vel: { x: 0, y: 0, z: -300 } };
    let gun = 0;
    for (let i = 0; i < 90; i++) {
      const cmd = bot.think(viewOf(me, [tgt]), DT);
      expect(cmd.fire).toBe(false);
      if (cmd.gun) gun++;
      fly(me, cmd);
      tgt.pos.z -= 300 * DT;
    }
    expect(gun).toBeGreaterThan(0);
    // Out of ammo: never pulls the trigger.
    const dry = new BotBrain("hard", 9);
    for (let i = 0; i < 90; i++) {
      expect(dry.think(viewOf(me, [tgt], { gunAmmo: 0 }), DT).gun).toBe(false);
    }
  });

  it("is deterministic for the same seed and views", () => {
    const run = () => {
      const bot = new BotBrain("normal", 42);
      const me = jetAt(0, 2200, 0, 0.3);
      const out: number[] = [];
      const tgt = { id: "t", pos: { x: 1500, y: 2500, z: -2000 }, vel: { x: 50, y: 0, z: -200 } };
      for (let i = 0; i < 300; i++) {
        const c = bot.think(viewOf(me, [tgt]), DT);
        out.push(c.bank, c.pitch, +c.afterburner, +c.gun);
        fly(me, c);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it("skills differ: easy turns softer than hard", () => {
    const peak = (skill: BotSkill) => {
      const bot = new BotBrain(skill, 1);
      const me = jetAt(0, 2200, 0, 0);
      const tgt = { id: "t", pos: { x: 3000, y: 2200, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
      let m = 0;
      for (let i = 0; i < 60; i++) m = Math.max(m, Math.abs(bot.think(viewOf(me, [tgt]), DT).bank));
      return m;
    };
    expect(peak("easy")).toBeLessThan(peak("hard"));
  });
});
