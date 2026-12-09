import { useEffect, useRef, useState } from "react";
import { FramedAvatar } from "../FramedAvatar";
import type { FrameLook } from "../api/publishedCosmetics";
import type { MatchPlayerResult, MatchResult, MatchReward } from "@afd/net-protocol";

const TEAM_NAME = ["BLUE", "RED"] as const;
const TEAM_KEY = ["blue", "red"] as const;

const REASON: Record<MatchResult["reason"], string> = {
  kills: "Limite de abates",
  time: "Tempo esgotado",
  forfeit: "Time adversário saiu",
};

/**
 * Longest the server can take to hear back from the economy (4 tries of 8 s
 * plus 20 s of waits, rewards.ts) with some slack: past this, stop waiting.
 */
const REWARD_WAIT_MS = 70_000;

/** How long the server holds the result screen before the lobby (room.ts). */
export const END_SCREEN_SEC = 8;

/** Counts from 0 to `target` after `delayMs` (ease-out). Jumps straight there with reduced motion. */
function useCountUp(target: number, delayMs: number, durMs = 900): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delayMs;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / durMs));
      setV(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delayMs, durMs]);
  return v;
}

function clock(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** Best pilot: most kills, then fewest deaths. None when nobody scored. */
function mvpOf(players: MatchPlayerResult[]): string | null {
  let best: MatchPlayerResult | null = null;
  for (const p of players) {
    if (p.kills <= 0) continue;
    if (!best || p.kills > best.kills || (p.kills === best.kills && p.deaths < best.deaths)) {
      best = p;
    }
  }
  return best?.id ?? null;
}

function ScoreDigit({ value, delayMs }: { value: number; delayMs: number }) {
  return <span className="mres__score-num">{useCountUp(value, delayMs, 700)}</span>;
}

function RewardTile({
  kind,
  value,
  delayMs,
}: {
  kind: "cr" | "xp" | "penalty";
  value: number;
  delayMs: number;
}) {
  const n = useCountUp(value, delayMs, 1100);
  const label = kind === "xp" ? "Experiência" : kind === "cr" ? "Créditos" : "Penalidade";
  return (
    <div className={`mres__reward mres__reward--${kind}`} style={{ animationDelay: `${delayMs - 250}ms` }}>
      <span className="mres__reward-icon" aria-hidden="true">
        {kind === "xp" ? (
          <svg viewBox="0 0 24 24">
            <path d="M12 2 4 7v5l8-5 8 5V7z" />
            <path d="M12 10 4 15v5l8-5 8 5v-5z" opacity="0.6" />
          </svg>
        ) : (
          <img src="/ui/currency/icon_cr.png" alt="" />
        )}
      </span>
      <span className="mres__reward-body">
        <span className="mres__reward-value">
          {kind === "penalty" ? "−" : "+"}
          {n.toLocaleString("pt-BR")}
          <small>{kind === "xp" ? " XP" : " CR"}</small>
        </span>
        <span className="mres__reward-label">{label}</span>
      </span>
    </div>
  );
}

function TeamRoster({
  team,
  players,
  selfId,
  mvpId,
  avatarOf,
  frameOf,
  won,
  baseDelay,
}: {
  team: 0 | 1;
  players: MatchPlayerResult[];
  selfId: string;
  mvpId: string | null;
  avatarOf: (id: string) => string;
  /** Moldura do retrato (null = sem). */
  frameOf?: (id: string) => FrameLook | null;
  won: boolean;
  baseDelay: number;
}) {
  const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  return (
    <section className={`mres__roster mres__roster--${TEAM_KEY[team]}${won ? " is-winner" : ""}`}>
      <header className="mres__roster-head">
        <span className="mres__roster-name">{TEAM_NAME[team]}</span>
        <span className="mres__roster-cols" aria-hidden="true">
          <span>K</span>
          <span>D</span>
        </span>
      </header>
      <ol className="mres__pilots">
        {sorted.length === 0 ? <li className="mres__pilot mres__pilot--empty">Sem pilotos</li> : null}
        {sorted.map((p, i) => {
          const me = p.id === selfId;
          return (
            <li
              key={p.id}
              className={`mres__pilot${me ? " is-me" : ""}${p.abandoned ? " is-gone" : ""}`}
              style={{ animationDelay: `${baseDelay + i * 90}ms` }}
            >
              <FramedAvatar className="mres__avatar" src={avatarOf(p.id)} frame={frameOf?.(p.id)} />
              <span className="mres__pilot-name">
                {p.callsign.toUpperCase()}
                {me ? <span className="mres__tag mres__tag--me">VOCÊ</span> : null}
                {p.id === mvpId ? (
                  <span className="mres__tag mres__tag--mvp" title="Melhor piloto da partida">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z" />
                    </svg>
                    MVP
                  </span>
                ) : null}
                {p.abandoned ? <span className="mres__tag mres__tag--gone">SAIU</span> : null}
              </span>
              <span className="mres__stat mres__stat--k">{p.kills}</span>
              <span className="mres__stat mres__stat--d">{p.deaths}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * End-of-match debrief: outcome, team score, rewards and both rosters.
 * `flight` shows over the frozen match with a countdown to the lobby;
 * `lobby` is the dismissable last result.
 */
export function MatchResultModal({
  result,
  selfId,
  reward,
  noReward = false,
  avatarOf,
  frameOf,
  mode,
  onClose,
}: {
  result: MatchResult;
  selfId: string;
  /** What the economy paid; shown once it arrives for this match. */
  reward: MatchReward | null;
  /** The server said this match pays nothing: show that instead of waiting. */
  noReward?: boolean;
  avatarOf: (id: string) => string;
  /** Moldura do retrato (null = sem). */
  frameOf?: (id: string) => FrameLook | null;
  mode: "flight" | "lobby";
  onClose?: () => void;
}) {
  const myTeam = result.players.find((p) => p.id === selfId)?.team;
  const outcome =
    result.winner === null ? "draw" : result.winner === myTeam ? "victory" : "defeat";
  const title = outcome === "draw" ? "EMPATE" : outcome === "victory" ? "VITÓRIA" : "DERROTA";
  const subtitle =
    outcome === "draw"
      ? "Nenhum lado dominou o céu"
      : outcome === "victory"
        ? "Superioridade aérea conquistada"
        : "O inimigo dominou o céu";
  const mvpId = mvpOf(result.players);
  const paid = reward && reward.matchId === result.matchId ? reward : null;
  // Safety net for servers that never answer (older builds, a lost socket).
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    setTimedOut(false);
    if (paid || noReward) return;
    const t = window.setTimeout(() => setTimedOut(true), REWARD_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [result.matchId, paid, noReward]);
  const unavailable = !paid && (noReward || timedOut);

  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (mode !== "lobby" || !onClose) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, onClose]);

  return (
    <div className={`mres mres--${outcome} mres--${mode}`} role="dialog" aria-modal="true" aria-labelledby="mres-title">
      <div className="mres__backdrop" aria-hidden="true" />
      <div className="mres__card">
        <div className="mres__art" aria-hidden="true" />
        <div className="mres__glow" aria-hidden="true" />
        <div className="mres__grid" aria-hidden="true" />
        <div className="mres__body">

        <header className="mres__head">
          <p className="mres__kicker">
            <span className="mres__kicker-line" />
            Relatório de missão · Arena TvT
            <span className="mres__kicker-line" />
          </p>
          <h2 id="mres-title" className="mres__title" data-text={title}>
            {title}
          </h2>
          <p className="mres__subtitle">{subtitle}</p>
        </header>

        <div className="mres__score">
          {([0, 1] as const).map((t) => (
            <div
              key={t}
              className={`mres__team mres__team--${TEAM_KEY[t]}${result.winner === t ? " is-winner" : ""}${myTeam === t ? " is-mine" : ""}`}
            >
              <span className="mres__team-name">
                {TEAM_NAME[t]}
                {myTeam === t ? <small>seu time</small> : null}
              </span>
              <ScoreDigit value={result.score[t]} delayMs={650} />
            </div>
          ))}
          <span className="mres__vs" aria-hidden="true">
            VS
          </span>
        </div>

        <p className="mres__meta">
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z" />
            </svg>
            {clock(result.durationSec)}
          </span>
          <span className="mres__meta-dot" />
          <span>{REASON[result.reason]}</span>
        </p>

        <div className="mres__rewards" data-match-reward={paid ? "" : undefined}>
          {paid ? (
            paid.penalty > 0 ? (
              <RewardTile kind="penalty" value={paid.penalty} delayMs={900} />
            ) : (
              <>
                <RewardTile kind="xp" value={paid.xp} delayMs={1050} />
              </>
            )
          ) : unavailable ? (
            <div className="mres__reward mres__reward--pending" role="status">
              Sem recompensa nesta partida
            </div>
          ) : (
            <div className="mres__reward mres__reward--pending">
              <span className="mres__spinner" aria-hidden="true" />
              Calculando recompensas…
            </div>
          )}
        </div>

        <div className="mres__rosters">
          {([0, 1] as const).map((t) => (
            <TeamRoster
              key={t}
              team={t}
              players={result.players.filter((p) => p.team === t)}
              selfId={selfId}
              mvpId={mvpId}
              avatarOf={avatarOf}
              {...(frameOf ? { frameOf } : {})}
              won={result.winner === t}
              baseDelay={1150 + t * 120}
            />
          ))}
        </div>

        <footer className="mres__foot">
          {mode === "lobby" ? (
            <button ref={closeRef} type="button" className="mres__btn" data-sfx="select" onClick={onClose}>
              Continuar
            </button>
          ) : (
            <div className="mres__return" role="status">
              <span>Retornando ao lobby</span>
              <span className="mres__return-bar">
                <span style={{ animationDuration: `${END_SCREEN_SEC}s` }} />
              </span>
            </div>
          )}
        </footer>
        </div>
      </div>
    </div>
  );
}
