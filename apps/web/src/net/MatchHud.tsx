import type { NetCombatHud } from "@afd/game-render";

const TEAM_NAME = ["BLUE", "RED"] as const;

function clock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** TvT overlay: score and clock, own health, kill feed, shot-down screen. */
export function MatchHud({ hud }: { hud: NetCombatHud }) {
  const mine = hud.myTeam === 1 ? 1 : 0;
  const theirs = mine === 0 ? 1 : 0;
  const hp = Math.round(hud.health * 100);
  return (
    <>
      <div className="match-hud" aria-live="polite">
        <span
          className={`match-hud__team match-hud__team--${mine === 0 ? "blue" : "red"}`}
        >
          {TEAM_NAME[mine]} {hud.score[mine]}
        </span>
        <span className="match-hud__clock">{clock(hud.timeLeft)}</span>
        <span
          className={`match-hud__team match-hud__team--${theirs === 0 ? "blue" : "red"}`}
        >
          {hud.score[theirs]} {TEAM_NAME[theirs]}
        </span>
      </div>
      <div className="match-hud__self">
        <span className={`match-hud__hp${hp <= 50 ? " is-low" : ""}`}>
          <span className="match-hud__hp-bar" style={{ width: `${hp}%` }} />
          <span className="match-hud__hp-text">CASCO {hp}%</span>
        </span>
        <span>
          K {hud.kills} · D {hud.deaths}
        </span>
        {hud.protectedNow ? (
          <span className="match-hud__shield">PROTEGIDO</span>
        ) : null}
      </div>
      {hud.feed.length ? (
        <ul className="match-hud__feed">
          {hud.feed.map((f, i) => (
            <li
              key={`${i}-${f.victim}`}
              className={f.mine ? "is-mine" : undefined}
            >
              {f.killer} ✕ {f.victim}
            </li>
          ))}
        </ul>
      ) : null}
      {hud.dead ? (
        <div className="match-hud__down">
          <p className="match-hud__down-title">ABATIDO</p>
          {hud.killedBy ? <p>por {hud.killedBy}</p> : null}
          <p>Retorno em {Math.max(0, Math.ceil(hud.respawn))} s</p>
        </div>
      ) : null}
    </>
  );
}
