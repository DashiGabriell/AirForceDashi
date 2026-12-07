/** Discrete + axis flight controls (browser & tests). */

export interface FlightInput {
  /** A/D: -1 left … +1 right */
  bank: number;
  /** W/S: -1 climb … +1 dive (Godot climb/dive axis) */
  pitch: number;
  afterburner: boolean;
  /** Hold E: aerodynamic brake (nose-up bleeds speed, then the jet sinks). */
  airbrake: boolean;
  /** Pulse: trigger pressed this frame (missile: one shot per press). */
  fire: boolean;
  /** Trigger held (cannon fires while held). Left mouse, `V`, touch FIRE. */
  fireHeld: boolean;
  /** Weapon switch steps this frame (+1/-1): mouse wheel outside inspect, `R`. */
  weaponCycle: number;
  barrelRoll: boolean;
  /** Pulse: flare dump (KeyX). */
  flare: boolean;
  cycleCamera: boolean;
  lookBack: boolean;
  pause: boolean;
  /** Segurar Q: órbita próxima do jato. */
  inspectHold: boolean;
  mouseDx: number;
  mouseDy: number;
  wheel: number;
  /** Mouse cursor in client (CSS) px; NaN until the mouse moves (touch: always). */
  cursorX: number;
  cursorY: number;
}

export function emptyInput(): FlightInput {
  return {
    bank: 0,
    pitch: 0,
    afterburner: false,
    airbrake: false,
    fire: false,
    fireHeld: false,
    weaponCycle: 0,
    barrelRoll: false,
    flare: false,
    cycleCamera: false,
    lookBack: false,
    pause: false,
    inspectHold: false,
    mouseDx: 0,
    mouseDy: 0,
    wheel: 0,
    cursorX: Number.NaN,
    cursorY: Number.NaN,
  };
}

/** Wheel travel (px) for one weapon switch, and minimum gap between switches. */
export const WEAPON_WHEEL_NOTCH = 100;
export const WEAPON_WHEEL_GAP_MS = 150;
/** Virtual key the touch FIRE button holds (cannon). */
export const TOUCH_FIRE_CODE = "TouchFire";

export class KeyboardFlightInput {
  private keys = new Set<string>();
  private edges = {
    fire: false,
    barrelRoll: false,
    flare: false,
    cycleCamera: false,
    pause: false,
  };
  private mouseDx = 0;
  private mouseDy = 0;
  private wheel = 0;
  private cursorX = Number.NaN;
  private cursorY = Number.NaN;
  private abMouse = false;
  private fireMouse = false;
  /** Wheel travel waiting to become a weapon switch (one per notch). */
  private cycleAcc = 0;
  private cycleSteps = 0;
  private lastCycleAt = -Infinity;

  /** Virtual pad / touch — hold key codes without DOM keyboard. */
  setVirtual(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  pulseEdge(
    edge: "fire" | "barrelRoll" | "flare" | "cycleCamera" | "pause" | "weaponCycle",
  ): void {
    if (edge === "weaponCycle") {
      this.cycleSteps += 1;
      return;
    }
    this.edges[edge] = true;
  }

  /** Wheel notch while not inspecting → weapon switch, throttled for touchpads. */
  private onWheelCycle(deltaY: number, deltaMode: number): void {
    // Line / page deltas (Firefox) → pixels.
    const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY;
    this.cycleAcc += px;
    if (Math.abs(this.cycleAcc) < WEAPON_WHEEL_NOTCH) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const dir = this.cycleAcc > 0 ? 1 : -1;
    this.cycleAcc = 0;
    if (now - this.lastCycleAt < WEAPON_WHEEL_GAP_MS) return;
    this.lastCycleAt = now;
    this.cycleSteps += dir;
  }

  attach(target: Window | HTMLElement = window): () => void {
    const onKeyDown = (e: KeyboardEvent) => {
      this.keys.add(e.code);
      if (e.code === "Space") {
        e.preventDefault();
        this.edges.cycleCamera = true;
      }
      if (e.code === "KeyF") this.edges.barrelRoll = true;
      if (e.code === "KeyX") this.edges.flare = true;
      if (e.code === "Escape") this.edges.pause = true;
      if (e.code === "KeyV") this.edges.fire = true;
      if (e.code === "KeyR" && !e.repeat) this.cycleSteps += 1;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        this.edges.fire = true;
        this.fireMouse = true;
      }
      if (e.button === 2) this.abMouse = true;
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) this.fireMouse = false;
      if (e.button === 2) this.abMouse = false;
    };
    // Lost focus (alt-tab, other tab): nothing stays held, the gun stops.
    const onBlur = () => {
      this.keys.clear();
      this.fireMouse = false;
      this.abMouse = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      this.mouseDx += e.movementX;
      this.mouseDy += e.movementY;
      this.cursorX = e.clientX;
      this.cursorY = e.clientY;
    };
    const onWheel = (e: WheelEvent) => {
      // Holding Q (inspect camera): the wheel zooms, as before.
      if (this.keys.has("KeyQ")) {
        this.wheel += e.deltaY > 0 ? -1 : 1;
        return;
      }
      this.onWheelCycle(e.deltaY, e.deltaMode);
    };
    const onContext = (e: Event) => e.preventDefault();

    target.addEventListener("keydown", onKeyDown as EventListener);
    target.addEventListener("keyup", onKeyUp as EventListener);
    target.addEventListener("mousedown", onMouseDown as EventListener);
    target.addEventListener("mouseup", onMouseUp as EventListener);
    target.addEventListener("mousemove", onMouseMove as EventListener);
    target.addEventListener("wheel", onWheel as EventListener, { passive: true });
    target.addEventListener("contextmenu", onContext);
    const win = typeof window !== "undefined" ? window : null;
    win?.addEventListener("blur", onBlur);

    return () => {
      win?.removeEventListener("blur", onBlur);
      target.removeEventListener("keydown", onKeyDown as EventListener);
      target.removeEventListener("keyup", onKeyUp as EventListener);
      target.removeEventListener("mousedown", onMouseDown as EventListener);
      target.removeEventListener("mouseup", onMouseUp as EventListener);
      target.removeEventListener("mousemove", onMouseMove as EventListener);
      target.removeEventListener("wheel", onWheel as EventListener);
      target.removeEventListener("contextmenu", onContext);
    };
  }

  sample(): FlightInput {
    const bank =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    const pitch =
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0) -
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0);

    const qHeld = this.keys.has("KeyQ");
    const input: FlightInput = {
      bank,
      pitch,
      afterburner: this.abMouse || this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"),
      airbrake: this.keys.has("KeyE"),
      fire: this.edges.fire,
      fireHeld:
        this.fireMouse || this.keys.has("KeyV") || this.keys.has(TOUCH_FIRE_CODE),
      weaponCycle: this.cycleSteps,
      barrelRoll: this.edges.barrelRoll,
      flare: this.edges.flare,
      cycleCamera: this.edges.cycleCamera,
      lookBack: this.keys.has("KeyC"),
      pause: this.edges.pause,
      inspectHold: qHeld,
      mouseDx: this.mouseDx,
      mouseDy: this.mouseDy,
      wheel: this.wheel,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
    };

    this.edges.fire = false;
    this.cycleSteps = 0;
    this.edges.barrelRoll = false;
    this.edges.flare = false;
    this.edges.cycleCamera = false;
    this.edges.pause = false;
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.wheel = 0;
    return input;
  }
}
