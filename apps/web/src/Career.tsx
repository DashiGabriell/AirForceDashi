import { useEffect, useRef, useState, type ReactNode } from "react";
import { avatarPublicPath, type LocalProgress } from "@afd/game-core";
import { LEVELS_PER_RANK, RANKS, rankLadder, xpProgress, xpToReachLevel } from "@afd/economy";
import {
  CP_LEVEL_COUNT,
  CHECKPOINT_ROUTES,
  CHECKPOINT_ROUTE_IDS,
  checkpointBounds,
  checkpointClearTime,
  checkpointDef,
  parseCheckpointBoardKey,
} from "@afd/shared-types";
import "./daily.css";
import { RankInstagram } from "./RankInstagram";
import {
  claimOperationApi,
  swapOperationApi,
  fetchLeaderboard,
  fetchMe,
  fetchOperations,
  fetchSeason,
  loadErrorMessage,
  startCheckout,
  buyPassWithDcApi,
  ApiError,
  claimSeasonReward,
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type LeaderboardView,
  type PassOffer,
  type Remote,
  type OperationRow,
  type SeasonReward,
  type SeasonSnapshot,
} from "./api/economyClient";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";

type Tab = "ops" | "rank" | "season" | "board" | "events";
type BoardMode = "checkpoint" | "antidrone" | "tvt";

interface Props {
  progress: LocalProgress;
  rank?: string;
  dashiCoins?: number;
  apiToken: string | null;
  /** Logged-in player id, to find our row in the ranking. */
  playerId?: string | null;
  initialTab?: Tab;
  onProgress: (p: LocalProgress) => void;
  onDashiCoins?: (n: number) => void;
  onNavigate: (hub: HubId) => void;
}

const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ["ops", "Operações"],
  ["rank", "Patente"],
  ["season", "Temporada"],
  ["board", "Ranking"],
  ["events", "Eventos"],
];

// ── Utilidades ─────────────────────────────────────────────────────────

/** Re-renders every `ms` with the current time. */
function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** CheckPoint courses, each ranked apart: `lv1`…`lv30` and `metropolitan`. */
const CP_COURSES: ReadonlyArray<readonly [string, string]> = [
  ...Array.from({ length: CP_LEVEL_COUNT }, (_, i) => {
    const d = checkpointDef(i + 1);
    return [`lv${d.level}`, `Nível ${pad(d.level)} · ${d.name}`] as const;
  }),
  ["metropolitan", "Metropolitan · percurso"],
  ...CHECKPOINT_ROUTE_IDS.map(
    (id) => [id, `${CHECKPOINT_ROUTES[id].map === "sao-paulo" ? "São Paulo" : "Pacific"} · ${CHECKPOINT_ROUTES[id].name}`] as const,
  ),
];

/** Time limit of a CheckPoint course, to turn its scores back into clear times. */
function cpTimeLimit(course: string): number | null {
  const ref = parseCheckpointBoardKey(`checkpoint:${course}`);
  return ref ? checkpointBounds(ref).timeLimit : null;
}

/** 83.4 → "1:23.4" */
function fmtClock(sec: number): string {
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths % 600) / 10;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/** "05:12:44" under a day, "2d 11h" beyond. */
function countdown(toMs: number, now: number): string {
  const s = Math.max(0, Math.floor((toMs - now) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${pad(h)}h`;
  return `${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Patentes: uma a cada LEVELS_PER_RANK níveis (mesma curva do servidor). */
const RANK_LADDER = rankLadder();

/** Índice da patente de um nível (0 = Recruta). */
function rankIndex(level: number): number {
  return Math.min(RANKS.length - 1, Math.max(0, Math.floor((level - 1) / LEVELS_PER_RANK)));
}

// ── Peças visuais ──────────────────────────────────────────────────────

function SectionHead({
  kicker,
  title,
  aside,
}: {
  kicker: string;
  title: string;
  aside?: ReactNode;
}) {
  return (
    <header className="car-head">
      <div>
        <p className="car-head__kicker">{kicker}</p>
        <h2 className="car-head__title">{title}</h2>
      </div>
      {aside ? <div className="car-head__aside">{aside}</div> : null}
    </header>
  );
}

const RANK_ICONS = [
  "/icons/ranks/00-recruta.png",
  "/icons/ranks/01-cadete.png",
  "/icons/ranks/02-aspirante.png",
  "/icons/ranks/03-segundo-tenente.png",
  "/icons/ranks/04-primeiro-tenente.png",
  "/icons/ranks/05-capitao.png",
  "/icons/ranks/06-major.png",
  "/icons/ranks/07-tenente-coronel.png",
  "/icons/ranks/08-coronel.png",
  "/icons/ranks/09-brigadeiro.png",
] as const;

/** Rank insignia PNG by tier (0 = Recruta .. 9 = Brigadeiro). */
export function Insignia({ index, className = "" }: { index: number; className?: string }) {
  const i = Math.min(RANK_ICONS.length - 1, Math.max(0, Math.floor(index)));
  return (
    <img
      className={`car-insignia ${className}`}
      src={RANK_ICONS[i]}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

// ── Abas ───────────────────────────────────────────────────────────────

function OpRow({
  op,
  delay,
  onClaim,
  onSwap,
  swapping,
}: {
  op: OperationRow;
  delay: number;
  onClaim: (op: OperationRow) => void;
  onSwap?: ((op: OperationRow) => void) | undefined;
  swapping?: boolean;
}) {
  const pct = Math.min(100, Math.round((op.progress / Math.max(1, op.target)) * 100));
  const state = op.claimed ? "claimed" : op.claimable ? "ready" : "active";
  /** O bônus das semanais é o selo da semana (cosmético), não XP. */
  const seal = op.isBonus && op.kind === "weekly";
  return (
    <li
      className={`car-op car-op--${state}${op.isBonus ? " car-op--bonus" : ""}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className="car-op__status" aria-hidden="true">
        {state === "claimed" ? (
          <svg viewBox="0 0 16 16">
            <path d="m3 8.5 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        ) : state === "ready" ? (
          <svg viewBox="0 0 16 16">
            <path d="M8 1 10 6l5 .4-3.8 3.3 1.2 5L8 12l-4.4 2.7 1.2-5L1 6.4 6 6z" />
          </svg>
        ) : (
          <span className="car-op__ring" style={{ ["--p" as string]: `${pct}%` }} />
        )}
      </span>
      <span className="car-op__body">
        <span className="car-op__title">
          {op.isBonus ? <span className="car-op__bonus">{seal ? "SELO" : "BÔNUS"}</span> : null}
          {op.title}
        </span>
        <span className="car-op__track">
          <span className="car-op__bar">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="car-op__count">
            {fmt(Math.min(op.progress, op.target))}/{fmt(op.target)}
          </span>
        </span>
      </span>
      <span className="car-op__reward">
        {op.rewardXp > 0 ? <span className="car-op__xp">+{fmt(op.rewardXp)} XP</span> : null}
        {seal ? <span className="car-op__seal">Selo da semana</span> : null}
      </span>
      <span className="car-op__action">
        {op.swappable && onSwap ? (
          <button
            type="button"
            className="car-swap"
            data-sfx="select"
            title="Trocar esta semanal (1 troca grátis por dia)"
            aria-label={`Trocar missão: ${op.title}`}
            disabled={swapping}
            onClick={() => onSwap(op)}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path
                d="M2.5 5.5h9l-2.5-2.5M13.5 10.5h-9l2.5 2.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
            </svg>
          </button>
        ) : null}
        {state === "ready" ? (
          <button type="button" className="car-claim" data-sfx="confirm" onClick={() => onClaim(op)}>
            Resgatar
          </button>
        ) : state === "claimed" ? (
          <span className="car-op__done">Resgatado</span>
        ) : (
          <span className="car-op__pct">{pct}%</span>
        )}
      </span>
    </li>
  );
}

function OpsCard({
  kind,
  ops,
  now,
  onClaim,
  onSwap,
  swapping,
}: {
  kind: "daily" | "weekly";
  ops: OperationRow[];
  now: number;
  onClaim: (op: OperationRow) => void;
  onSwap?: ((op: OperationRow) => void) | undefined;
  swapping?: boolean;
}) {
  const resetsAt = ops[0] ? Date.parse(ops[0].resetsAt) : Number.NaN;
  const done = ops.filter((o) => o.complete).length;
  return (
    <section className={`car-card car-ops car-ops--${kind}`}>
      <header className="car-ops__head">
        <div>
          <p className="car-ops__kind">{kind === "daily" ? "Diária" : "Semanais"}</p>
          <p className="car-ops__summary">
            <strong>{done}</strong>/{ops.length} concluídas
          </p>
        </div>
        {Number.isFinite(resetsAt) ? (
          <div className="car-ops__timer" title="Tempo até renovar">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z" />
            </svg>
            <span>Renova em</span>
            <strong>{countdown(resetsAt, now)}</strong>
          </div>
        ) : null}
      </header>
      <div className="car-ops__segments" aria-hidden="true">
        {ops.map((o) => (
          <span key={o.id} className={o.complete ? "is-done" : undefined} />
        ))}
      </div>
      <ul className="car-ops__list">
        {ops.map((op, i) => (
          <OpRow
            key={op.id}
            op={op}
            delay={120 + i * 70}
            onClaim={onClaim}
            onSwap={onSwap}
            swapping={swapping ?? false}
          />
        ))}
        {ops.length === 0 ? <li className="car-empty">Nenhuma operação disponível agora.</li> : null}
      </ul>
    </section>
  );
}

function RankTab({ xp }: { xp: number }) {
  const p = xpProgress(xp);
  const idx = rankIndex(p.level);
  const next = RANK_LADDER[idx + 1] ?? null;
  const pct = Math.min(100, Math.round((p.into / Math.max(1, p.need)) * 100));
  const toNextRank = next ? Math.max(0, xpToReachLevel(next.level) - xp) : 0;
  const ladderRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ladderRef.current?.querySelector<HTMLElement>(".is-current");
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, []);
  return (
    <>
      <SectionHead kicker="Carreira de piloto" title="Patente" />
      <section className="car-card car-rank">
        <div className="car-rank__emblem">
          <span className="car-rank__halo" aria-hidden="true" />
          <Insignia index={idx} className="car-insignia--hero" />
        </div>
        <div className="car-rank__info">
          <p className="car-rank__label">Patente atual</p>
          <h3 className="car-rank__name" data-text={p.rank.toUpperCase()}>
            {p.rank.toUpperCase()}
          </h3>
          <div className="car-rank__stats">
            <span>
              <small>Nível</small>
              <strong>{p.level}</strong>
            </span>
            <span>
              <small>XP total</small>
              <strong>{fmt(xp)}</strong>
            </span>
            <span>
              <small>Próxima patente</small>
              <strong>{next ? next.name.toUpperCase() : "MÁXIMA"}</strong>
            </span>
          </div>
          <div className="car-rank__bar">
            <div className="car-rank__bar-head">
              <span>
                Nível {p.level} → {p.level + 1}
              </span>
              <span>
                {fmt(p.into)} / {fmt(p.need)} XP
              </span>
            </div>
            <div className="car-xpbar">
              <span style={{ width: `${pct}%` }} />
              <i aria-hidden="true" />
            </div>
            {next ? (
              <p className="car-rank__hint">
                Faltam <strong>{fmt(toNextRank)} XP</strong> para{" "}
                <strong>{next.name}</strong> (nível {next.level})
              </p>
            ) : (
              <p className="car-rank__hint">Você chegou ao topo da hierarquia.</p>
            )}
          </div>
        </div>
      </section>

      <p className="car-sub">Hierarquia</p>
      <ol className="car-ladder" ref={ladderRef}>
        {RANK_LADDER.map((r) => {
          const state = r.index < idx ? "done" : r.index === idx ? "current" : "locked";
          return (
            <li
              key={r.index}
              className={`car-ladder__step is-${state}`}
              style={{ animationDelay: `${200 + r.index * 45}ms` }}
            >
              <Insignia index={r.index} />
              <span className="car-ladder__name">{r.name}</span>
              <span className="car-ladder__lv">Nv {r.level}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function priceBrl(offer: PassOffer): string {
  return `R$ ${offer.priceBrl.toFixed(2).replace(".", ",")}`;
}

function SeasonTab({
  season,
  now,
  dashiCoins,
  onBuy,
  onShop,
  onClaim,
}: {
  season: SeasonSnapshot;
  now: number;
  dashiCoins: number;
  onBuy: (pay: "brl" | "dc") => void;
  onShop: () => void;
  onClaim: (r: SeasonReward) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = trackRef.current?.querySelector<HTMLElement>(".is-current");
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [season.level]);
  const byLevel = new Map<string, SeasonReward>();
  for (const r of season.rewards) byLevel.set(`${r.track}:${r.level}`, r);
  const levels = Array.from({ length: season.maxLevel }, (_, i) => i + 1);
  const offer = season.offers[0];
  const perLevel = Math.max(1, season.xpPerLevel ?? 700);
  const maxed = season.level >= season.maxLevel;
  const into = maxed ? perLevel : season.xp - season.level * perLevel;
  const pct = Math.min(100, Math.round((Math.max(0, into) / perLevel) * 100));

  const node = (track: "free" | "premium", lv: number) => {
    const r = byLevel.get(`${track}:${lv}`);
    const reached = lv <= season.level;
    const locked = track === "premium" && !season.hasPremium;
    const state = r?.claimed ? "claimed" : r?.claimable ? "ready" : reached && !locked ? "reached" : "locked";
    const big = r?.milestone ?? lv % 5 === 0;
    const dc = r?.kind === "dc";
    const cls = `car-bp-node car-bp-node--${track} is-${state}${big ? " is-big" : ""}${dc ? " is-dc" : ""}${r ? "" : " is-empty"}`;
    if (r && state === "ready") {
      return (
        <button
          type="button"
          className={cls}
          data-sfx="confirm"
          title={`Resgatar: ${r.label}`}
          onClick={() => onClaim(r)}
        >
          <span className="car-bp-node__label">{r.label}</span>
          <span className="car-bp-node__cta">Resgatar</span>
        </button>
      );
    }
    return (
      <div className={cls} title={r?.label ?? ""}>
        {locked ? (
          <svg className="car-bp-node__lock" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.8c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7H3.7a.7.7 0 0 1-.7-.7V7.7c0-.4.3-.7.7-.7zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0z" />
          </svg>
        ) : null}
        <span className="car-bp-node__label">{r?.label ?? ""}</span>
        {state === "claimed" ? <span className="car-bp-node__tick">✓</span> : null}
      </div>
    );
  };

  return (
    <>
      <SectionHead
        kicker={`Temporada ${season.seasonId}`}
        title="Passe de batalha"
        aside={
          <span className="car-timer">
            Termina em <strong>{countdown(Date.parse(season.endsAt), now)}</strong>
          </span>
        }
      />
      <section className="car-card car-season">
        <div className="car-season__level">
          <small>Nível</small>
          <strong>{season.level}</strong>
          <span>/ {season.maxLevel}</span>
        </div>
        <div className="car-season__prog">
          <div className="car-season__prog-head">
            <span>{maxed ? "Passe completo" : `Nível ${season.level} → ${season.level + 1}`}</span>
            <span>
              {maxed ? `${fmt(season.xp)} XP` : `${fmt(Math.max(0, into))} / ${fmt(perLevel)} XP`}
            </span>
          </div>
          <div className="car-xpbar car-xpbar--season">
            <span style={{ width: `${pct}%` }} />
            <i aria-hidden="true" />
          </div>
          <p className="car-season__note">
            O mesmo XP das partidas, da diária e das semanais enche a carreira e o passe.
          </p>
        </div>
        <div className={`car-season__pass${season.hasPremium ? " is-active" : ""}`}>
          {season.hasPremium ? (
            <>
              <span className="car-season__pass-tag">Premium ativo</span>
              <p>Todas as recompensas premium liberadas.</p>
            </>
          ) : (
            <>
              <span className="car-season__pass-tag">{offer?.name ?? "Trilha premium"}</span>
              <p>
                {offer
                  ? "Libera a trilha premium. Só visual: sem nível avulso, sem moeda de volta."
                  : "Nenhuma oferta de passe disponível agora."}
              </p>
              <div className="car-season__pass-cta">
                {offer ? (
                  <>
                    <button type="button" className="car-btn car-btn--gold" data-sfx="confirm" onClick={() => onBuy("brl")}>
                      Pagar · {priceBrl(offer)}
                    </button>
                    <button
                      type="button"
                      className="car-btn car-btn--ghost"
                      data-sfx="confirm"
                      disabled={dashiCoins < offer.priceDc}
                      title={dashiCoins < offer.priceDc ? `Você tem ${fmt(dashiCoins)} DC` : undefined}
                      onClick={() => onBuy("dc")}
                    >
                      ou {fmt(offer.priceDc)} DC
                    </button>
                  </>
                ) : null}
                <button type="button" className="car-btn car-btn--ghost" data-sfx="select" onClick={onShop}>
                  Loja premium
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <div className="car-bp">
        <div className="car-bp__rails" aria-hidden="true">
          <span className="car-bp__rail car-bp__rail--free">Free</span>
          <span className="car-bp__rail car-bp__rail--premium">Premium</span>
        </div>
        <div className="car-bp__track" ref={trackRef}>
          {levels.map((lv) => (
            <div
              key={lv}
              className={`car-bp__col${lv === season.level ? " is-current" : ""}${lv <= season.level ? " is-reached" : ""}`}
            >
              <span className="car-bp__lv">{lv}</span>
              {node("free", lv)}
              {node("premium", lv)}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

const BOARD_MODES: ReadonlyArray<readonly [BoardMode, string]> = [
  ["checkpoint", "Checkpoint"],
  ["antidrone", "Anti-Drone"],
  ["tvt", "TvT"],
];
const BOARD_PERIODS: ReadonlyArray<readonly [LeaderboardPeriod, string]> = [
  ["week", "Semana"],
  ["season", "Temporada"],
  ["all", "Geral"],
];
const PERIOD_HINT: Record<LeaderboardPeriod, string> = {
  week: "Ranking desta semana · reinicia toda segunda (UTC)",
  season: "Ranking da temporada atual · reinicia com a próxima temporada",
  all: "Ranking geral · todas as temporadas",
};

/** Rank index (0-based patente) of a career level. */
const rankIndexOf = (level: number) => Math.max(0, Math.floor((Math.max(1, level) - 1) / LEVELS_PER_RANK));
/** "Top 12%": share of the ranking at or above `pos` (1% at most precise). */
const topPercent = (pos: number, total: number) => Math.max(1, Math.ceil((pos / Math.max(1, total)) * 100));
const kdOf = (s: { kills: number; deaths: number }) =>
  (s.kills / Math.max(1, s.deaths)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function BoardTab({
  mode,
  period,
  course,
  state,
  selfId,
  selfCallsign,
  token,
  onMode,
  onPeriod,
  onCourse,
  onRetry,
}: {
  mode: BoardMode;
  period: LeaderboardPeriod;
  /** CheckPoint course shown (`lv7`, `metropolitan`). */
  course: string;
  state: Remote<LeaderboardView>;
  selfId: string | null;
  selfCallsign: string;
  /** Sessão, para denunciar um @. */
  token: string | null;
  onMode: (m: BoardMode) => void;
  onPeriod: (p: LeaderboardPeriod) => void;
  onCourse: (c: string) => void;
  onRetry: () => void;
}) {
  const view = state.status === "ready" ? state.data : null;
  const entries = view?.entries ?? [];
  const tvt = mode === "tvt";
  // A CheckPoint course ranks clear times: show the time, not the points.
  const limit = mode === "checkpoint" ? cpTimeLimit(course) : null;
  const timeOf = (e: LeaderboardEntry) => checkpointClearTime(e.score, limit ?? 0);
  const valueOf = (e: LeaderboardEntry) => (limit != null ? fmtClock(timeOf(e)) : fmt(e.score));
  const gapTo = (lead: LeaderboardEntry, e: LeaderboardEntry) =>
    limit != null
      ? `+${(timeOf(e) - timeOf(lead)).toFixed(1)} s`
      : `−${fmt(lead.score - e.score)}`;
  const boardKey = `${mode}-${period}${mode === "checkpoint" ? `-${course}` : ""}`;
  const isMe = (e: LeaderboardEntry) =>
    selfId ? e.playerId === selfId : e.callsign.toLowerCase() === selfCallsign.toLowerCase();
  const posOf = (e: LeaderboardEntry, i: number) => (e.rank > 0 ? e.rank : i + 1);
  const meIdx = entries.findIndex(isMe);
  // The API sends our own row even below the rows shown (COD: pinned at the bottom).
  const me = meIdx >= 0 ? entries[meIdx]! : (view?.me ?? null);
  const mePos = me ? (meIdx >= 0 ? posOf(me, meIdx) : me.rank) : 0;
  const total = Math.max(view?.total ?? 0, entries.length);
  const above = me && mePos > 1 ? (entries[mePos - 2] ?? null) : null;
  const pinned = me && meIdx < 0 ? me : null;
  const scrollRef = useRef<HTMLDivElement>(null);

  const goToMe = (smooth: boolean) => {
    const box = scrollRef.current;
    const row = box?.querySelector<HTMLElement>("tr.is-me");
    if (!box || !row) return;
    const top = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  };
  useEffect(() => {
    goToMe(false);
  }, [boardKey, entries]);

  const meDetail = (): string => {
    if (!me) {
      if (limit != null) return "Você ainda não completou este percurso neste período. Complete-o para entrar no ranking.";
      if (tvt) return "Você ainda não jogou TvT contra pessoas neste período. Partidas com bots não entram no ranking.";
      return "Você ainda não pontuou neste modo neste período. Jogue uma partida para entrar no ranking.";
    }
    if (mePos === 1) return "Você lidera este ranking";
    if (!above) return `Fora dos ${fmt(entries.length)} primeiros · ${fmt(total)} pilotos no ranking`;
    const pass = `para passar ${above.callsign.toUpperCase()} (#${mePos - 1})`;
    if (limit != null) return `Faltam ${Math.max(0.1, timeOf(me) - timeOf(above)).toFixed(1)} s ${pass}`;
    return `Faltam ${fmt(Math.max(1, above.score - me.score))} pts ${pass}`;
  };

  const pilotCell = (e: LeaderboardEntry, mine: boolean) => {
    const level = e.level ?? 1;
    return (
      <span className="car-table__pilot">
        <img
          className="car-table__avatar"
          src={avatarPublicPath(e.avatarId ?? 0)}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <span className="car-table__who">
          <span className="car-table__name">
            {e.callsign.toUpperCase()}
            {mine ? <span className="car-board__me">VOCÊ</span> : null}
          </span>
          {e.rankName ? (
            <span className="car-table__rank">
              <Insignia index={rankIndexOf(level)} className="car-insignia--row" />
              {e.rankName} · Nv {level}
            </span>
          ) : null}
          {e.instagram ? (
            <RankInstagram
              key={e.instagram}
              handle={e.instagram}
              playerId={e.playerId}
              token={mine ? null : token}
            />
          ) : null}
        </span>
      </span>
    );
  };

  const rowOf = (e: LeaderboardEntry, i: number, pos: number) => {
    const mine = isMe(e);
    const cls = [pos <= 3 ? `is-top is-top-${pos}` : "", mine ? "is-me" : ""].filter(Boolean).join(" ");
    const st = e.stats;
    return (
      <tr
        key={e.playerId}
        className={cls || undefined}
        style={{ animationDelay: `${Math.min(i, 14) * 35}ms` }}
        aria-current={mine ? "true" : undefined}
      >
        <td className="car-table__pos">
          <span className="car-table__badge">{pad(pos)}</span>
        </td>
        <td>{pilotCell(e, mine)}</td>
        {tvt ? (
          <>
            <td className="car-table__num car-table__stat car-table__opt">{st ? fmt(st.matches) : "—"}</td>
            <td className="car-table__num car-table__stat">{st ? fmt(st.wins) : "—"}</td>
            <td className="car-table__num car-table__stat car-table__opt">{st ? fmt(st.kills) : "—"}</td>
            <td className="car-table__num car-table__stat">{st ? kdOf(st) : "—"}</td>
            <td className="car-table__num car-table__score">{fmt(e.score)}</td>
          </>
        ) : (
          <>
            <td className="car-table__num car-table__score">{valueOf(e)}</td>
            <td className="car-table__num car-table__gap">
              {pos === 1 || !entries[0] ? "—" : gapTo(entries[0], e)}
            </td>
          </>
        )}
      </tr>
    );
  };

  const cols = tvt ? 7 : 4;

  return (
    <>
      <SectionHead
        kicker="Melhores pilotos"
        title="Ranking"
        aside={
          <div className="car-board__filters">
            <div className="car-seg" role="tablist" aria-label="Modo">
              {BOARD_MODES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mode === id}
                  className={mode === id ? "is-on" : undefined}
                  data-sfx="select"
                  onClick={() => onMode(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="car-seg" role="tablist" aria-label="Período">
              {BOARD_PERIODS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={period === id}
                  className={period === id ? "is-on" : undefined}
                  data-sfx="select"
                  onClick={() => onPeriod(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {mode === "checkpoint" ? (
              <select
                className="car-course"
                aria-label="Percurso"
                value={course}
                data-sfx="select"
                onChange={(e) => onCourse(e.target.value)}
              >
                {CP_COURSES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        }
      />

      {state.status !== "ready" ? (
        <RemoteGate state={state} what="o ranking" onRetry={onRetry}>
          {() => null}
        </RemoteGate>
      ) : (
        <>
          <section className={`car-card car-mypos${me ? "" : " is-none"}`} key={`me-${boardKey}`}>
            <div className="car-mypos__rank">
              <small>Sua posição</small>
              <strong>{me ? `#${mePos}` : "—"}</strong>
              {me && total > 1 ? <span className="car-mypos__pct">Top {topPercent(mePos, total)}%</span> : null}
            </div>
            <div className="car-mypos__info">
              <span className="car-mypos__name">{(me?.callsign ?? selfCallsign).toUpperCase()}</span>
              {me?.rankName ? (
                <span className="car-table__rank">
                  <Insignia index={rankIndexOf(me.level ?? 1)} className="car-insignia--row" />
                  {me.rankName} · Nv {me.level ?? 1}
                </span>
              ) : null}
              <span className="car-mypos__detail">{meDetail()}</span>
            </div>
            {me ? (
              <div className="car-mypos__score">
                <small>{limit != null ? "Tempo" : tvt ? "Pontos · K/D" : "Pontos"}</small>
                <strong>
                  {valueOf(me)}
                  {tvt && me.stats ? <em> · {kdOf(me.stats)}</em> : null}
                </strong>
              </div>
            ) : null}
            {me && meIdx >= 0 ? (
              <button type="button" className="car-btn car-btn--ghost" data-sfx="select" onClick={() => goToMe(true)}>
                Ver na tabela
              </button>
            ) : null}
          </section>

          {entries.length === 0 ? (
            <p className="car-empty car-card">
              {limit != null
                ? "Ninguém completou este percurso neste período ainda. Seja o primeiro."
                : tvt
                  ? "Nenhuma partida TvT entre pilotos neste período ainda. Seja o primeiro."
                  : "Ainda não há pontuações neste modo neste período. Seja o primeiro."}
            </p>
          ) : (
            <div className="car-card car-table-wrap" key={boardKey}>
              <div className="car-table-scroll" ref={scrollRef}>
                <table className={`car-table${tvt ? " car-table--tvt" : ""}`}>
                  <thead>
                    <tr>
                      <th className="car-table__pos">Pos.</th>
                      <th>Piloto</th>
                      {tvt ? (
                        <>
                          <th className="car-table__num car-table__stat car-table__opt">Partidas</th>
                          <th className="car-table__num car-table__stat">Vitórias</th>
                          <th className="car-table__num car-table__stat car-table__opt">Abates</th>
                          <th className="car-table__num car-table__stat">K/D</th>
                          <th className="car-table__num">Pontos</th>
                        </>
                      ) : (
                        <>
                          <th className="car-table__num">{limit != null ? "Tempo" : "Pontos"}</th>
                          <th className="car-table__num car-table__gap">Dif. p/ líder</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e, i) => rowOf(e, i, posOf(e, i)))}
                    {pinned ? (
                      <>
                        <tr className="car-table__sep" aria-hidden="true">
                          <td colSpan={cols}>⋯</td>
                        </tr>
                        {rowOf(pinned, entries.length, pinned.rank)}
                      </>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <p className="car-table__foot">
                {fmt(total)} piloto{total === 1 ? "" : "s"} no ranking · {PERIOD_HINT[period]}
                {tvt ? " · vitória 100 pts, abate 25 pts; partidas com bots não contam" : ""}
              </p>
            </div>
          )}
        </>
      )}
    </>
  );
}

function EventsTab() {
  return (
    <>
      <SectionHead kicker="Operações especiais" title="Eventos" />
      <p className="car-empty car-card">
        Nenhum evento ativo no momento. Quando houver uma operação especial, ela aparece aqui.
      </p>
    </>
  );
}

/** Carregando / erro / sem conta, no lugar do conteúdo de uma aba. */
export function RemoteGate<T>({
  state,
  what,
  onRetry,
  children,
}: {
  state: Remote<T>;
  what: string;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.status === "ready") return <>{children(state.data)}</>;
  if (state.status === "loading") {
    return (
      <p className="car-empty car-card" role="status" aria-busy="true">
        Carregando {what}…
      </p>
    );
  }
  if (state.status === "signedout") {
    return (
      <p className="car-empty car-card">
        Sem conta conectada ao servidor. Para ver {what}, entre ou jogue como convidado com o servidor online.
      </p>
    );
  }
  return (
    <div className="car-empty car-card" role="alert">
      <p>
        Não foi possível carregar {what}. {state.message}
      </p>
      <button type="button" className="car-btn car-btn--ghost" data-sfx="select" onClick={onRetry}>
        Tentar de novo
      </button>
    </div>
  );
}

// ── Tela ───────────────────────────────────────────────────────────────

export function Career({
  progress,
  dashiCoins = 0,
  apiToken,
  playerId,
  initialTab = "ops",
  onProgress,
  onDashiCoins,
  onNavigate,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [ops, setOps] = useState<Remote<OperationRow[]>>(
    apiToken ? { status: "loading" } : { status: "signedout" },
  );
  const [xp, setXp] = useState<Remote<number>>(apiToken ? { status: "loading" } : { status: "signedout" });
  const [boardMode, setBoardMode] = useState<BoardMode>("checkpoint");
  // Open on the furthest level the player reached: the course they care about.
  const [cpCourse, setCpCourse] = useState(() => `lv${Math.min(CP_LEVEL_COUNT, progress.cpUnlocked)}`);
  const [boardPeriod, setBoardPeriod] = useState<LeaderboardPeriod>("season");
  const [board, setBoard] = useState<Remote<LeaderboardView>>({ status: "loading" });
  const [season, setSeason] = useState<Remote<SeasonSnapshot>>(
    apiToken ? { status: "loading" } : { status: "signedout" },
  );
  /** Incrementado por "Tentar de novo" para refazer a leitura da aba aberta. */
  const [retry, setRetry] = useState(0);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const now = useNow(1000);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => setMsg(null), 3500);
    return () => window.clearTimeout(id);
  }, [msg]);

  // Operações: sempre (alimentam o selo de "prontas" do menu lateral).
  useEffect(() => {
    if (!apiToken) {
      setOps({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setOps((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchOperations(apiToken)
      .then((data) => {
        if (!cancelled) setOps({ status: "ready", data: data.operations });
      })
      .catch((e: unknown) => {
        if (!cancelled) setOps({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [apiToken, retry]);

  // Patente: XP salvo no servidor para esta conta.
  useEffect(() => {
    if (tab !== "rank") return;
    if (!apiToken) {
      setXp({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setXp((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchMe(apiToken)
      .then((snap) => {
        if (!cancelled) setXp({ status: "ready", data: snap.progression.xp });
      })
      .catch((e: unknown) => {
        if (!cancelled) setXp({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [tab, apiToken, retry]);

  useEffect(() => {
    if (tab !== "season") return;
    if (!apiToken) {
      setSeason({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setSeason((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchSeason(apiToken)
      .then((data) => {
        if (!cancelled) setSeason({ status: "ready", data });
      })
      .catch((e: unknown) => {
        if (!cancelled) setSeason({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [tab, apiToken, retry]);

  useEffect(() => {
    if (tab !== "board") return;
    let cancelled = false;
    setBoard({ status: "loading" });
    fetchLeaderboard(boardMode, cpCourse, boardPeriod, apiToken)
      .then((view) => {
        if (!cancelled) setBoard({ status: "ready", data: view });
      })
      .catch((e: unknown) => {
        if (!cancelled) setBoard({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [tab, boardMode, boardPeriod, cpCourse, apiToken, retry]);

  const reload = () => setRetry((n) => n + 1);

  const claim = async (op: OperationRow) => {
    if (!apiToken) {
      setMsg({ text: "Entre na sua conta para resgatar recompensas.", ok: false });
      return;
    }
    try {
      const res = await claimOperationApi(apiToken, op.id);
      setOps({ status: "ready", data: res.operations });
      setXp((prev) => (prev.status === "ready" ? { status: "ready", data: prev.data + res.xp } : prev));
      onProgress({
        ...progress,
        credits: res.wallet.credits,
        xp: progress.xp + res.xp,
      });
      setMsg({
        text: res.itemId ? "Selo da semana conquistado" : `+${fmt(res.xp)} XP · carreira e passe`,
        ok: true,
      });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Falha ao resgatar", ok: false });
    }
  };

  const [swapping, setSwapping] = useState(false);
  const swap = async (op: OperationRow) => {
    if (!apiToken || swapping) return;
    setSwapping(true);
    try {
      const res = await swapOperationApi(apiToken, op.id);
      setOps({ status: "ready", data: res.operations });
      const next = res.operations.find((o) => o.id === res.to);
      setMsg({ text: next ? `Missão trocada: ${next.title}` : "Missão trocada", ok: true });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Falha ao trocar", ok: false });
    } finally {
      setSwapping(false);
    }
  };

  const buyPass = async (pay: "brl" | "dc") => {
    const offer = season.status === "ready" ? season.data.offers[0] : undefined;
    if (!apiToken || !offer) {
      onNavigate("shop");
      return;
    }
    try {
      if (pay === "dc") {
        const res = await buyPassWithDcApi(apiToken, offer.id);
        setSeason({ status: "ready", data: res.season });
        onDashiCoins?.(res.wallet.dashiCoins);
        setMsg({ text: "Passe Premium ativo", ok: true });
        return;
      }
      const res = await startCheckout(apiToken, { kind: "pass", offerId: offer.id });
      window.location.assign(res.url);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : e instanceof Error ? e.message : "";
      setMsg({
        text:
          code === "insufficient_dc"
            ? "Dashi Coins insuficientes"
            : code === "account_required"
              ? "Cadastre um e-mail em Configurações para pagar com Pix ou cartão."
              : code === "already_premium"
                ? "Você já tem o Passe Premium"
                : "Não foi possível abrir o pagamento",
        ok: false,
      });
    }
  };

  const claimPass = async (r: SeasonReward) => {
    if (!apiToken) return;
    try {
      const res = await claimSeasonReward(apiToken, r.level, r.track);
      setSeason({ status: "ready", data: res.season });
      onDashiCoins?.(res.wallet.dashiCoins);
      setMsg({ text: `Resgatado: ${r.label}`, ok: true });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Falha ao resgatar", ok: false });
    }
  };

  const claimable = ops.status === "ready" ? ops.data.filter((o) => o.claimable).length : 0;

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="OPS"
        title="Carreira"
        dashiCoins={dashiCoins}
        onBack={() => onNavigate("menu")}
        onNavigate={onNavigate}
      />

      <main className="hub-shell career">
        <nav className="hub-side" aria-label="Carreira">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`hub-side__item${tab === id ? " is-on" : ""}`}
              data-sfx="select"
              onClick={() => setTab(id)}
            >
              {label}
              {id === "ops" && claimable > 0 ? (
                <span className="car-badge" aria-label={`${claimable} para resgatar`}>
                  {claimable}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <section className="hub-main car-main" key={tab}>
          {tab === "ops" ? (
            <>
              <SectionHead
                kicker="Contratos ativos"
                title="Operações"
                aside={
                  claimable > 0 ? (
                    <span className="car-ready">
                      {claimable} pronta{claimable > 1 ? "s" : ""} para resgatar
                    </span>
                  ) : undefined
                }
              />
              <RemoteGate state={ops} what="suas operações" onRetry={reload}>
                {(list) => (
                  <div className="car-ops-grid">
                    <OpsCard
                      kind="daily"
                      ops={list.filter((o) => o.kind === "daily")}
                      now={now}
                      onClaim={(o) => void claim(o)}
                    />
                    <OpsCard
                      kind="weekly"
                      ops={list.filter((o) => o.kind === "weekly")}
                      now={now}
                      onClaim={(o) => void claim(o)}
                      onSwap={(o) => void swap(o)}
                      swapping={swapping}
                    />
                  </div>
                )}
              </RemoteGate>
            </>
          ) : null}

          {tab === "rank" ? (
            <RemoteGate state={xp} what="sua patente" onRetry={reload}>
              {(v) => <RankTab xp={v} />}
            </RemoteGate>
          ) : null}

          {tab === "season" ? (
            <RemoteGate state={season} what="a temporada" onRetry={reload}>
              {(data) => (
                <SeasonTab
                  season={data}
                  now={now}
                  dashiCoins={dashiCoins}
                  onBuy={(pay) => void buyPass(pay)}
                  onClaim={(r) => void claimPass(r)}
                  onShop={() => onNavigate("shop")}
                />
              )}
            </RemoteGate>
          ) : null}

          {tab === "board" ? (
            <BoardTab
              mode={boardMode}
              period={boardPeriod}
              course={cpCourse}
              state={board}
              selfId={playerId ?? null}
              selfCallsign={progress.callsign}
              token={apiToken ?? null}
              onMode={setBoardMode}
              onPeriod={setBoardPeriod}
              onCourse={setCpCourse}
              onRetry={reload}
            />
          ) : null}

          {tab === "events" ? <EventsTab /> : null}
        </section>
      </main>

      {msg ? (
        <p className={`car-toast${msg.ok ? " is-ok" : " is-err"}`} role="status">
          {msg.text}
        </p>
      ) : null}
    </>
  );
}
