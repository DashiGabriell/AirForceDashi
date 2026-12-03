import type { KillWeapon, NetCombatHud, NetKillFeedEntry } from "@afd/game-render";

const TEAM_NAME = ["BLUE", "RED"] as const;

function clock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function teamClass(team: number | null): string {
  if (team === 0) return " kill-feed__name--blue";
  if (team === 1) return " kill-feed__name--red";
  return "";
}

const WEAPON_LABEL: Record<KillWeapon, string> = {
  missile: "míssil",
  gun: "canhão",
  crash: "queda",
};

/** Weapon silhouette, nose to the right (killer → victim). */
function WeaponIcon({ weapon }: { weapon: KillWeapon }) {
  if (weapon === "missile") {
    return (
      <svg className="kill-feed__icon" viewBox="0 0 48 16" aria-hidden="true">
        <path d="M5 6.4h28l8 1.6-8 1.6H5z" />
        <path d="M5 6.4 1 2h5l4 4.4zM5 9.6 1 14h5l4-4.4z" />
        <path d="M24 6.4l3-3h3l-2 3zM24 9.6l3 3h3l-2-3z" />
        <path className="kill-feed__flame" d="M5 7.1 0 8l5 .9z" />
      </svg>
    );
  }
  if (weapon === "gun") {
    return (
      <svg className="kill-feed__icon" viewBox="0 0 48 16" aria-hidden="true">
        <path d="M2 4h9l2 2v4l-2 2H2z" />
        <path d="M13 5.2h13v1.4H13zM13 7.3h14v1.4H13zM13 9.4h13v1.4H13z" />
        <path d="M27 5h1.6v6H27z" />
        <path className="kill-feed__tracer" d="M31 7.4h5v1.2h-5zM38 6.2h4v1h-4zM38 9h3v1h-3zM44 7.5h4v1h-4z" />
      </svg>
    );
  }
  return (
    <svg className="kill-feed__icon kill-feed__icon--crash" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0l1.6 4.6L14 2.4l-2.2 4.2L16 8l-4.2 1.4L14 13.6l-4.4-2.2L8 16l-1.6-4.6L2 13.6l2.2-4.2L0 8l4.2-1.4L2 2.4l4.4 2.2z" />
    </svg>
  );
}

/** One kill-feed row, CS style: KILLER [weapon] VICTIM. Animated by CSS. */
function KillFeedRow({ f }: { f: NetKillFeedEntry }) {
  const cls = ["kill-feed__row"];
  if (f.mine) cls.push("is-mine");
  if (f.died) cls.push("is-died");
  if (f.leaving) cls.push("is-leaving");
  return (
    <li className={cls.join(" ")}>
      <span className="kill-feed__inner">
        {f.killer !== null ? (
          <span className={`kill-feed__name${teamClass(f.killerTeam)}`}>{f.killer}</span>
        ) : null}
        <span className="kill-feed__weapon" title={WEAPON_LABEL[f.weapon]}>
          <WeaponIcon weapon={f.weapon} />
          <span className="kill-feed__sr">{WEAPON_LABEL[f.weapon]}</span>
        </span>
        <span className={`kill-feed__name${teamClass(f.victimTeam)}`}>{f.victim}</span>
      </span>
    </li>
  );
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
        <ul className="kill-feed">
          {hud.feed.map((f) => (
            <KillFeedRow key={f.id} f={f} />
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
