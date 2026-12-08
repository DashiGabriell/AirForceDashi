import { describe, expect, it } from "vitest";
import { TargetPracticeCourse } from "./TargetPracticeCourse";
import {
  TP_AUTHORED_COUNT,
  TP_LEVEL_COUNT,
  targetFieldSpacing,
  targetPracticeDef,
} from "./targetPracticeLevels";

function minGap(lv: number): number {
  const ts = targetPracticeDef(lv).targets;
  let m = Infinity;
  for (let i = 0; i < ts.length; i++) {
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i]!;
      const b = ts[j]!;
      m = Math.min(m, Math.hypot(a.forward - b.forward, a.right - b.right, a.up - b.up));
    }
  }
  return m;
}

describe("targetPracticeLevels", () => {
  it("authors the first five levels with lock policies", () => {
    expect(TP_AUTHORED_COUNT).toBe(5);
    expect(TP_LEVEL_COUNT).toBe(30);
    expect(targetPracticeDef(1).lockPolicy).toBe("free");
    expect(targetPracticeDef(2).lockPolicy).toBe("lock_required");
    expect(targetPracticeDef(3).lockPolicy).toBe("lock_forbidden");
    expect(targetPracticeDef(4).lockPolicy).toBe("free");
    expect(targetPracticeDef(4).timeLimit).toBeGreaterThan(0);
    expect(targetPracticeDef(5).lockPolicy).toBe("lock_required");
    expect(targetPracticeDef(1).targets.length).toBe(3);
    expect(targetPracticeDef(5).targets.length).toBe(5);
  });
});

describe("target field spacing", () => {
  it("starts every level well away from the jet", () => {
    for (let lv = 1; lv <= TP_LEVEL_COUNT; lv++) {
      for (const t of targetPracticeDef(lv).targets) {
        expect(Math.hypot(t.forward, t.right, t.up)).toBeGreaterThanOrEqual(1000);
      }
    }
  });

  it("keeps targets apart, more so on higher levels", () => {
    for (let lv = 1; lv <= TP_LEVEL_COUNT; lv++) {
      expect(minGap(lv)).toBeGreaterThanOrEqual(200);
    }
    const s1 = targetFieldSpacing(1);
    const s30 = targetFieldSpacing(30);
    expect(s30.firstDist).toBeGreaterThan(s1.firstDist);
    expect(s30.step).toBeGreaterThan(s1.step);
    expect(s30.lateral).toBeGreaterThan(s1.lateral);
    expect(s30.minSep).toBeGreaterThan(s1.minSep);
  });

  it("is the same field every time a level is played", () => {
    expect(targetPracticeDef(17)).toEqual(targetPracticeDef(17));
  });

  it("gives timed levels enough clock to fly the whole field", () => {
    for (let lv = 4; lv <= TP_LEVEL_COUNT; lv++) {
      const d = targetPracticeDef(lv);
      const far = Math.max(...d.targets.map((t) => t.forward));
      // A 250 m/s, só a ida até o último alvo cabe com folga no relógio.
      expect(d.timeLimit).toBeGreaterThan(far / 250 + 15);
    }
  });
});

describe("TargetPracticeCourse", () => {
  it("lifts targets above the terrain", () => {
    const course = new TargetPracticeCourse();
    course.start(20, { x: 0, y: 400, z: 0 }, 0, () => 900);
    for (const t of course.state.targets) expect(t.y).toBeGreaterThanOrEqual(960);
  });

  it("wins when all static targets are hit under free policy", () => {
    const course = new TargetPracticeCourse();
    course.start(1, { x: 0, y: 400, z: 0 }, 0);
    expect(course.state.status).toBe("RUN");
    expect(course.state.total).toBe(3);

    for (const t of [...course.state.targets]) {
      const hit = course.tryHitSegment(
        t.x - 30,
        t.y,
        t.z,
        t.x + 30,
        t.y,
        t.z,
        4,
        false,
      );
      expect(hit).not.toBeNull();
    }
    expect(course.state.status).toBe("WIN");
    expect(course.state.kills).toBe(3);
  });

  it("rejects dumb hits when lock is required", () => {
    const course = new TargetPracticeCourse();
    course.start(2, { x: 0, y: 400, z: 0 }, 0);
    const t = course.state.targets[0]!;
    expect(
      course.tryHitSegment(t.x - 20, t.y, t.z, t.x + 20, t.y, t.z, 4, false),
    ).toBeNull();
    expect(
      course.tryHitSegment(t.x - 20, t.y, t.z, t.x + 20, t.y, t.z, 4, true),
    ).not.toBeNull();
    expect(course.state.kills).toBe(1);
  });

  it("rejects guided hits when lock is forbidden", () => {
    const course = new TargetPracticeCourse();
    course.start(3, { x: 0, y: 400, z: 0 }, 0);
    const t = course.state.targets[0]!;
    expect(
      course.tryHitSegment(t.x - 20, t.y, t.z, t.x + 20, t.y, t.z, 4, true),
    ).toBeNull();
    expect(
      course.tryHitSegment(t.x - 20, t.y, t.z, t.x + 20, t.y, t.z, 4, false),
    ).not.toBeNull();
  });

  it("fails on time when the clock runs out", () => {
    const course = new TargetPracticeCourse();
    course.start(4, { x: 0, y: 400, z: 0 }, 0);
    expect(course.state.timeLimit).toBeGreaterThan(0);
    course.tick(course.state.timeLimit + 0.1);
    expect(course.state.status).toBe("FAIL");
    expect(course.state.failReason).toBe("TIME");
  });
});
