import {
  AT_LEVEL_COUNT,
  TP_LEVEL_COUNT,
  Aircraft,
  Cam,
  DLZ_RAERO,
  DLZ_RMIN,
  DLZ_ROPT,
  DLZ_RPI,
  aircraftLabel,
  avatarPublicPath,
  clampAvatarId,
  fleetEntry,
  radarCoastPolys,
  radarInstallPolys,
  type AltWarnLevel,
  type AntiDroneState,
  type AttackState,
  type CheckpointState,
  type DayPhase,
  type JetTelemetry,
  type PlaceOfInterest,
  type RadarPoly,
  type RwrLevel,
  type TargetPracticeState,
} from "@afd/game-core";
import type {
  AimHudState,
  JetPose,
  RadarHudContact,
  TargetMarker,
  WeaponHudState,
} from "@afd/game-render";
import type { CSSProperties } from "react";
import { CockpitOverlay } from "./CockpitOverlay";
import { HudKillConfirm } from "./HudKillConfirm";
import { placeLabel } from "./placeLabel";
import { TargetMarkers } from "./net/TargetMarkers";
import { FramedAvatar } from "./FramedAvatar";
import { useMyFrame } from "./api/publishedCosmetics";

const ALT_WARN_LABEL: Record<Exclude<AltWarnLevel, "none">, string> = {
  caution: "ALTITUDE BAIXA",
  warning: "TERRENO",
  pullup: "SUBA · SUBA",
};

const RADAR_COAST = radarCoastPolys();
const RADAR_INSTALL = radarInstallPolys();

interface Props {
  telemetry: JetTelemetry | null;
  view: Cam;
  paused: boolean;
  inspecting?: boolean;
  place: PlaceOfInterest | null;
  jet: JetPose | null;
  callsign: string;
  aircraft: Aircraft;
  avatarId?: number;
  soundOn?: boolean;
  missilesReady?: number;
  /** Trilhos do míssil equipado (padrão 4). */
  missilesMax?: number;
  /** 0..1 do próximo míssil recarregando (1 = nada pendente). */
  missileRearm?: number;
  flaresReady?: number;
  flaresMax?: number;
  /** Hostile paint / inbound seeker. */
  rwrLevel?: RwrLevel;
  aimHud?: AimHudState | null;
  /** Selected weapon + gun (box above the radar, gun reticle). */
  weapon?: WeaponHudState | null;
  /** Free-flight radar contacts (POIs + traffic). */
  radarContacts?: RadarHudContact[] | null;
  /** TvT target boxes and edge arrows (null offline). */
  targets?: TargetMarker[] | null;
  /** Map-specific coast outlines for the free-flight radar; null = Pacific defaults. */
  radarCoast?: RadarPoly[] | null;
  /** Pause-map nav pin — green steer line on radar. */
  navWaypoint?: { x: number; z: number } | null;
  checkpoint?: CheckpointState | null;
  /** CheckPoint fora da sequência de níveis: nome do percurso no lugar de "NÍVEL n". */
  checkpointCourse?: string | null;
  antidrone?: AntiDroneState | null;
  attack?: AttackState | null;
  targetPractice?: TargetPracticeState | null;
  /** Game clock hour 0..24 (1h = 1 real minute). */
  clockHour?: number;
  clockPhase?: DayPhase;
  /** 0..1 proximity to the circular edge (Metropolitan). */
  edgeWarn?: number;
  /** Tower ahead by time to impact (Metropolitan). */
  obstacle?: "none" | "caution" | "warning";
  /** Config → Gameplay → Opacidade do HUD (40–100). Alertas ficam sempre opacos. */
  hudOpacity?: number;
  /** TvT: o placar ocupa o topo (rumo desce, relógio do dia e local saem). */
  versus?: boolean;
}

const PLACE_KIND_LABEL: Record<PlaceOfInterest["kind"], string> = {
  CITY: "CIDADE",
  FARM: "FAZENDA",
  AIRPORT: "AEROPORTO",
  SUBURB: "SUBÚRBIO",
};

const PHASE_LABEL: Record<DayPhase, string> = {
  night: "NOITE",
  dawn: "AMANHECER",
  morning: "MANHÃ",
  noon: "MEIO-DIA",
  afternoon: "TARDE",
  dusk: "ENTARDECER",
};

function formatGameClock(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const m = Math.floor((hour % 1) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const HUD = "#59ff73";
const HUD_WARN = "#ffd93d";
const HUD_BAD = "#ff4d40";
const HUD_DIM = "rgba(89, 255, 115, 0.45)";

const CAM_LABEL: Record<Cam, string> = {
  [Cam.CHASE]: "EXTERNA",
  [Cam.COCKPIT]: "CABINE",
  [Cam.REAR]: "TRASEIRA",
};


const RADAR_RANGE_CP = 900;
const RADAR_RANGE_FREE = 3200;
/** Tiro ao Alvo: o campo começa a 1,1–1,7 km e se espalha por quilômetros. */
const RADAR_RANGE_TP = 3000;
/** Ataque: os alvos ficam a 2–7 km da partida. */
const RADAR_RANGE_AT = 6000;
/** Anti-Drone: as ondas nascem a até ~3,8 km da base. */
const RADAR_RANGE_AD = 4000;
const RADAR_R = 78;

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

/** airspeed HUD ≈ nós (speed m/s × 1.85); Mach ≈ IAS/629. */
const SPD_TO_MACH = 629;
const TAPE_TICKS = 5;

function tapeMarks(center: number, step: number, count: number): number[] {
  const mid = Math.round(center / step) * step;
  const half = Math.floor(count / 2);
  const out: number[] = [];
  for (let i = -half; i <= half; i++) out.push(mid + i * step);
  return out;
}

function SpeedTape({
  airspeed,
  gForce,
  afterburner,
  slim,
}: {
  airspeed: number;
  gForce: number;
  afterburner: boolean;
  slim?: boolean;
}) {
  const spd = Math.max(0, Math.round(airspeed));
  const mach = clamp(airspeed / SPD_TO_MACH, 0, 2.5);
  const marks = tapeMarks(spd, 10, TAPE_TICKS);
  const gStr = Math.abs(gForce).toFixed(1);
  return (
    <div
      className={`fhud__tape fhud__tape--spd${slim ? " fhud__tape--slim" : ""}${
        afterburner ? " is-ab" : ""
      }`}
    >
      <div className="fhud__tape-head">
        <span className="fhud__label">VEL</span>
        <span className="fhud__unit">KT</span>
      </div>
      <div className="fhud__tape-body">
        <div className="fhud__tape-rail" aria-hidden>
          {marks
            .slice()
            .reverse()
            .map((m) => {
              const major = m % 50 === 0;
              const active = Math.abs(m - spd) < 5;
              return (
                <div
                  key={m}
                  className={`fhud__tape-tick${major ? " is-major" : ""}${
                    active ? " is-active" : ""
                  }`}
                >
                  <span className="fhud__tape-tick-line" />
                  {major ? (
                    <span className="fhud__tape-tick-num">{m}</span>
                  ) : null}
                </div>
              );
            })}
        </div>
        <div className="fhud__tape-box">
          <span className="fhud__value">{String(spd).padStart(3, "0")}</span>
        </div>
      </div>
      <div className="fhud__tape-meta">
        <span>MACH {mach.toFixed(2)}</span>
        <span>G {gStr}</span>
        {afterburner ? <span className="fhud__ab-tag">PÓS-COMB</span> : null}
      </div>
    </div>
  );
}

function AltTape({
  altitude,
  radarHeight,
  vspeed,
  altWarn,
  slim,
}: {
  altitude: number;
  radarHeight: number;
  vspeed: number;
  altWarn: AltWarnLevel;
  slim?: boolean;
}) {
  const alt = Math.max(0, Math.round(altitude));
  const agl = Math.max(0, Math.round(radarHeight));
  const marks = tapeMarks(alt, 100, TAPE_TICKS);
  const warnClass =
    altWarn === "pullup"
      ? " is-warn is-warn-hot"
      : altWarn === "warning"
        ? " is-warn is-warn-mid"
        : altWarn === "caution"
          ? " is-warn"
          : "";
  const vs = Math.round(vspeed);
  const vsArrow = vs > 4 ? "▲" : vs < -4 ? "▼" : "●";
  return (
    <div
      className={`fhud__tape fhud__tape--alt${slim ? " fhud__tape--slim" : ""}${warnClass}`}
    >
      <div className="fhud__tape-head">
        <span className="fhud__label">ALT</span>
        <span className="fhud__unit">M</span>
      </div>
      <div className="fhud__tape-body">
        <div className="fhud__tape-box">
          <span className="fhud__value">{String(alt).padStart(4, "0")}</span>
        </div>
        <div className="fhud__tape-rail" aria-hidden>
          {marks
            .slice()
            .reverse()
            .map((m) => {
              const major = m % 500 === 0;
              const active = Math.abs(m - alt) < 50;
              return (
                <div
                  key={m}
                  className={`fhud__tape-tick${major ? " is-major" : ""}${
                    active ? " is-active" : ""
                  }`}
                >
                  <span className="fhud__tape-tick-line" />
                  {major ? (
                    <span className="fhud__tape-tick-num">{m}</span>
                  ) : null}
                </div>
              );
            })}
        </div>
      </div>
      <div className="fhud__tape-meta">
        <span>
          {vsArrow} {Math.abs(vs)}
        </span>
        <span className={altWarn !== "none" ? "is-hot" : undefined}>
          SOLO {agl}
        </span>
      </div>
    </div>
  );
}

function formatTime(sec: number): string {
  const t = Math.max(0, sec);
  const mins = Math.floor(t / 60);
  let secs = Math.ceil(t % 60);
  let m = mins;
  if (secs === 60) {
    m += 1;
    secs = 0;
  }
  if (m <= 0) return String(Math.ceil(t)).padStart(2, "0");
  return `${m}:${String(secs).padStart(2, "0")}`;
}

/** Mundo → local do jato (Basis ortonormal: local = Bᵀ · world). */
function toLocal(
  jet: JetPose,
  wx: number,
  wy: number,
  wz: number,
): { x: number; y: number; z: number } {
  const dx = wx - jet.x;
  const dy = wy - jet.y;
  const dz = wz - jet.z;
  return {
    x: jet.rx * dx + jet.ry * dy + jet.rz * dz,
    y: jet.ux * dx + jet.uy * dy + jet.uz * dz,
    z: jet.bx * dx + jet.by * dy + jet.bz * dz,
  };
}

function radarBlip(
  jet: JetPose,
  tx: number,
  ty: number,
  tz: number,
  range: number,
): { x: number; y: number; dist: number; bearing: number; onRim: boolean } {
  const local = toLocal(jet, tx, ty, tz);
  const dist = Math.hypot(tx - jet.x, ty - jet.y, tz - jet.z);
  const flatX = local.x;
  const flatZ = local.z;
  let flatLen = Math.hypot(flatX, flatZ);
  let fx = flatX;
  let fz = flatZ;
  if (flatLen < 0.001) {
    fx = 0;
    fz = -1;
    flatLen = 1;
  }
  const scale = (RADAR_R - 8) / range;
  let bx = fx * scale;
  let by = fz * scale;
  let onRim = false;
  const blipLen = Math.hypot(bx, by);
  if (blipLen > RADAR_R - 8) {
    const n = (RADAR_R - 8) / blipLen;
    bx *= n;
    by *= n;
    onRim = true;
  }
  const bearing = (Math.atan2(local.x, -local.z) * 180) / Math.PI;
  return { x: bx, y: by, dist, bearing, onRim };
}

function TimeChip({
  timeLeft,
  timeLimit,
  label = "TEMPO",
  hot = false,
}: {
  timeLeft: number;
  timeLimit: number;
  label?: string;
  hot?: boolean;
}) {
  const urgent = hot || timeLeft <= 12;
  const ratio =
    timeLimit > 0.001 ? clamp(timeLeft / timeLimit, 0, 1) : 0;
  return (
    <div className={`fhud__time${urgent ? " fhud__time--urgent" : ""}`}>
      <span className="fhud__time-label">{label}</span>
      <span className="fhud__time-value">{formatTime(timeLeft)}</span>
      <div className="fhud__time-bar">
        <div
          className={`fhud__time-bar-fill${urgent ? " fhud__time-bar-fill--hot" : ""}`}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}

/** Barra fina de progresso do objetivo (feito / total). */
function StripBar({ done, total }: { done: number; total: number }) {
  if (total <= 0) return null;
  const pct = clamp(done / total, 0, 1) * 100;
  return (
    <div className="fhud__strip-bar" aria-hidden>
      <i style={{ width: `${pct.toFixed(1)}%` }} />
    </div>
  );
}

function CheckpointStrip({ cp, course }: { cp: CheckpointState; course: string | null }) {
  const total = Math.max(cp.ringTotal, 1);
  const done = clamp(cp.ringIndex, 0, total);
  return (
    <div className="fhud__strip">
      <div className="fhud__strip-meta">{course ?? `NÍVEL ${cp.level}`}</div>
      <div className="fhud__strip-primary">
        <div className="fhud__strip-title">CHECKPOINT</div>
        <div className="fhud__strip-ticks" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={`fhud__tick${i < done ? " fhud__tick--on" : ""}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function AntidroneStrip({ ad }: { ad: AntiDroneState }) {
  return (
    <div className="fhud__strip">
      <div className="fhud__strip-meta">
        NÍVEL {ad.level} · ONDA {Math.max(1, ad.wave)}/{Math.max(1, ad.waves)}
      </div>
      <div className="fhud__strip-primary">
        <div className="fhud__strip-title">ANTI-DRONE</div>
        <div className="fhud__score">
          <span className="fhud__score-label">ABATIDOS</span>
          <span className="fhud__score-value">
            {ad.kills}/{ad.total}
          </span>
        </div>
        <StripBar done={ad.kills} total={ad.total} />
      </div>
    </div>
  );
}

/** Alvos do Ataque no radar: o mais perto do jato é o principal (rumo no rodapé). */
function attackRadarTargets(at: AttackState, jet: JetPose): RadarTarget[] {
  const live = at.targets.filter((t) => !t.destroyed);
  let near = -1;
  let best = Infinity;
  live.forEach((t, i) => {
    const d = Math.hypot(t.aabb.cx - jet.x, t.aabb.cz - jet.z);
    if (d < best) {
      best = d;
      near = i;
    }
  });
  return live.map((t, i) => ({
    x: t.aabb.cx,
    y: t.aabb.cy,
    z: t.aabb.cz,
    ...(i === near ? { primary: true } : { minor: true }),
  }));
}

/** Drones no radar: o mais perto da base é o principal (rumo no rodapé). */
function antidroneRadarTargets(ad: AntiDroneState): RadarTarget[] {
  let urgent = -1;
  let best = Infinity;
  ad.drones.forEach((d, i) => {
    if (!d.alive) return;
    const left = Math.hypot(d.x - ad.base.x, d.z - ad.base.z);
    if (left < best) {
      best = left;
      urgent = i;
    }
  });
  const out: RadarTarget[] = [];
  ad.drones.forEach((d, i) => {
    if (!d.alive) return;
    out.push(i === urgent ? { x: d.x, y: d.y, z: d.z, primary: true } : { x: d.x, y: d.y, z: d.z, minor: true });
  });
  return out;
}

/** Distância em m ou km, curta para o HUD. */
function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

function AntidroneStack({
  ad,
  missilesReady,
}: {
  ad: AntiDroneState;
  missilesReady: number;
}) {
  const spent = ad.leaks + ad.hits;
  const threat = ad.threatDist;
  return (
    <div className="fhud__ad-stack">
      <div className={`fhud__ad-stat${threat !== null && threat < 900 ? " is-hot" : ""}`}>
        <span>AMEAÇA À BASE</span>
        <strong>{threat === null ? "—" : fmtDist(threat)}</strong>
      </div>
      <div
        className={`fhud__ad-stat${
          ad.maxLeaks > 0 && spent >= ad.maxLeaks - 1 ? " is-hot" : ""
        }`}
      >
        <span>{ad.hits > 0 ? "VAZAMENTOS + ACERTOS" : "VAZAMENTOS"}</span>
        <strong>
          {spent}/{ad.maxLeaks}
        </strong>
      </div>
      {missilesReady <= 0 ? (
        <div className="fhud__ad-stat is-hot">
          <span>SEM MÍSSEIS · USE O CANHÃO</span>
        </div>
      ) : null}
    </div>
  );
}

function AttackStrip({ at }: { at: AttackState }) {
  return (
    <div className="fhud__strip">
      <div className="fhud__strip-meta">
        NÍVEL {at.level} / {AT_LEVEL_COUNT}
      </div>
      <div className="fhud__strip-primary">
        <div className="fhud__strip-title">
          ALVOS {at.destroyed} / {at.total}
        </div>
        <StripBar done={at.destroyed} total={at.total} />
      </div>
      {at.armorMax > 0 ? (
        <div className="fhud__strip-primary">
          <div className={`fhud__strip-title${at.armor <= 1 ? " fhud__strip-title--hot" : ""}`}>
            BLINDAGEM
          </div>
          <div className="fhud__strip-ticks" aria-label={`Blindagem ${at.armor} de ${at.armorMax}`}>
            {Array.from({ length: at.armorMax }, (_, i) => (
              <span key={i} className={`fhud__tick${i < at.armor ? " fhud__tick--on" : ""}`} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const LOCK_POLICY_LABEL: Record<TargetPracticeState["lockPolicy"], string> = {
  free: "TRAVA LIVRE",
  lock_required: "SÓ COM TRAVA",
  lock_forbidden: "SEM TRAVA",
};

function TargetPracticeStrip({ tp }: { tp: TargetPracticeState }) {
  return (
    <div className="fhud__strip">
      <div className="fhud__strip-meta">
        NÍVEL {tp.level} / {TP_LEVEL_COUNT} · {LOCK_POLICY_LABEL[tp.lockPolicy]}
      </div>
      <div className="fhud__strip-primary">
        <div className="fhud__strip-title">
          {tp.name} · {tp.kills}/{tp.total}
        </div>
        <StripBar done={tp.kills} total={tp.total} />
      </div>
    </div>
  );
}

interface RadarTarget {
  x: number;
  y: number;
  z: number;
  primary?: boolean;
  side?: "ally" | "enemy";
  /** Contato secundário: ponto pequeno (enxame de drones). */
  minor?: boolean;
}

function polyToRadarPoints(
  jet: JetPose,
  poly: RadarPoly,
  range: number,
): string {
  const scale = (RADAR_R - 8) / range;
  let d = "";
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const local = toLocal(jet, p.x, jet.y, p.z);
    const sx = RADAR_R + local.x * scale;
    const sy = RADAR_R + local.z * scale;
    d += `${i === 0 ? "M" : "L"}${sx.toFixed(1)} ${sy.toFixed(1)} `;
  }
  return d;
}

function MissionRadar({
  jet,
  targets,
  range,
  soundOn,
  navWaypoint = null,
  base = null,
  showTerrain = false,
  coast = RADAR_COAST,
  install = RADAR_INSTALL,
}: {
  jet: JetPose;
  targets: RadarTarget[];
  range: number;
  soundOn: boolean;
  navWaypoint?: { x: number; z: number } | null;
  /** Anti-Drone: ponto defendido (quadrado âmbar). */
  base?: { x: number; z: number } | null;
  /** Soft white coast + installation linework (free flight). */
  showTerrain?: boolean;
  coast?: RadarPoly[];
  install?: RadarPoly[];
}) {
  const navBlip = navWaypoint
    ? radarBlip(jet, navWaypoint.x, jet.y, navWaypoint.z, range)
    : null;
  const primary = targets.find((t) => t.primary) ?? targets[0] ?? null;
  const readout = navBlip
    ? navBlip
    : primary
      ? radarBlip(jet, primary.x, primary.y, primary.z, range)
      : null;
  const clipId = "fhud-radar-clip";

  return (
    <div className="fhud__radar">
      <div className="fhud__radar-label">RADAR</div>
      <div className="fhud__radar-scope">
        <svg viewBox={`0 0 ${RADAR_R * 2} ${RADAR_R * 2}`} className="fhud__radar-svg">
          <defs>
            <clipPath id={clipId}>
              <circle cx={RADAR_R} cy={RADAR_R} r={RADAR_R - 2} />
            </clipPath>
          </defs>
          <circle
            cx={RADAR_R}
            cy={RADAR_R}
            r={RADAR_R - 1}
            className="fhud__radar-ring fhud__radar-ring--outer"
          />
          <circle
            cx={RADAR_R}
            cy={RADAR_R}
            r={RADAR_R * 0.66}
            className="fhud__radar-ring"
          />
          <circle
            cx={RADAR_R}
            cy={RADAR_R}
            r={RADAR_R * 0.33}
            className="fhud__radar-ring"
          />
          <line
            x1={0}
            y1={RADAR_R}
            x2={RADAR_R * 2}
            y2={RADAR_R}
            className="fhud__radar-cross"
          />
          <line
            x1={RADAR_R}
            y1={0}
            x2={RADAR_R}
            y2={RADAR_R * 2}
            className="fhud__radar-cross"
          />
          <line
            x1={RADAR_R}
            y1={2}
            x2={RADAR_R}
            y2={12}
            className="fhud__radar-north"
          />
          {showTerrain ? (
            <g clipPath={`url(#${clipId})`} className="fhud__radar-terrain">
              {coast.map((poly, i) => (
                <path
                  key={`c${i}`}
                  d={polyToRadarPoints(jet, poly, range)}
                  className="fhud__radar-coast"
                />
              ))}
              {install.map((poly, i) => (
                <path
                  key={`i${i}`}
                  d={polyToRadarPoints(jet, poly, range)}
                  className="fhud__radar-install"
                />
              ))}
            </g>
          ) : null}
          {navBlip ? (
            <g className="fhud__radar-nav">
              <line
                x1={RADAR_R}
                y1={RADAR_R}
                x2={RADAR_R + navBlip.x}
                y2={RADAR_R + navBlip.y}
                className="fhud__radar-nav-line"
              />
              <circle
                cx={RADAR_R + navBlip.x}
                cy={RADAR_R + navBlip.y}
                r={3.5}
                className="fhud__radar-nav-dot"
              />
            </g>
          ) : null}
          {base
            ? (() => {
                const b = radarBlip(jet, base.x, jet.y, base.z, range);
                return (
                  <rect
                    x={RADAR_R + b.x - 4}
                    y={RADAR_R + b.y - 4}
                    width={8}
                    height={8}
                    transform={`rotate(45 ${RADAR_R + b.x} ${RADAR_R + b.y})`}
                    className="fhud__radar-base"
                  />
                );
              })()
            : null}
          <circle cx={RADAR_R} cy={RADAR_R} r={3} className="fhud__radar-own" />
          {targets.map((t, i) => {
            const b = radarBlip(jet, t.x, t.y, t.z, range);
            const cx = RADAR_R + b.x;
            const cy = RADAR_R + b.y;
            return (
              <g key={i}>
                {t.side ? (
                  <RadarJet cx={cx} cy={cy} side={t.side} dAlt={t.y - jet.y} />
                ) : showTerrain ? (
                  <circle cx={cx} cy={cy} r={2.2} className="fhud__radar-traffic" />
                ) : t.minor ? (
                  <circle cx={cx} cy={cy} r={2.6} className="fhud__radar-blip" />
                ) : (
                  <>
                    <circle cx={cx} cy={cy} r={8} className="fhud__radar-blip-glow" />
                    <circle cx={cx} cy={cy} r={4.5} className="fhud__radar-blip" />
                    <circle cx={cx} cy={cy} r={2} className="fhud__radar-blip-core" />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="fhud__radar-footer">
        {readout ? (
          <span>
            {navBlip ? "NAV " : "RUMO "}
            <span
              className={
                navBlip
                  ? "fhud__radar-brg--nav"
                  : readout.onRim
                    ? "fhud__radar-brg--hot"
                    : undefined
              }
            >
              {String(Math.round(((readout.bearing % 360) + 360) % 360)).padStart(
                3,
                "0",
              )}
              °
            </span>
          </span>
        ) : (
          <span>RUMO —</span>
        )}
        {soundOn ? null : <span className="fhud__radar-sound">MUDO</span>}
      </div>
    </div>
  );
}

/** Above/below this many metres a radar jet gets a ▲/▼ cue. */
const RADAR_ALT_CUE_M = 150;
/** Further than this above/below, the blip dims (not engageable right now). */
const RADAR_ALT_FAR_M = 600;

/** "+1,2k", "−400": short relative altitude for the radar. */
export function radarAltLabel(dAlt: number): string {
  const sign = dAlt > 0 ? "+" : "−";
  const a = Math.abs(dAlt);
  if (a >= 1000) return `${sign}${(a / 1000).toFixed(1).replace(".", ",")}k`;
  return `${sign}${Math.round(a / 50) * 50}`;
}

function RadarJet({
  cx,
  cy,
  side,
  dAlt,
}: {
  cx: number;
  cy: number;
  side: "ally" | "enemy";
  dAlt: number;
}) {
  const cue = Math.abs(dAlt) >= RADAR_ALT_CUE_M ? (dAlt > 0 ? 1 : -1) : 0;
  const far = Math.abs(dAlt) > RADAR_ALT_FAR_M;
  return (
    <g className={`fhud__radar-jetg${far ? " fhud__radar-jetg--far" : ""}`}>
      <circle cx={cx} cy={cy} r={4} className={`fhud__radar-jet fhud__radar-jet--${side}`} />
      {cue !== 0 ? (
        <polygon
          points={
            cue > 0
              ? `${cx},${cy - 11} ${cx - 3.5},${cy - 6} ${cx + 3.5},${cy - 6}`
              : `${cx},${cy + 11} ${cx - 3.5},${cy + 6} ${cx + 3.5},${cy + 6}`
          }
          className={`fhud__radar-altcue fhud__radar-altcue--${side}`}
        />
      ) : null}
      {side === "enemy" && cue !== 0 ? (
        <text x={cx + 7} y={cy + 3} className="fhud__radar-alttext">
          {radarAltLabel(dAlt)}
        </text>
      ) : null}
    </g>
  );
}

/** Godot `hud.gd` CCIP / FPM / bore / DLZ overlay. */
function AimOverlay({
  aim,
  view,
  missilesReady,
  vspeed,
  afterburner,
  weapon = null,
}: {
  aim: AimHudState;
  view: Cam;
  missilesReady: number;
  vspeed: number;
  afterburner: boolean;
  weapon?: WeaponHudState | null;
}) {
  const gunMode = weapon?.selected === "gun";
  const now = performance.now();
  const hitMarker = !!weapon && now - weapon.hitAt < 180;
  const col = aim.inDlz ? HUD : aim.ready ? HUD_WARN : HUD_BAD;
  const flash =
    aim.inDlz &&
    aim.range < DLZ_RPI &&
    aim.range > DLZ_ROPT &&
    Math.floor(Date.now() / 180) % 2 === 1;

  let aseR = 38;
  if (aim.inDlz) {
    const t = clamp((aim.range - DLZ_ROPT) / (DLZ_RAERO - DLZ_ROPT), 0, 1);
    // Godot: inverse_lerp(RAERO, ROPT, range) → shrink toward optimal
    const tGodot = clamp((DLZ_RAERO - aim.range) / (DLZ_RAERO - DLZ_ROPT), 0, 1);
    aseR = 36 + (14 - 36) * tGodot;
    void t;
  }

  /** Missile reticle (impact point or, without one, the boresight). */
  const showCue = !aim.raceMode && view !== Cam.REAR && !gunMode;
  /** Real A/G impact point: range, DLZ bar and steering line. */
  const showWeapon = showCue && aim.valid;
  /** No impact point (sky, or AR-SOLO off): plain reticle where the weapons point. */
  const cue = aim.valid ? aim.aim : aim.point;
  const cueCol = aim.valid ? col : aim.ready ? HUD : HUD_BAD;
  const showFpm = aim.fpm.on && view !== Cam.REAR;
  const showBore =
    !aim.raceMode &&
    aim.bore.on &&
    view !== Cam.REAR &&
    !(
      showCue &&
      !aim.valid &&
      aim.ready &&
      aim.lock.phase !== "locked" &&
      Math.hypot(aim.point.x - aim.bore.x, aim.point.y - aim.bore.y) < 8
    ) &&
    Math.hypot(aim.bore.x - aim.fpm.x, aim.bore.y - aim.fpm.y) > 8;
  const showLock =
    !aim.raceMode &&
    view !== Cam.REAR &&
    aim.lock.phase !== "none" &&
    aim.lock.screen.on;

  const dlzH = 160;
  const dlzTop = 12;
  const dlzX = 14;
  const yOf = (r: number) =>
    dlzTop + dlzH - clamp(r / DLZ_RAERO, 0, 1) * dlzH;

  const locked = aim.lock.phase === "locked";
  const acquiring = aim.lock.phase === "acquiring";
  /** Blink period shortens as lock gets closer (far → close → critical). */
  const lockBlinkMs =
    locked && aim.lock.range > 0 && aim.lock.range <= DLZ_ROPT
      ? 90
      : locked && aim.inDlz
        ? 140
        : locked
          ? 200
          : 280;
  const lockBlinkOn =
    (locked || acquiring) &&
    Math.floor(Date.now() / lockBlinkMs) % 2 === 0;
  const gunSt = !weapon
    ? ""
    : weapon.ammo <= 0
      ? "SEM MUNIÇÃO"
      : weapon.reticle && !weapon.reticle.inRange
        ? "FORA DE ALCANCE"
        : "PRONTO";
  const st = locked
    ? "TRAVADO"
    : acquiring
      ? "TRAVANDO"
      : aim.inDlz
        ? "PRONTO"
        : aim.ready
          ? "AGUARDE"
          : "SEGURO";
  const stCol = locked
    ? lockBlinkOn
      ? HUD_BAD
      : "rgba(255, 77, 64, 0.35)"
    : acquiring
      ? HUD_WARN
      : aim.inDlz
        ? HUD
        : aim.ready
          ? HUD_WARN
          : HUD_BAD;
  const modeLabel = gunMode
    ? weapon?.reticle?.lead
      ? "CANHÃO · CÁLCULO"
      : "CANHÃO"
    : aim.lock.kind === "ag" || (aim.lock.kind == null && aim.valid)
      ? "AR-SOLO"
      : "AR-AR";
  const lockCol = locked
    ? lockBlinkOn
      ? HUD_BAD
      : "rgba(255, 77, 64, 0.28)"
    : HUD_WARN;
  const lx = aim.lock.screen.x;
  const ly = aim.lock.screen.y;
  const diamond = 14 + (locked ? 4 : Math.round(aim.lock.progress * 6));

  let chev = afterburner ? 6 : 0;
  if (Math.abs(vspeed) > 8) chev += clamp(vspeed * 0.15, -8, 8);

  const showStatus = !aim.raceMode && view !== Cam.REAR;

  return (
    <>
      <svg className="fhud__aim" aria-hidden>
        {showFpm ? (
          <g stroke={HUD} fill="none" strokeWidth={1.5}>
            <circle cx={aim.fpm.x} cy={aim.fpm.y} r={9} />
            <line
              x1={aim.fpm.x - 19}
              y1={aim.fpm.y}
              x2={aim.fpm.x - 9}
              y2={aim.fpm.y}
            />
            <line
              x1={aim.fpm.x + 9}
              y1={aim.fpm.y}
              x2={aim.fpm.x + 19}
              y2={aim.fpm.y}
            />
            <line
              x1={aim.fpm.x}
              y1={aim.fpm.y + 9}
              x2={aim.fpm.x}
              y2={aim.fpm.y + 17}
            />
            {Math.abs(chev) > 0.5 ? (
              <>
                <line
                  x1={aim.fpm.x - 16}
                  y1={aim.fpm.y - chev}
                  x2={aim.fpm.x - 10}
                  y2={aim.fpm.y - chev * 0.3}
                  stroke={HUD_DIM}
                  strokeWidth={1}
                />
                <line
                  x1={aim.fpm.x + 16}
                  y1={aim.fpm.y - chev}
                  x2={aim.fpm.x + 10}
                  y2={aim.fpm.y - chev * 0.3}
                  stroke={HUD_DIM}
                  strokeWidth={1}
                />
              </>
            ) : null}
          </g>
        ) : null}

        {showBore ? (
          <g stroke={HUD_DIM} strokeWidth={1}>
            <line
              x1={aim.bore.x - 6}
              y1={aim.bore.y}
              x2={aim.bore.x - 2}
              y2={aim.bore.y}
            />
            <line
              x1={aim.bore.x + 2}
              y1={aim.bore.y}
              x2={aim.bore.x + 6}
              y2={aim.bore.y}
            />
            <line
              x1={aim.bore.x}
              y1={aim.bore.y - 6}
              x2={aim.bore.x}
              y2={aim.bore.y - 2}
            />
            <line
              x1={aim.bore.x}
              y1={aim.bore.y + 2}
              x2={aim.bore.x}
              y2={aim.bore.y + 6}
            />
          </g>
        ) : null}

        {showCue && aim.ready && !locked ? (
          <>
            {showWeapon && showFpm && aim.aim.on ? (
              <line
                x1={aim.fpm.x}
                y1={aim.fpm.y}
                x2={aim.aim.x}
                y2={aim.aim.y}
                stroke={col}
                strokeWidth={1}
                strokeDasharray="4 5"
                opacity={0.85}
              />
            ) : null}

            {cue.on ? (
              <g stroke={cueCol} fill="none">
                {!flash ? (
                  <circle
                    cx={cue.x}
                    cy={cue.y}
                    r={aseR}
                    strokeWidth={aim.inDlz ? 1.5 : 1}
                  />
                ) : null}
                <line
                  x1={cue.x - 11}
                  y1={cue.y}
                  x2={cue.x - 3}
                  y2={cue.y}
                  strokeWidth={1.5}
                />
                <line
                  x1={cue.x + 3}
                  y1={cue.y}
                  x2={cue.x + 11}
                  y2={cue.y}
                  strokeWidth={1.5}
                />
                <line
                  x1={cue.x}
                  y1={cue.y - 11}
                  x2={cue.x}
                  y2={cue.y - 3}
                  strokeWidth={1.5}
                />
                <line
                  x1={cue.x}
                  y1={cue.y + 3}
                  x2={cue.x}
                  y2={cue.y + 11}
                  strokeWidth={1.5}
                />
                <circle cx={cue.x} cy={cue.y} r={4} strokeWidth={1.2} />
                <circle
                  cx={cue.x}
                  cy={cue.y}
                  r={1.2}
                  fill={cueCol}
                  stroke="none"
                />
                {aim.valid ? (
                  <text
                    x={cue.x + aseR + 6}
                    y={cue.y + 4}
                    fill={cueCol}
                    fontSize={11}
                    fontFamily="ui-monospace, Menlo, Consolas, monospace"
                  >
                    {Math.round(aim.range)}
                  </text>
                ) : null}
              </g>
            ) : null}
          </>
        ) : null}

        {gunMode && weapon?.reticle?.on && !aim.raceMode && view !== Cam.REAR ? (
          <GunReticle r={weapon.reticle} empty={weapon.ammo <= 0} />
        ) : null}

        {hitMarker && view !== Cam.REAR ? (
          <g stroke={HUD_BAD} strokeWidth={2}>
            {[
              [-1, -1],
              [1, -1],
              [-1, 1],
              [1, 1],
            ].map(([dx, dy]) => {
              const cx = weapon?.reticle?.on ? weapon.reticle.x : aim.bore.x;
              const cy = weapon?.reticle?.on ? weapon.reticle.y : aim.bore.y;
              return (
                <line
                  key={`${dx}${dy}`}
                  x1={cx + dx! * 7}
                  y1={cy + dy! * 7}
                  x2={cx + dx! * 14}
                  y2={cy + dy! * 14}
                />
              );
            })}
          </g>
        ) : null}

        {showLock ? (
          <g stroke={lockCol} fill="none">
            <polygon
              points={`${lx},${ly - diamond} ${lx + diamond},${ly} ${lx},${ly + diamond} ${lx - diamond},${ly}`}
              strokeWidth={locked ? 2 : 1.4}
              opacity={acquiring ? 0.55 + aim.lock.progress * 0.45 : 1}
            />
            {acquiring ? (
              <circle
                cx={lx}
                cy={ly}
                r={diamond + 6}
                strokeWidth={1}
                strokeDasharray={`${Math.max(4, Math.round(aim.lock.progress * 40))} 48`}
                opacity={0.7}
              />
            ) : null}
            {locked ? (
              <>
                <line
                  x1={lx - diamond - 6}
                  y1={ly}
                  x2={lx - diamond - 1}
                  y2={ly}
                  strokeWidth={1.5}
                />
                <line
                  x1={lx + diamond + 1}
                  y1={ly}
                  x2={lx + diamond + 6}
                  y2={ly}
                  strokeWidth={1.5}
                />
                <line
                  x1={lx}
                  y1={ly - diamond - 6}
                  x2={lx}
                  y2={ly - diamond - 1}
                  strokeWidth={1.5}
                />
                <line
                  x1={lx}
                  y1={ly + diamond + 1}
                  x2={lx}
                  y2={ly + diamond + 6}
                  strokeWidth={1.5}
                />
              </>
            ) : null}
            <text
              x={lx + diamond + 8}
              y={ly + 4}
              fill={lockCol}
              fontSize={11}
              fontFamily="ui-monospace, Menlo, Consolas, monospace"
            >
              {Math.round(aim.lock.range)}
            </text>
          </g>
        ) : null}
      </svg>

      {!gunMode && ((showWeapon && aim.ready) || locked || acquiring) ? (
        <svg className="fhud__dlz" viewBox="0 0 48 190" aria-hidden>
          <line
            x1={dlzX}
            y1={dlzTop}
            x2={dlzX}
            y2={dlzTop + dlzH}
            stroke={HUD_DIM}
            strokeWidth={1}
          />
          <polygon
            points={`${dlzX + 2},${yOf(DLZ_RAERO)} ${dlzX + 8},${yOf(DLZ_RAERO) - 4} ${dlzX + 8},${yOf(DLZ_RAERO) + 4}`}
            fill={HUD}
          />
          <circle
            cx={dlzX + 6}
            cy={yOf(DLZ_ROPT)}
            r={3}
            stroke={HUD}
            fill="none"
            strokeWidth={1}
          />
          <line
            x1={dlzX + 2}
            y1={yOf(DLZ_RPI)}
            x2={dlzX + 9}
            y2={yOf(DLZ_RPI)}
            stroke={HUD}
            strokeWidth={1}
          />
          <line
            x1={dlzX + 2}
            y1={yOf(DLZ_RMIN)}
            x2={dlzX + 9}
            y2={yOf(DLZ_RMIN)}
            stroke={HUD_WARN}
            strokeWidth={1.5}
          />
          <polygon
            points={`${dlzX - 1},${yOf(aim.range)} ${dlzX - 7},${yOf(aim.range) - 4} ${dlzX - 7},${yOf(aim.range) + 4}`}
            fill={col}
          />
          <text x={dlzX - 6} y={dlzTop - 2} fill={HUD_DIM} fontSize={9}>
            ZONA
          </text>
          <text x={dlzX + 10} y={yOf(DLZ_RAERO) + 3} fill={HUD_DIM} fontSize={8}>
            MÁX
          </text>
          <text x={dlzX + 10} y={yOf(DLZ_RMIN) + 3} fill={HUD_DIM} fontSize={8}>
            MÍN
          </text>
        </svg>
      ) : null}

      {showStatus ? (
        <div className="fhud__weapon">
          <span className="fhud__weapon-mode">{modeLabel}</span>
          {gunMode && weapon ? (
            <span
              className="fhud__weapon-st"
              style={{ color: weapon.ammo > 0 ? (gunSt === "PRONTO" ? HUD : HUD_WARN) : HUD_BAD }}
            >
              {gunSt}
            </span>
          ) : (
            <span className="fhud__weapon-st" style={{ color: stCol }}>
              {/* Sem cartão de armas, a contagem de mísseis fica aqui. */}
              {weapon ? st : `${st} · ${missilesReady} MÍSSEIS`}
            </span>
          )}
        </div>
      ) : null}
    </>
  );
}

/** Gun pipper: lead circle on a target, or a cross at the convergence point. */
function GunReticle({
  r,
  empty,
}: {
  r: NonNullable<WeaponHudState["reticle"]>;
  empty: boolean;
}) {
  const col = empty ? HUD_BAD : r.inRange ? HUD : HUD_WARN;
  if (!r.lead) {
    return (
      <g stroke={col} fill="none" strokeWidth={1.5}>
        <circle cx={r.x} cy={r.y} r={3} />
        <line x1={r.x - 14} y1={r.y} x2={r.x - 6} y2={r.y} />
        <line x1={r.x + 6} y1={r.y} x2={r.x + 14} y2={r.y} />
        <line x1={r.x} y1={r.y - 14} x2={r.x} y2={r.y - 6} />
      </g>
    );
  }
  // Range ring: closes clockwise as the target gets closer (full at 0 m).
  const ringR = 20;
  const frac = clamp(1 - r.range / 1500, 0, 1);
  const circ = 2 * Math.PI * ringR;
  return (
    <g stroke={col} fill="none">
      <circle cx={r.x} cy={r.y} r={ringR} strokeWidth={1} opacity={0.45} />
      <circle
        cx={r.x}
        cy={r.y}
        r={ringR}
        strokeWidth={2}
        strokeDasharray={`${(circ * frac).toFixed(1)} ${circ.toFixed(1)}`}
        transform={`rotate(-90 ${r.x} ${r.y})`}
      />
      <circle cx={r.x} cy={r.y} r={1.8} fill={col} stroke="none" />
      <text
        x={r.x + ringR + 6}
        y={r.y + 4}
        fill={col}
        stroke="none"
        fontSize={11}
        fontFamily="ui-monospace, Menlo, Consolas, monospace"
      >
        {Math.round(r.range)}
      </text>
    </g>
  );
}

/** Nome completo da arma só aparece logo após trocar (ms). */
const ARM_NAME_MS = 2400;
/** Acima disso os marcadores viram número (não cabem no cartão). */
const PIP_MAX = 8;
const FLARE_PIP_MAX = 12;

/** Losangos de míssil: cheios = prontos; o próximo enche conforme recarrega. */
function MissilePips({
  ready,
  max,
  rearm,
}: {
  ready: number;
  max: number;
  rearm: number;
}) {
  if (max > PIP_MAX) return <strong>{ready}</strong>;
  return (
    <span className="fhud__pips" aria-label={`${ready} de ${max} mísseis`}>
      {Array.from({ length: max }, (_, i) => {
        const full = i < ready;
        const loading = !full && i === ready && rearm < 1;
        return (
          <span
            key={i}
            className={`fhud__pip fhud__pip--msl${full ? " is-full" : ""}${loading ? " is-load" : ""}`}
            style={loading ? ({ "--p": rearm.toFixed(2) } as CSSProperties) : undefined}
          />
        );
      })}
    </span>
  );
}

function FlarePips({ ready, max }: { ready: number; max: number }) {
  if (max > FLARE_PIP_MAX) {
    return (
      <strong>
        {ready}/{max}
      </strong>
    );
  }
  return (
    <span className="fhud__pips" aria-label={`${ready} de ${max} flares`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`fhud__pip fhud__pip--flr${i < ready ? " is-full" : ""}`} />
      ))}
    </span>
  );
}

/** Cartão de armamento (canto inferior direito): mísseis, canhão e flares. */
function WeaponBox({
  w,
  missiles,
  missilesMax,
  missileRearm,
  low,
  flaresReady = 0,
  flaresMax = 0,
}: {
  w: WeaponHudState;
  missiles: number;
  missilesMax: number;
  missileRearm: number;
  low: boolean;
  flaresReady?: number;
  flaresMax?: number;
}) {
  const sinceSwitch = performance.now() - w.switchedAt;
  const flash = sinceSwitch < 450;
  const showName = sinceSwitch < ARM_NAME_MS;
  const gunSel = w.selected === "gun";
  const pct = w.magazine > 0 ? clamp(w.ammo / w.magazine, 0, 1) : 0;
  const gunReady = w.hasGun && w.gunEnabled;
  const max = Math.max(1, missilesMax);
  return (
    <div
      className={`fhud__arm${low ? " fhud__arm--low" : ""}${flash ? " fhud__arm--flash" : ""}`}
    >
      <div
        className={`fhud__arm-row fhud__arm-row--msl${gunSel ? "" : " is-on"}${
          missiles <= 0 ? " is-empty" : ""
        }`}
      >
        <span>MÍSSEIS</span>
        <MissilePips ready={clamp(missiles, 0, max)} max={max} rearm={missileRearm} />
      </div>
      {gunReady ? (
        <div
          className={`fhud__arm-row${gunSel ? " is-on" : ""}${w.ammo <= 0 ? " is-empty" : ""}`}
        >
          <span>CANHÃO</span>
          <strong>{w.ammo}</strong>
        </div>
      ) : (
        <div className="fhud__arm-row is-off">
          <span>{w.hasGun ? "CANHÃO · INATIVO" : "SEM CANHÃO"}</span>
        </div>
      )}
      {gunReady ? (
        <>
          <div className={`fhud__arm-bar${gunSel ? " is-on" : ""}`}>
            <i style={{ width: `${(pct * 100).toFixed(1)}%` }} />
          </div>
          {showName ? (
            <div className="fhud__arm-meta">
              {w.gunName} · {w.ammoName}
            </div>
          ) : null}
          {w.rearm > 0 && w.ammo < w.magazine ? (
            <div className="fhud__arm-rearm">
              {w.rearm >= 1 ? "REMUNICIANDO" : "REMUNICIAR"}
              <i style={{ width: `${(w.rearm * 100).toFixed(0)}%` }} />
            </div>
          ) : null}
        </>
      ) : null}
      {flaresMax > 0 ? (
        <div
          className={`fhud__arm-row fhud__arm-row--flare${flaresReady <= 0 ? " is-empty" : ""}`}
        >
          <span>FLARES</span>
          <FlarePips ready={clamp(flaresReady, 0, flaresMax)} max={flaresMax} />
        </div>
      ) : null}
    </div>
  );
}

function FlareChip({
  ready,
  max,
}: {
  ready: number;
  max: number;
}) {
  if (max <= 0) return null;
  return (
    <div className="fhud__flare">
      FLARES {ready}/{max}
    </div>
  );
}

interface HudAlert {
  /** Muda quando o alerta exibido muda (remonta para a entrada). */
  key: string;
  text: string;
  /** Classes de cor/pisca já existentes no CSS. */
  cls: string;
  /** Crítico: fundo vermelho cheio + vinheta na tela. */
  crit: boolean;
  opacity?: number;
}

/**
 * Um alerta por vez, o mais urgente:
 * SUBA → MÍSSIL → OBSTÁCULO (desvie) → RETORNE → TRAVA INIMIGA → TERRENO →
 * OBSTÁCULO À FRENTE → LIMITE DO MAPA → ALTITUDE BAIXA.
 */
export function pickHudAlert(
  altWarn: AltWarnLevel,
  rwr: RwrLevel,
  obstacle: "none" | "caution" | "warning" | undefined,
  edgeWarn: number | undefined,
): HudAlert | null {
  const edge = edgeWarn ?? 0;
  if (altWarn === "pullup") {
    return { key: "pullup", text: ALT_WARN_LABEL.pullup, cls: "fhud__warn fhud__warn--pullup", crit: true };
  }
  if (rwr === "missile") {
    return { key: "missile", text: "MÍSSIL A CAMINHO", cls: "fhud__rwr fhud__rwr--missile", crit: true };
  }
  if (obstacle === "warning") {
    return { key: "obs-hard", text: "OBSTÁCULO · DESVIE", cls: "fhud__obstacle fhud__obstacle--hard", crit: true };
  }
  if (edge > 0.85) {
    return { key: "edge-hard", text: "RETORNE", cls: "fhud__edge fhud__edge--hard", crit: true };
  }
  if (rwr === "lock") {
    return { key: "lock", text: "TRAVA INIMIGA", cls: "fhud__rwr fhud__rwr--lock", crit: false };
  }
  if (altWarn === "warning") {
    return { key: "terrain", text: ALT_WARN_LABEL.warning, cls: "fhud__warn fhud__warn--warning", crit: false };
  }
  if (obstacle === "caution") {
    return { key: "obs", text: "OBSTÁCULO À FRENTE", cls: "fhud__obstacle", crit: false };
  }
  if (edge > 0.02) {
    return {
      key: "edge",
      text: "LIMITE DO MAPA",
      cls: "fhud__edge",
      crit: false,
      opacity: 0.35 + Math.min(1, edge) * 0.65,
    };
  }
  if (altWarn === "caution") {
    return { key: "alt", text: ALT_WARN_LABEL.caution, cls: "fhud__warn fhud__warn--caution", crit: false };
  }
  return null;
}

function PilotBadge({
  callsign,
  aircraft,
  avatarId,
  view,
  inspecting = false,
  antidrone,
}: {
  callsign: string;
  aircraft: Aircraft;
  avatarId: number;
  view: Cam;
  inspecting?: boolean;
  antidrone?: AntiDroneState | null;
}) {
  const id = clampAvatarId(avatarId);
  const myFrame = useMyFrame();
  const camLabel = inspecting ? "INSPEÇÃO" : `CÂMERA ${CAM_LABEL[view]}`;
  // Mísseis ficam só no cartão de armas; no Anti-drone o nome curto abre espaço.
  const acLine = `${
    antidrone ? fleetEntry(aircraft).shortLabel : aircraftLabel(aircraft)
  } · ${camLabel}`;
  return (
    <div className="fhud__pilot">
      <FramedAvatar className="fhud__pilot-avatar" src={avatarPublicPath(id)} frame={myFrame} />
      <div className="fhud__pilot-text">
        <span className="fhud__pilot-name">{callsign.toUpperCase()}</span>
        <span className="fhud__pilot-ac">{acLine}</span>
      </div>
    </div>
  );
}

export function FlightHud({
  checkpointCourse = null,
  telemetry,
  view,
  paused,
  inspecting = false,
  place,
  jet,
  callsign,
  aircraft,
  avatarId = 0,
  soundOn = true,
  missilesReady,
  missilesMax = 4,
  missileRearm = 1,
  flaresReady = 0,
  flaresMax = 0,
  rwrLevel = "none",
  aimHud = null,
  weapon = null,
  radarContacts = null,
  targets = null,
  radarCoast = null,
  navWaypoint = null,
  checkpoint = null,
  antidrone = null,
  attack = null,
  targetPractice = null,
  clockHour,
  clockPhase,
  edgeWarn,
  obstacle,
  hudOpacity,
  versus = false,
}: Props) {
  if (!telemetry || paused) return null;

  const hdg = ((telemetry.headingDeg % 360) + 360) % 360;
  const hdgStr = hdg.toFixed(0).padStart(3, "0");
  const pitch = telemetry.pitchDeg.toFixed(0);

  const cpLive =
    checkpoint &&
    (checkpoint.status === "RUN" || checkpoint.status === "IDLE") &&
    checkpoint.active;
  const adLive =
    antidrone &&
    (antidrone.status === "RUN" || antidrone.status === "IDLE") &&
    antidrone.active;
  const atLive =
    attack &&
    (attack.status === "RUN" || attack.status === "IDLE") &&
    attack.active;
  const tpLive =
    targetPractice &&
    (targetPractice.status === "RUN" || targetPractice.status === "IDLE") &&
    targetPractice.active;

  const missionMode = !!(cpLive || adLive || atLive || tpLive);
  const showPilot = view === Cam.CHASE || view === Cam.COCKPIT;

  const cpTargets: RadarTarget[] =
    cpLive && checkpoint.next
      ? [
          {
            x: checkpoint.next.x,
            y: checkpoint.next.y,
            z: checkpoint.next.z,
            primary: true,
          },
        ]
      : [];

  const cockpit = view === Cam.COCKPIT;
  const armCard = !!weapon && !cpLive;
  const hudOp = clamp(hudOpacity ?? 100, 40, 100) / 100;
  const hasTop = !!(cpLive || adLive || atLive || tpLive);
  const alert = pickHudAlert(telemetry.altWarn, rwrLevel, obstacle, edgeWarn);
  const kill = atLive
    ? { mode: "at", count: attack.destroyed, label: "ALVO DESTRUÍDO" }
    : adLive
      ? { mode: "ad", count: antidrone.kills, label: "DRONE ABATIDO" }
      : tpLive
        ? { mode: "tp", count: targetPractice.kills, label: "ALVO ATINGIDO" }
        : null;

  return (
    <div
      className={`fhud${missionMode ? " fhud--mission" : ""}${
        adLive ? " fhud--ad" : ""
      }${cockpit ? " fhud--cockpit" : ""}${versus ? " fhud--versus" : ""}`}
      style={{ "--hud-op": String(hudOp) } as CSSProperties}
      aria-hidden
    >
      {cockpit ? (
        <CockpitOverlay
          telemetry={telemetry}
          aircraftLabel={aircraftLabel(aircraft)}
        />
      ) : null}

      {/* Zona do topo: objetivo + tempo (+ sequência no Anti-drone). */}
      {hasTop ? (
        <div className="fhud__top">
          {cpLive ? <CheckpointStrip cp={checkpoint} course={checkpointCourse} /> : null}
          {adLive ? <AntidroneStrip ad={antidrone} /> : null}
          {atLive ? <AttackStrip at={attack} /> : null}
          {tpLive ? <TargetPracticeStrip tp={targetPractice} /> : null}

          {cpLive && checkpoint.timeLimit > 0 ? (
            <TimeChip timeLeft={checkpoint.timeLeft} timeLimit={checkpoint.timeLimit} />
          ) : null}
          {atLive && attack.timeLimit > 0 ? (
            <TimeChip timeLeft={attack.timeLeft} timeLimit={attack.timeLimit} />
          ) : null}
          {tpLive && targetPractice.timeLimit > 0 ? (
            <TimeChip
              timeLeft={targetPractice.timeLeft}
              timeLimit={targetPractice.timeLimit}
            />
          ) : null}
          {adLive ? (
            <AntidroneStack ad={antidrone} missilesReady={missilesReady ?? 0} />
          ) : null}
        </div>
      ) : null}

      {/* Relógio do dia só no voo livre — numa missão é ruído. */}
      {!missionMode && !versus && clockHour != null && clockPhase ? (
        <div className={`fhud__tod fhud__tod--${clockPhase}`}>
          <span className="fhud__tod-clock">{formatGameClock(clockHour)}</span>
          <span className="fhud__tod-phase">{PHASE_LABEL[clockPhase]}</span>
        </div>
      ) : null}

      <div className="fhud__waterline" />
      {targets ? <TargetMarkers targets={targets} /> : null}
      {aimHud ? (
        <AimOverlay
          aim={aimHud}
          view={view}
          missilesReady={missilesReady ?? 0}
          vspeed={telemetry.vspeed}
          afterburner={telemetry.afterburner}
          weapon={weapon}
        />
      ) : null}

      <SpeedTape
        airspeed={telemetry.airspeed}
        gForce={telemetry.gForce}
        afterburner={telemetry.afterburner}
        slim={missionMode && view !== Cam.COCKPIT}
      />
      <AltTape
        altitude={telemetry.altitude}
        radarHeight={telemetry.radarHeight}
        vspeed={telemetry.vspeed}
        altWarn={telemetry.altWarn}
        slim={missionMode && view !== Cam.COCKPIT}
      />

      {!missionMode ? (
        <div className="fhud__hdg">
          RUMO {hdgStr}°
          <span className="fhud__pitch"> ARF {Number(pitch) > 0 ? "+" : ""}{pitch}°</span>
        </div>
      ) : null}

      {/* A câmera já aparece no crachá do piloto; sozinha só na traseira. */}
      {!showPilot ? (
        <div className={`fhud__cam${missionMode ? " fhud__cam--mission" : ""}`}>
          {inspecting ? "INSPEÇÃO" : `CÂMERA ${CAM_LABEL[view]}`}
        </div>
      ) : null}

      {!missionMode && !versus && place ? (
        <div className="fhud__place">
          <span className="fhud__place-kind">{PLACE_KIND_LABEL[place.kind] ?? place.kind}</span>
          {placeLabel(place.name)}
        </div>
      ) : null}

      {!missionMode && missilesReady != null && !aimHud && !armCard ? (
        <div className="fhud__msl">
          MÍSSEIS {missilesReady}/{missilesMax}
        </div>
      ) : null}
      {flaresMax > 0 && !armCard ? (
        <FlareChip ready={flaresReady} max={flaresMax} />
      ) : null}

      {/* Faixa de alertas acima da mira: só o mais urgente. */}
      {alert ? (
        <div className="fhud__alerts" key={alert.key}>
          <div
            className={alert.cls}
            style={alert.opacity != null ? { opacity: alert.opacity } : undefined}
          >
            {alert.text}
          </div>
        </div>
      ) : null}
      {alert?.crit ? <div className="fhud__vignette" /> : null}

      {kill ? (
        <HudKillConfirm key={kill.mode} count={kill.count} label={kill.label} />
      ) : null}

      {jet && cpLive ? (
        <MissionRadar
          jet={jet}
          targets={cpTargets}
          range={RADAR_RANGE_CP}
          soundOn={soundOn}
        />
      ) : null}
      {jet && tpLive ? (
        <MissionRadar
          jet={jet}
          targets={targetPractice.targets
            .filter((t) => t.alive)
            .map((t) => ({ x: t.x, y: t.y, z: t.z, primary: true }))}
          range={RADAR_RANGE_TP}
          soundOn={soundOn}
        />
      ) : null}
      {jet && atLive && attack ? (
        <MissionRadar
          jet={jet}
          targets={attackRadarTargets(attack, jet)}
          range={RADAR_RANGE_AT}
          soundOn={soundOn}
        />
      ) : null}
      {jet && adLive && antidrone ? (
        <MissionRadar
          jet={jet}
          targets={antidroneRadarTargets(antidrone)}
          range={RADAR_RANGE_AD}
          soundOn={soundOn}
          base={antidrone.base}
        />
      ) : null}
      {jet && !missionMode ? (
        <MissionRadar
          jet={jet}
          targets={radarContacts ?? []}
          range={RADAR_RANGE_FREE}
          soundOn={soundOn}
          navWaypoint={navWaypoint}
          showTerrain
          coast={radarCoast ?? RADAR_COAST}
          install={radarCoast ? [] : RADAR_INSTALL}
        />
      ) : null}
      {armCard && weapon ? (
        <WeaponBox
          w={weapon}
          missiles={missilesReady ?? 0}
          missilesMax={missilesMax}
          missileRearm={missileRearm}
          low={!!(adLive || atLive)}
          flaresReady={flaresReady}
          flaresMax={flaresMax}
        />
      ) : null}

      {showPilot ? (
        <PilotBadge
          callsign={callsign}
          aircraft={aircraft}
          avatarId={avatarId}
          view={view}
          inspecting={inspecting}
          antidrone={adLive ? antidrone : null}
        />
      ) : null}
    </div>
  );
}
