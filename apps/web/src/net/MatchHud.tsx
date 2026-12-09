import { useEffect, useRef, useState } from "react";
import { aircraftLabel, avatarPublicPath, gunById, weaponById } from "@afd/game-core";
import type { Aircraft } from "@afd/shared-types";
import type { KillcamHud, KillWeapon, NetCombatHud, NetKillFeedEntry } from "@afd/game-render";
import type { BotSkill } from "@afd/net-protocol";
import { HudKillConfirm } from "../HudKillConfirm";
import { FramedAvatar } from "../FramedAvatar";
import { frameLook } from "../api/publishedCosmetics";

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

/** Flash vermelho ao levar dano (ms). */
const HURT_MS = 520;
/** Casco abaixo disso: bordas vermelhas fixas. */
const LOW_HP = 30;

/** TvT overlay: score and clock, own health, kill feed, shot-down screen. */
export function MatchHud({
  hud,
  onSkipKillcam,
}: {
  hud: NetCombatHud;
  onSkipKillcam?: () => void;
}) {
  const mine = hud.myTeam === 1 ? 1 : 0;
  const theirs = mine === 0 ? 1 : 0;
  const hp = Math.round(clamp01(hud.health) * 100);

  // Dano: compara com o casco anterior (o pai re-renderiza a cada quadro).
  const prevHealth = useRef(hud.health);
  const [hurtAt, setHurtAt] = useState(-Infinity);
  useEffect(() => {
    if (hud.health < prevHealth.current - 0.001 && !hud.dead) setHurtAt(performance.now());
    prevHealth.current = hud.health;
  }, [hud.health, hud.dead]);
  const hurt = performance.now() - hurtAt < HURT_MS;

  // Tempo total do retorno = maior valor visto desde que caiu (anel).
  const respawnMax = useRef(0);
  respawnMax.current = hud.dead ? Math.max(respawnMax.current, hud.respawn) : 0;
  const respawnLeft = Math.max(0, Math.ceil(hud.respawn));
  const respawnFrac =
    respawnMax.current > 0 ? clamp01(1 - hud.respawn / respawnMax.current) : 0;

  const myKill = hud.feed.find((f) => f.mine && !f.died) ?? null;
  const myDeath = hud.feed.find((f) => f.died) ?? null;

  return (
    <>
      <div className="match-hud" aria-live="polite">
        <TeamScore team={mine} score={hud.score[mine]} mine />
        <span className="match-hud__clock">{clock(hud.timeLeft)}</span>
        <TeamScore team={theirs} score={hud.score[theirs]} />
      </div>

      {hud.killcam ? null : (
        <div className={`match-hud__self${hp <= LOW_HP ? " is-low" : ""}`}>
          <div className="match-hud__self-head">
            <span>CASCO</span>
            <strong>{hp}%</strong>
          </div>
          <span className={`match-hud__hp${hp <= 50 ? " is-low" : ""}`}>
            <span className="match-hud__hp-bar" style={{ width: `${hp}%` }} />
          </span>
          <div className="match-hud__kd">
            <span>
              ABATES <b>{hud.kills}</b>
            </span>
            <span>
              QUEDAS <b>{hud.deaths}</b>
            </span>
            {hud.protectedNow ? <span className="match-hud__shield">PROTEGIDO</span> : null}
          </div>
        </div>
      )}

      {hurt ? <div className="match-hud__hurt" key={hurtAt} /> : null}
      {!hud.dead && hp <= LOW_HP ? <div className="match-hud__lowhp" /> : null}

      <HudKillConfirm
        count={hud.kills}
        label="INIMIGO ABATIDO"
        detail={myKill ? myKill.victim : null}
      />

      {hud.feed.length ? (
        <ul className="kill-feed">
          {hud.feed.map((f) => (
            <KillFeedRow key={f.id} f={f} />
          ))}
        </ul>
      ) : null}

      {hud.dead && hud.killcam ? (
        <KillcamOverlay
          cam={hud.killcam}
          respawnLeft={respawnLeft}
          {...(onSkipKillcam ? { onSkip: onSkipKillcam } : {})}
        />
      ) : null}

      {hud.dead && !hud.killcam ? (
        <>
          <div className="match-hud__veil" />
          <div className="match-hud__down match-hud__down--dead">
            <p className="match-hud__down-kicker">VOCÊ FOI</p>
            <p className="match-hud__down-title">ABATIDO</p>
            {hud.killedBy ? (
              <p className="match-hud__down-by">
                por <b>{hud.killedBy}</b>
                {myDeath ? (
                  <span className="match-hud__down-weapon">
                    <WeaponIcon weapon={myDeath.weapon} />
                    {WEAPON_LABEL[myDeath.weapon]}
                  </span>
                ) : null}
              </p>
            ) : (
              <p className="match-hud__down-by">queda</p>
            )}
            <div className="match-hud__respawn" aria-label={`Retorno em ${respawnLeft} segundos`}>
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <circle cx="32" cy="32" r="28" className="match-hud__respawn-track" />
                <circle
                  cx="32"
                  cy="32"
                  r="28"
                  className="match-hud__respawn-fill"
                  pathLength={100}
                  strokeDasharray={`${(respawnFrac * 100).toFixed(1)} 100`}
                  transform="rotate(-90 32 32)"
                />
              </svg>
              <span>{respawnLeft}</span>
            </div>
            <p className="match-hud__down-hint">RETORNO EM {respawnLeft} s</p>
          </div>
        </>
      ) : null}
    </>
  );
}

const BOT_SKILL_LABEL: Record<BotSkill, string> = {
  easy: "FÁCIL",
  normal: "NORMAL",
  hard: "DIFÍCIL",
};

/** Full name of the weapon that got us ("gun:m61a2" → "M61A2 Vulcan"). */
function weaponName(id: string, weapon: KillWeapon): string {
  if (id.startsWith("gun:")) return gunById(id.slice(4))?.label ?? WEAPON_LABEL.gun;
  return weaponById(id)?.label ?? WEAPON_LABEL[weapon];
}

/** Replay of our death: cinematic bars, who and how, and a skip (Espaço). */
function KillcamOverlay({
  cam,
  respawnLeft,
  onSkip,
}: {
  cam: KillcamHud;
  respawnLeft: number;
  onSkip?: () => void;
}) {
  useEffect(() => {
    if (!onSkip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      e.preventDefault();
      onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  const team = cam.killerTeam === 1 ? "red" : cam.killerTeam === 0 ? "blue" : "none";
  const pilot = cam.pilot;
  const dist =
    cam.distance >= 1000
      ? `${(cam.distance / 1000).toFixed(1).replace(".", ",")} km`
      : `${Math.round(cam.distance)} m`;
  return (
    <div className="killcam" aria-live="polite">
      <div className="killcam__bar killcam__bar--top" />
      <div className="killcam__bar killcam__bar--bottom" />
      {cam.impact ? <div className="killcam__flash" aria-hidden="true" /> : null}
      <div className="killcam__tag">
        <span className="killcam__rec" aria-hidden="true" />
        KILLCAM
        {cam.slowmo ? <span className="killcam__slow">CÂMERA LENTA</span> : null}
      </div>
      <div className={`killcam__card killcam__card--${team}`}>
        <p className="killcam__kicker">ABATIDO POR</p>
        <div className="killcam__pilot">
          <FramedAvatar className="killcam__avatar" src={avatarPublicPath(pilot.avatarId)} frame={frameLook(pilot.frameId)} />
          <div className="killcam__who">
            <p className="killcam__killer">{cam.killer}</p>
            <p className="killcam__sub">
              {pilot.bot ? (
                <span className="killcam__rank">BOT · {BOT_SKILL_LABEL[pilot.bot]}</span>
              ) : pilot.level > 0 ? (
                <span className="killcam__rank">NÍVEL {pilot.level}</span>
              ) : null}
              {pilot.aircraft !== null ? (
                <span className="killcam__jet">{aircraftLabel(pilot.aircraft as Aircraft)}</span>
              ) : null}
            </p>
          </div>
        </div>
        <div className="killcam__meta">
          <span className="killcam__weapon">
            <WeaponIcon weapon={cam.weapon} />
            {weaponName(cam.weaponId, cam.weapon)}
          </span>
          {cam.distance > 0 ? <span className="killcam__dist">{dist}</span> : null}
        </div>
        <span className="killcam__progress">
          <span style={{ width: `${(cam.progress * 100).toFixed(1)}%` }} />
        </span>
      </div>
      <div className="killcam__foot">
        <span>RETORNO EM {respawnLeft} s</span>
        {onSkip ? (
          <button type="button" className="killcam__skip" onClick={onSkip}>
            PULAR <kbd>ESPAÇO</kbd>
          </button>
        ) : null}
      </div>
    </div>
  );
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

const TEAM_LABEL = ["AZUL", "VERMELHO"] as const;

function TeamScore({ team, score, mine = false }: { team: number; score: number; mine?: boolean }) {
  const color = team === 0 ? "blue" : "red";
  return (
    <span
      className={`match-hud__side match-hud__side--${color}${mine ? " is-mine" : ""}`}
    >
      <span className="match-hud__side-name">
        {TEAM_LABEL[team === 1 ? 1 : 0]}
        {mine ? <em>SUA EQUIPE</em> : null}
      </span>
      <strong className="match-hud__side-score">{score}</strong>
    </span>
  );
}
