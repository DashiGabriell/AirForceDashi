import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { LocalProgress } from "@afd/game-core";
import { rankFromLevel, xpProgress } from "@afd/economy";
import {
  claimOperationApi,
  fetchLeaderboard,
  fetchOperations,
  fetchSeason,
  stubBuyPass,
  type LeaderboardEntry,
  type OperationRow,
  type SeasonReward,
  type SeasonSnapshot,
} from "./api/economyClient";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";

type Tab = "ops" | "rank" | "season" | "board" | "events";
type BoardMode = "checkpoint" | "antidrone";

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

// ── Dados de exemplo (sem conta/API) ────────────────────────────────────

function nextLocalMidnight(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function nextMonday(now: number): number {
  const d = new Date(now);
  const add = ((8 - d.getDay()) % 7) || 7;
  d.setDate(d.getDate() + add);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function demoOps(now: number): OperationRow[] {
  const daily = new Date(nextLocalMidnight(now)).toISOString();
  const weekly = new Date(nextMonday(now)).toISOString();
  const row = (
    id: string,
    kind: "daily" | "weekly",
    title: string,
    progress: number,
    target: number,
    rewardCredits: number,
    rewardXp: number,
    claimed = false,
    isBonus = false,
  ): OperationRow => ({
    id,
    kind,
    title,
    progress,
    target,
    rewardCredits,
    rewardXp,
    complete: progress >= target,
    claimed,
    claimable: progress >= target && !claimed,
    resetsAt: kind === "daily" ? daily : weekly,
    isBonus,
  });
  return [
    row("d1", "daily", "Concluir 3 checkpoints", 2, 3, 80, 40),
    row("d2", "daily", "Anti-Drone com 2.000 pts", 1, 1, 120, 60),
    row("d3", "daily", "Voar 5 minutos", 5, 5, 40, 20, true),
    row("d4", "daily", "Bônus diário", 1, 3, 100, 50, false, true),
    row("w1", "weekly", "Completar 12 missões", 7, 12, 400, 200),
    row("w2", "weekly", "Maestria: subir 2 níveis", 1, 2, 250, 150),
  ];
}

function demoSeason(now: number): SeasonSnapshot {
  const rewards: SeasonReward[] = [];
  for (let lv = 1; lv <= 40; lv++) {
    rewards.push({
      level: lv,
      track: "free",
      label: lv % 10 === 0 ? "Skin chip" : lv % 5 === 0 ? "+150 CR" : "+50 CR",
      claimable: lv === 3,
      claimed: lv < 3,
    });
    rewards.push({
      level: lv,
      track: "premium",
      label: lv % 10 === 0 ? "Skin exclusiva" : lv % 5 === 0 ? "+25 DC" : "+100 CR",
      claimable: false,
      claimed: false,
    });
  }
  return {
    seasonId: "S1",
    xp: 2350,
    level: 3,
    hasPremium: false,
    endsAt: new Date(now + 41 * 86400000).toISOString(),
    maxLevel: 40,
    rewards,
    offers: [{ id: "pass-s1", name: "Premium Pass", priceBrl: 24.9, bonusLevels: 0 }],
  };
}

const DEMO_BOARD: Record<BoardMode, LeaderboardEntry[]> = {
  checkpoint: [
    ["ACE-9", 9840],
    ["VIPER-1", 9420],
    ["GHOST", 9110],
    ["NOVA", 8775],
    ["REX", 8530],
    ["MAVERICK", 8210],
    ["ICEMAN", 7990],
  ].map(([callsign, score], i) => ({
    rank: i + 1,
    playerId: `demo-${i}`,
    callsign: String(callsign),
    mode: "checkpoint",
    score: Number(score),
  })),
  antidrone: [
    ["GHOST", 15200],
    ["ACE-9", 14650],
    ["HUNTER", 13980],
    ["NOVA", 12400],
    ["VIPER-1", 11870],
    ["REX", 10920],
  ].map(([callsign, score], i) => ({
    rank: i + 1,
    playerId: `demo-${i}`,
    callsign: String(callsign),
    mode: "antidrone",
    score: Number(score),
  })),
};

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

/** Total XP to reach `level` (same curve as @afd/economy levelFromXp). */
function xpToReach(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += l === 1 ? 100 : Math.floor(100 + l * 35);
  return total;
}

/** Ranks change every 4 levels: rank i starts at level 1 + 4i. */
const RANK_LADDER = Array.from({ length: 11 }, (_, i) => ({
  index: i,
  level: 1 + i * 4,
  name: rankFromLevel(1 + i * 4),
}));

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

function DemoTag() {
  return (
    <span className="car-demo" title="Sem conexão com a conta: valores ilustrativos">
      Dados de exemplo
    </span>
  );
}

function CrIcon() {
  return <img className="car-cr" src="/ui/currency/icon_cr.png" alt="" />;
}

/** Rank insignia drawn by tier: chevrons → bars → stars → winged star. */
export function Insignia({ index, className = "" }: { index: number; className?: string }) {
  const chevron = (y: number) => (
    <path key={y} d={`M8 ${y}l16 9 16-9v6l-16 9-16-9z`} />
  );
  let body: ReactNode;
  if (index <= 5) {
    const n = Math.min(index + 1, 4);
    const top = 30 - n * 5;
    body = (
      <>
        {Array.from({ length: n }, (_, i) => chevron(top + i * 10))}
        {index >= 4 ? <path d="M14 14h20l-10-8z" /> : null}
        {index === 5 ? <circle cx="24" cy="6" r="3" /> : null}
      </>
    );
  } else if (index <= 7) {
    const n = index - 5;
    body = Array.from({ length: n }, (_, i) => (
      <rect key={i} x="10" y={18 + i * 10 - (n - 1) * 5} width="28" height="6" rx="1" />
    ));
  } else if (index <= 9) {
    const n = index - 7;
    body = Array.from({ length: n }, (_, i) => (
      <path
        key={i}
        transform={`translate(${n === 1 ? 0 : i === 0 ? -9 : 9} 0)`}
        d="m24 11 3.5 7.6 8.3.9-6.2 5.6 1.8 8.2L24 29.1l-7.4 4.2 1.8-8.2-6.2-5.6 8.3-.9z"
      />
    ));
  } else {
    body = (
      <>
        <path d="m24 9 3.8 8.2 9 1-6.7 6 1.9 8.9L24 28.6l-8 4.5 1.9-8.9-6.7-6 9-1z" />
        <path d="M2 18c6 1 10 4 12 9-5-1-9-4-12-9zM46 18c-6 1-10 4-12 9 5-1 9-4 12-9z" opacity="0.7" />
      </>
    );
  }
  return (
    <svg className={`car-insignia ${className}`} viewBox="0 0 48 40" aria-hidden="true">
      {body}
    </svg>
  );
}

// ── Abas ───────────────────────────────────────────────────────────────

function OpRow({
  op,
  delay,
  onClaim,
}: {
  op: OperationRow;
  delay: number;
  onClaim: (op: OperationRow) => void;
}) {
  const pct = Math.min(100, Math.round((op.progress / Math.max(1, op.target)) * 100));
  const state = op.claimed ? "claimed" : op.claimable ? "ready" : "active";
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
          {op.isBonus ? <span className="car-op__bonus">BÔNUS</span> : null}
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
        {op.rewardCredits > 0 ? (
          <span className="car-op__cr">
            <CrIcon />+{fmt(op.rewardCredits)}
          </span>
        ) : null}
        {op.rewardXp > 0 ? <span className="car-op__xp">+{fmt(op.rewardXp)} XP</span> : null}
      </span>
      <span className="car-op__action">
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
}: {
  kind: "daily" | "weekly";
  ops: OperationRow[];
  now: number;
  onClaim: (op: OperationRow) => void;
}) {
  const resetsAt = ops[0] ? Date.parse(ops[0].resetsAt) : kind === "daily" ? nextLocalMidnight(now) : nextMonday(now);
  const done = ops.filter((o) => o.complete).length;
  return (
    <section className={`car-card car-ops car-ops--${kind}`}>
      <header className="car-ops__head">
        <div>
          <p className="car-ops__kind">{kind === "daily" ? "Diárias" : "Semanais"}</p>
          <p className="car-ops__summary">
            <strong>{done}</strong>/{ops.length} concluídas
          </p>
        </div>
        <div className="car-ops__timer" title="Tempo até renovar">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z" />
          </svg>
          <span>Renova em</span>
          <strong>{countdown(resetsAt, now)}</strong>
        </div>
      </header>
      <div className="car-ops__segments" aria-hidden="true">
        {ops.map((o) => (
          <span key={o.id} className={o.complete ? "is-done" : undefined} />
        ))}
      </div>
      <ul className="car-ops__list">
        {ops.map((op, i) => (
          <OpRow key={op.id} op={op} delay={120 + i * 70} onClaim={onClaim} />
        ))}
        {ops.length === 0 ? <li className="car-empty">Nenhuma operação disponível agora.</li> : null}
      </ul>
    </section>
  );
}

function RankTab({ xp }: { xp: number }) {
  const p = xpProgress(xp);
  const idx = Math.min(10, Math.floor((p.level - 1) / 4));
  const next = RANK_LADDER[idx + 1] ?? null;
  const pct = Math.min(100, Math.round((p.into / Math.max(1, p.need)) * 100));
  const toNextRank = next ? Math.max(0, xpToReach(next.level) - xp) : 0;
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

function SeasonTab({
  season,
  demo,
  now,
  onBuy,
  onShop,
}: {
  season: SeasonSnapshot;
  demo: boolean;
  now: number;
  onBuy: () => void;
  onShop: () => void;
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
  const pct = Math.round((season.level / Math.max(1, season.maxLevel)) * 100);

  const node = (track: "free" | "premium", lv: number) => {
    const r = byLevel.get(`${track}:${lv}`);
    const reached = lv <= season.level;
    const locked = track === "premium" && !season.hasPremium;
    const state = r?.claimed ? "claimed" : r?.claimable ? "ready" : reached && !locked ? "reached" : "locked";
    const big = lv % 10 === 0;
    return (
      <div
        className={`car-bp-node car-bp-node--${track} is-${state}${big ? " is-big" : ""}`}
        title={r?.label ?? ""}
      >
        {locked ? (
          <svg className="car-bp-node__lock" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.8c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7H3.7a.7.7 0 0 1-.7-.7V7.7c0-.4.3-.7.7-.7zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0z" />
          </svg>
        ) : null}
        <span className="car-bp-node__label">{r?.label ?? "—"}</span>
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
          <>
            {demo ? <DemoTag /> : null}
            <span className="car-timer">
              Termina em <strong>{countdown(Date.parse(season.endsAt), now)}</strong>
            </span>
          </>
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
            <span>Progresso da temporada</span>
            <span>{fmt(season.xp)} XP de temporada</span>
          </div>
          <div className="car-xpbar car-xpbar--season">
            <span style={{ width: `${pct}%` }} />
            <i aria-hidden="true" />
          </div>
        </div>
        <div className={`car-season__pass${season.hasPremium ? " is-active" : ""}`}>
          {season.hasPremium ? (
            <>
              <span className="car-season__pass-tag">Premium ativo</span>
              <p>Todas as recompensas premium liberadas.</p>
            </>
          ) : (
            <>
              <span className="car-season__pass-tag">{offer?.name ?? "Premium Pass"}</span>
              <p>
                Libera a trilha premium
                {offer && offer.bonusLevels > 0 ? ` · +${offer.bonusLevels} níveis` : ""}
              </p>
              <div className="car-season__pass-cta">
                <button type="button" className="car-btn car-btn--gold" data-sfx="confirm" onClick={onBuy}>
                  Desbloquear · R$ {(offer?.priceBrl ?? 24.9).toFixed(2).replace(".", ",")}
                </button>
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

function BoardTab({
  mode,
  entries,
  demo,
  selfId,
  selfCallsign,
  onMode,
}: {
  mode: BoardMode;
  entries: LeaderboardEntry[];
  demo: boolean;
  selfId: string | null;
  selfCallsign: string;
  onMode: (m: BoardMode) => void;
}) {
  const isMe = (e: LeaderboardEntry) =>
    selfId ? e.playerId === selfId : e.callsign.toLowerCase() === selfCallsign.toLowerCase();
  const meIdx = entries.findIndex(isMe);
  const me = meIdx >= 0 ? entries[meIdx]! : null;
  const above = meIdx > 0 ? entries[meIdx - 1]! : null;
  const posOf = (e: LeaderboardEntry, i: number) => (e.rank > 0 ? e.rank : i + 1);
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
  }, [mode, entries]);

  return (
    <>
      <SectionHead
        kicker="Melhores pilotos"
        title="Ranking"
        aside={
          <>
            {demo ? <DemoTag /> : null}
            <div className="car-seg" role="tablist" aria-label="Modo">
              {(
                [
                  ["checkpoint", "Checkpoint"],
                  ["antidrone", "Anti-Drone"],
                ] as const
              ).map(([id, label]) => (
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
          </>
        }
      />

      <section className={`car-card car-mypos${me ? "" : " is-none"}`} key={`me-${mode}`}>
        <div className="car-mypos__rank">
          <small>Sua posição</small>
          <strong>{me ? `#${posOf(me, meIdx)}` : "—"}</strong>
        </div>
        <div className="car-mypos__info">
          <span className="car-mypos__name">{(me?.callsign ?? selfCallsign).toUpperCase()}</span>
          <span className="car-mypos__detail">
            {me
              ? above
                ? `Faltam ${fmt(Math.max(1, above.score - me.score))} pts para passar ${above.callsign.toUpperCase()} (#${posOf(above, meIdx - 1)})`
                : "Você lidera este ranking"
              : "Você ainda não pontuou neste modo. Jogue uma partida para entrar no ranking."}
          </span>
        </div>
        {me ? (
          <div className="car-mypos__score">
            <small>Pontos</small>
            <strong>{fmt(me.score)}</strong>
          </div>
        ) : null}
        {me ? (
          <button type="button" className="car-btn car-btn--ghost" data-sfx="select" onClick={() => goToMe(true)}>
            Ver na tabela
          </button>
        ) : null}
      </section>

      {entries.length === 0 ? (
        <p className="car-empty car-card">Ainda não há pontuações neste modo. Seja o primeiro.</p>
      ) : (
        <div className="car-card car-table-wrap" key={mode}>
          <div className="car-table-scroll" ref={scrollRef}>
            <table className="car-table">
              <thead>
                <tr>
                  <th className="car-table__pos">Pos.</th>
                  <th>Piloto</th>
                  <th className="car-table__num">Pontos</th>
                  <th className="car-table__num car-table__gap">Dif. p/ líder</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => {
                  const pos = posOf(e, i);
                  const mine = isMe(e);
                  const cls = [pos <= 3 ? `is-top is-top-${pos}` : "", mine ? "is-me" : ""]
                    .filter(Boolean)
                    .join(" ");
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
                      <td>
                        <span className="car-table__pilot">
                          {e.callsign.toUpperCase()}
                          {mine ? <span className="car-board__me">VOCÊ</span> : null}
                        </span>
                      </td>
                      <td className="car-table__num car-table__score">{fmt(e.score)}</td>
                      <td className="car-table__num car-table__gap">
                        {i === 0 ? "—" : `−${fmt(entries[0]!.score - e.score)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="car-table__foot">
            {fmt(entries.length)} piloto{entries.length === 1 ? "" : "s"} no ranking
          </p>
        </div>
      )}
    </>
  );
}

function EventsTab() {
  return (
    <>
      <SectionHead kicker="Operações especiais" title="Eventos" />
      <article className="car-event">
        <div className="car-event__art" aria-hidden="true" />
        <div className="car-event__shade" aria-hidden="true" />
        <div className="car-event__content">
          <div className="car-event__tags">
            <span className="car-event__tag car-event__tag--hot">Special Ops</span>
            <span className="car-event__tag">Em breve</span>
          </div>
          <h3 className="car-event__title">Operação Noturna</h3>
          <p className="car-event__lead">
            Missões após o pôr do sol, com visibilidade reduzida e recompensa exclusiva para quem
            completar a operação dentro da janela.
          </p>
          <dl className="car-event__facts">
            <div>
              <dt>Recompensa</dt>
              <dd>Skin exclusiva</dd>
            </div>
            <div>
              <dt>Janela</dt>
              <dd>7 dias</dd>
            </div>
            <div>
              <dt>Liberação</dt>
              <dd>Fase 10</dd>
            </div>
          </dl>
        </div>
      </article>
      <div className="car-event-slots">
        {[0, 1].map((i) => (
          <div key={i} className="car-event-slot" style={{ animationDelay: `${300 + i * 90}ms` }}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 3 6v6c0 5 3.8 9.4 9 10 5.2-.6 9-5 9-10V6z" />
            </svg>
            <span>Operação classificada</span>
            <small>Detalhes liberados em breve</small>
          </div>
        ))}
      </div>
    </>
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
  onNavigate,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [ops, setOps] = useState<OperationRow[] | null>(null);
  const [boardMode, setBoardMode] = useState<BoardMode>("checkpoint");
  const [board, setBoard] = useState<LeaderboardEntry[] | null>(null);
  const [season, setSeason] = useState<SeasonSnapshot | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const now = useNow(1000);
  const [demoNow] = useState(() => Date.now());

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => setMsg(null), 3500);
    return () => window.clearTimeout(id);
  }, [msg]);

  const reloadOps = useCallback(async () => {
    if (!apiToken) {
      setOps(null);
      return;
    }
    try {
      const data = await fetchOperations(apiToken);
      setOps(data.operations);
    } catch {
      setOps(null);
    }
  }, [apiToken]);

  useEffect(() => {
    void reloadOps();
  }, [reloadOps]);

  useEffect(() => {
    if (tab !== "season" || !apiToken) return;
    fetchSeason(apiToken)
      .then(setSeason)
      .catch(() => setSeason(null));
  }, [tab, apiToken]);

  useEffect(() => {
    if (tab !== "board") return;
    let cancelled = false;
    fetchLeaderboard(boardMode)
      .then((entries) => {
        if (!cancelled) setBoard(entries);
      })
      .catch(() => {
        if (!cancelled) setBoard(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, boardMode]);

  const claim = async (op: OperationRow) => {
    if (!apiToken || !ops) {
      setMsg({ text: "Entre na sua conta para resgatar recompensas.", ok: false });
      return;
    }
    try {
      const res = await claimOperationApi(apiToken, op.id);
      setOps(res.operations);
      onProgress({
        ...progress,
        credits: res.wallet.credits,
        xp: progress.xp + res.xp,
      });
      setMsg({ text: `+${fmt(res.credited)} CR · +${fmt(res.xp)} XP`, ok: true });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Falha ao resgatar", ok: false });
    }
  };

  const buyPass = async () => {
    if (!apiToken || !season?.offers[0]) {
      onNavigate("shop");
      return;
    }
    try {
      await stubBuyPass(apiToken, season.offers[0].id);
      setMsg({ text: "Premium Pass ativo", ok: true });
      fetchSeason(apiToken).then(setSeason).catch(() => undefined);
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "Falha na compra", ok: false });
    }
  };

  const opsDemo = ops === null;
  const opsList = ops ?? demoOps(demoNow);
  const daily = opsList.filter((o) => o.kind === "daily");
  const weekly = opsList.filter((o) => o.kind === "weekly");
  const claimable = opsList.filter((o) => o.claimable).length;
  const seasonShown = season ?? demoSeason(demoNow);
  const boardDemo = board === null;
  const boardShown = board ?? DEMO_BOARD[boardMode];

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="OPS"
        title="Carreira"
        credits={progress.credits}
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
                  <>
                    {opsDemo ? <DemoTag /> : null}
                    {claimable > 0 ? (
                      <span className="car-ready">
                        {claimable} pronta{claimable > 1 ? "s" : ""} para resgatar
                      </span>
                    ) : null}
                  </>
                }
              />
              <div className="car-ops-grid">
                <OpsCard kind="daily" ops={daily} now={now} onClaim={(o) => void claim(o)} />
                <OpsCard kind="weekly" ops={weekly} now={now} onClaim={(o) => void claim(o)} />
              </div>
            </>
          ) : null}

          {tab === "rank" ? <RankTab xp={progress.xp} /> : null}

          {tab === "season" ? (
            <SeasonTab
              season={seasonShown}
              demo={season === null}
              now={now}
              onBuy={() => void buyPass()}
              onShop={() => onNavigate("shop")}
            />
          ) : null}

          {tab === "board" ? (
            <BoardTab
              mode={boardMode}
              entries={boardShown}
              demo={boardDemo}
              selfId={playerId ?? null}
              selfCallsign={progress.callsign}
              onMode={setBoardMode}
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
