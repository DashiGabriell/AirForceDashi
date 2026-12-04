import type { JetTelemetry } from "@afd/game-core";

/** Base do vidro (fração da tela): abaixo disso é o painel. Igual ao --glass do CSS. */
export const COCKPIT_GLASS_FRAC = 0.63;

interface Props {
  telemetry: JetTelemetry;
  aircraftLabel: string;
}

/** Mesma conversão do HUD (FlightHud): Mach ≈ IAS/629. */
const SPD_TO_MACH = 629;
/** Escada do horizonte: px por grau de arfagem. */
const PX_PER_DEG = 2.4;
/** Faixa de rumo: px por grau e meia-largura visível (graus). */
const HDG_PX = 4;
const HDG_SPAN = 34;

const CARDINAL: Record<number, string> = { 0: "N", 90: "L", 180: "S", 270: "O" };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap360 = (d: number) => ((d % 360) + 360) % 360;

function HeadingStrip({ hdg }: { hdg: number }) {
  const marks: { deg: number; x: number }[] = [];
  const first = Math.ceil((hdg - HDG_SPAN) / 5) * 5;
  for (let d = first; d <= hdg + HDG_SPAN; d += 5) {
    marks.push({ deg: wrap360(d), x: (d - hdg) * HDG_PX });
  }
  return (
    <div className="ckp__hdg">
      <div className="ckp__hdg-rail">
        {marks.map((m) => {
          const major = m.deg % 30 === 0;
          const label = CARDINAL[m.deg] ?? (major ? String(m.deg / 10).padStart(2, "0") : null);
          return (
            <span
              key={m.deg}
              className={`ckp__hdg-tick${major ? " is-major" : ""}${CARDINAL[m.deg] ? " is-card" : ""}`}
              style={{ transform: `translateX(${m.x}px)` }}
            >
              {label ? <b>{label}</b> : null}
            </span>
          );
        })}
      </div>
      <span className="ckp__hdg-box">{String(Math.round(hdg) % 360).padStart(3, "0")}°</span>
    </div>
  );
}

function Attitude({ pitch, roll }: { pitch: number; roll: number }) {
  const shift = clamp(pitch, -40, 40) * PX_PER_DEG;
  const rungs = [-30, -20, -10, 10, 20, 30];
  return (
    <div className="ckp__adi">
      <div className="ckp__adi-world" style={{ transform: `rotate(${-roll}deg)` }}>
        <div className="ckp__adi-pitch" style={{ transform: `translateY(${shift}px)` }}>
          <div className="ckp__adi-sky" />
          <div className="ckp__adi-ground" />
          <div className="ckp__adi-horizon" />
          {rungs.map((r) => (
            <div
              key={r}
              className={`ckp__adi-rung${r < 0 ? " is-neg" : ""}`}
              style={{ top: `calc(50% - ${r * PX_PER_DEG}px)` }}
            >
              <i>{Math.abs(r)}</i>
              <i>{Math.abs(r)}</i>
            </div>
          ))}
        </div>
      </div>
      {/* escala de rolagem fixa + ponteiro que gira com a asa */}
      <svg className="ckp__adi-scale" viewBox="-60 -60 120 120" aria-hidden>
        {[-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map((a) => {
          const r1 = 52;
          const r2 = a % 30 === 0 ? 45 : 48;
          const t = ((a - 90) * Math.PI) / 180;
          return (
            <line
              key={a}
              x1={Math.cos(t) * r1}
              y1={Math.sin(t) * r1}
              x2={Math.cos(t) * r2}
              y2={Math.sin(t) * r2}
            />
          );
        })}
        <path
          className="ckp__adi-pointer"
          d="M0 -44 L-4 -37 L4 -37 Z"
          transform={`rotate(${clamp(-roll, -70, 70)})`}
        />
      </svg>
      {/* referência do avião (fixa) */}
      <div className="ckp__adi-ref">
        <span />
        <i />
        <span />
      </div>
    </div>
  );
}

/**
 * Cabine de vidro para Cam.COCKPIT: moldura do canopy, guarda-sol com o
 * combinador do HUD e painel com 3 telas (motor/voo, atitude+rumo, altitude).
 */
export function CockpitOverlay({ telemetry, aircraftLabel }: Props) {
  const spd = Math.round(telemetry.airspeed);
  const mach = clamp(telemetry.airspeed / SPD_TO_MACH, 0, 2.5);
  const alt = Math.round(telemetry.altitude);
  const radar = Math.round(telemetry.radarHeight);
  const vs = telemetry.vspeed;
  const g = telemetry.gForce;
  const ab = telemetry.afterburner;
  const brake = telemetry.airbrake;
  const thr = clamp(telemetry.speedNorm, 0, 1);
  const hdg = wrap360(telemetry.headingDeg);
  const warn = telemetry.altWarn;
  const gPct = clamp((g + 1) / 10, 0, 1);
  const vsPct = clamp(vs / 120, -1, 1);

  return (
    <div className="ckp" aria-hidden>
      {/* —— canopy —— */}
      <div className="ckp__glass" />
      <div className="ckp__bow" />
      <div className="ckp__pillar ckp__pillar--l" />
      <div className="ckp__pillar ckp__pillar--r" />

      {/* —— guarda-sol + combinador do HUD —— */}
      <div className="ckp__combiner" />
      <div className="ckp__shield">
        <span className="ckp__shield-edge" />
      </div>

      {/* —— painel —— */}
      <div className="ckp__dash">
        <div className="ckp__side ckp__side--l" />
        <div className="ckp__side ckp__side--r" />

        <div className="ckp__pcd">
          {/* MFD esquerda: motor e velocidade */}
          <section className="ckp__mfd">
            <header className="ckp__mfd-head">
              <span>FLT · ENG</span>
              <span className={`ckp__chip${ab ? " is-hot" : ""}`}>{ab ? "AB" : "MIL"}</span>
            </header>
            <div className="ckp__mfd-body ckp__mfd-body--split">
              <div className="ckp__thr">
                <span className="ckp__thr-bar">
                  <i style={{ height: `${thr * 100}%` }} className={ab ? "is-hot" : ""} />
                </span>
                <span className="ckp__k">THR</span>
              </div>
              <div className="ckp__readout">
                <span className="ckp__k">IAS · KT</span>
                <span className="ckp__big">{String(spd).padStart(3, "0")}</span>
                <span className="ckp__row">
                  <span className="ckp__k">MACH</span>
                  <b>{mach.toFixed(2)}</b>
                </span>
                <span className="ckp__row">
                  <span className="ckp__k">G</span>
                  <b className={g > 7 ? "is-warn" : ""}>{g.toFixed(1)}</b>
                </span>
              </div>
            </div>
            <footer className="ckp__mfd-foot">
              <span className={`ckp__flag${brake ? " is-on" : ""}`}>SPD BRK</span>
              <span className={`ckp__flag${ab ? " is-on is-hot" : ""}`}>REHEAT</span>
            </footer>
          </section>

          {/* MFD central: atitude e rumo */}
          <section className="ckp__mfd ckp__mfd--center">
            <header className="ckp__mfd-head">
              <span>ADI</span>
              <span className="ckp__dim">
                P {telemetry.pitchDeg >= 0 ? "+" : "−"}
                {Math.abs(telemetry.pitchDeg).toFixed(0)}° · R {Math.abs(telemetry.rollDeg).toFixed(0)}°
              </span>
            </header>
            <div className="ckp__mfd-body ckp__mfd-body--adi">
              <Attitude pitch={telemetry.pitchDeg} roll={telemetry.rollDeg} />
            </div>
            <HeadingStrip hdg={hdg} />
          </section>

          {/* MFD direita: altitude */}
          <section className="ckp__mfd">
            <header className="ckp__mfd-head">
              <span>ALT · NAV</span>
              <span className={`ckp__chip${warn !== "none" ? " is-hot is-blink" : " is-ok"}`}>
                {warn === "pullup" ? "PULL UP" : warn !== "none" ? "LOW ALT" : "TERR OK"}
              </span>
            </header>
            <div className="ckp__mfd-body ckp__mfd-body--split">
              <div className="ckp__readout">
                <span className="ckp__k">ALT · M</span>
                <span className="ckp__big">{String(Math.max(0, alt)).padStart(5, "0")}</span>
                <span className="ckp__row">
                  <span className="ckp__k">RDR ALT</span>
                  <b className={warn !== "none" ? "is-warn" : ""}>{Math.max(0, radar)}</b>
                </span>
                <span className="ckp__row">
                  <span className="ckp__k">V/S</span>
                  <b>
                    {vs >= 0 ? "▲" : "▼"} {Math.abs(Math.round(vs))}
                  </b>
                </span>
              </div>
              <div className="ckp__vsi">
                <span className="ckp__vsi-bar">
                  <i
                    style={{
                      height: `${Math.abs(vsPct) * 50}%`,
                      [vsPct >= 0 ? "bottom" : "top"]: "50%",
                    }}
                  />
                </span>
                <span className="ckp__k">V/S</span>
              </div>
            </div>
            <footer className="ckp__mfd-foot">
              <span className="ckp__gbar">
                <span className="ckp__k">G</span>
                <span className="ckp__gbar-track">
                  <i style={{ width: `${gPct * 100}%` }} className={g > 7 ? "is-hot" : ""} />
                </span>
              </span>
            </footer>
          </section>
        </div>

        <div className="ckp__plate">
          <i />
          AF DASHI · {aircraftLabel}
        </div>
      </div>
    </div>
  );
}
