import type { TargetMarker } from "@afd/game-render";

/** Within this altitude difference the target reads as "level" with you. */
const LEVEL_M = 100;

export function formatDist(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** "▲ 800 m" above, "▼ 400 m" below, "≈ nível" when level. */
export function formatAlt(dAlt: number): string {
  if (Math.abs(dAlt) < LEVEL_M) return "≈ nível";
  const n = Math.round(Math.abs(dAlt) / 50) * 50;
  const v = n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1).replace(".", ",")} km`;
  return `${dAlt > 0 ? "▲" : "▼"} ${v}`;
}

function Box({ t }: { t: TargetMarker }) {
  const { x, y } = t;
  if (t.side === "ally") {
    return (
      <g className="tgt tgt--ally">
        <rect x={x - 8} y={y - 8} width={16} height={16} className="tgt__ally-box" />
        <text x={x} y={y + 22} className="tgt__label">
          {t.callsign}
        </text>
      </g>
    );
  }
  const r = t.primary ? 16 : 13;
  const c = 6;
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  return (
    <g className={`tgt tgt--enemy${t.primary ? " tgt--primary" : ""}${t.locked ? " tgt--locked" : ""}`}>
      {corners.map(([sx, sy], i) => (
        <polyline
          key={i}
          points={`${x + sx * r},${y + sy * (r - c)} ${x + sx * r},${y + sy * r} ${x + sx * (r - c)},${y + sy * r}`}
          className="tgt__bracket"
        />
      ))}
      <text x={x} y={y - r - 6} className="tgt__label tgt__label--name">
        {t.callsign}
      </text>
      <text x={x} y={y + r + 13} className="tgt__label">
        {formatDist(t.dist)}
      </text>
      <text x={x} y={y + r + 26} className="tgt__label tgt__label--alt">
        {formatAlt(t.dAlt)}
      </text>
    </g>
  );
}

function EdgeArrow({ t }: { t: TargetMarker }) {
  const s = t.primary ? 14 : 9;
  const cos = Math.cos(t.angle);
  const sin = Math.sin(t.angle);
  // Triangle pointing along `angle`, tip on the marker point.
  const pt = (along: number, side: number) =>
    `${t.x + cos * along - sin * side},${t.y + sin * along + cos * side}`;
  const points = `${pt(0, 0)} ${pt(-s * 1.6, s)} ${pt(-s * 1.6, -s)}`;
  // Readout sits inward, toward the screen centre.
  const tx = t.x - cos * (s * 1.6 + 30);
  const ty = t.y - sin * (s * 1.6 + 18);
  return (
    <g className={`tgt tgt--enemy tgt--edge${t.primary ? " tgt--primary" : ""}${t.locked ? " tgt--locked" : ""}`}>
      <polygon points={points} className="tgt__arrow" />
      {t.primary ? (
        <>
          <text x={tx} y={ty - 6} className="tgt__label">
            {formatDist(t.dist)}
          </text>
          <text x={tx} y={ty + 8} className="tgt__label tgt__label--alt">
            {formatAlt(t.dAlt)}
          </text>
        </>
      ) : null}
    </g>
  );
}

/** TvT: boxes on jets in view, edge arrows toward enemies out of view. */
export function TargetMarkers({ targets }: { targets: TargetMarker[] }) {
  if (!targets.length) return null;
  return (
    <svg className="tgt-layer" aria-hidden>
      {targets.map((t) =>
        t.on ? <Box key={t.id} t={t} /> : t.side === "enemy" ? <EdgeArrow key={t.id} t={t} /> : null,
      )}
    </svg>
  );
}
