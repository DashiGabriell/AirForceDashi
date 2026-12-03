import { useEffect, useState } from "react";
import type { OperationRow } from "./api/economyClient";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";

interface Props {
  credits: number;
  dashiCoins?: number;
  opsReady?: number;
  /** Operações diárias da conta; null = sem conta (mostra exemplo). */
  dailyOps?: OperationRow[] | null;
  callsign?: string;
  rank?: string;
  level?: number;
  avatarId?: number;
  onPlay: () => void;
  onNavigate: (hub: HubId) => void;
}

/** Espelho fiel de reestilo/telas/main-menu.html (+ SFX/glitch via HubFx) */
export function MainMenu({
  credits,
  dashiCoins = 0,
  opsReady = 0,
  dailyOps = null,
  callsign = "DASHI-1",
  rank = "Cadete",
  level = 1,
  avatarId = 0,
  onPlay,
  onNavigate,
}: Props) {
  return (
    <>
      <MenuTop
        mode="brand"
        credits={credits}
        dashiCoins={dashiCoins}
        opsReady={opsReady}
        callsign={callsign}
        rank={rank}
        level={level}
        avatarId={avatarId}
        showPilot
        showOpsBadge
        onNavigate={onNavigate}
        onOps={() => onNavigate("career")}
      />

      <main className="menu-shell">
        <nav className="menu-rail" aria-label="Menu principal">
          <button
            type="button"
            className="rail-item rail-item--primary is-on glitch-el"
            data-sfx="confirm"
            onClick={onPlay}
            onMouseEnter={(e) => {
              e.currentTarget.parentElement
                ?.querySelectorAll(".rail-item")
                .forEach((el) => el.classList.remove("is-on"));
              e.currentTarget.classList.add("is-on");
            }}
          >
            <span className="rail-item__bar" aria-hidden="true" />
            <span className="rail-item__label">Jogar</span>
            <span className="rail-item__hint">Pré-partida · modos</span>
          </button>

          <div className="rail-divider" aria-hidden="true" />

          {(
            [
              ["hangar", "Hangar"],
              ["career", "Carreira"],
              ["shop", "Loja"],
              ["profile", "Perfil"],
              ["settings", "Config"],
            ] as const
          ).map(([hub, label]) => (
            <button
              key={hub}
              type="button"
              className="rail-item glitch-el"
              data-sfx="select"
              onClick={() => onNavigate(hub)}
              onMouseEnter={(e) => {
                e.currentTarget.parentElement
                  ?.querySelectorAll(".rail-item")
                  .forEach((el) => el.classList.remove("is-on"));
                e.currentTarget.classList.add("is-on");
              }}
            >
              <span className="rail-item__bar" aria-hidden="true" />
              <span className="rail-item__label">{label}</span>
            </button>
          ))}
        </nav>

        <OpsCard ops={dailyOps} onOpen={() => onNavigate("career")} />
      </main>

      <footer className="menu-foot">
        <p className="menu-foot__meta">
          v0.8.1-ensaio · pacific islands · last light
        </p>
        <p className="menu-foot__hint ds-audio-hint">
          Clique em qualquer controle para armar o áudio do cockpit.
        </p>
      </footer>
    </>
  );
}

// ── Cartão de operações diárias ───────────────────────────────────────

function nextLocalMidnight(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

const pad = (n: number) => String(n).padStart(2, "0");
function clock(toMs: number, now: number): string {
  const s = Math.max(0, Math.floor((toMs - now) / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Exemplo quando não há conta conectada. */
function demoDaily(now: number): OperationRow[] {
  const resetsAt = new Date(nextLocalMidnight(now)).toISOString();
  const row = (id: string, title: string, progress: number, target: number, cr: number, xp: number, isBonus = false): OperationRow => ({
    id,
    kind: "daily",
    title,
    progress,
    target,
    rewardCredits: cr,
    rewardXp: xp,
    complete: progress >= target,
    claimed: false,
    claimable: progress >= target,
    resetsAt,
    isBonus,
  });
  return [
    row("d1", "Complete 3 checkpoints", 3, 3, 150, 60),
    row("d2", "Vença 1 partida Anti-Drone", 1, 1, 120, 50),
    row("d3", "Voe com 2 aeronaves", 1, 2, 100, 40),
    row("d4", "Bônus diário", 2, 3, 250, 100, true),
  ];
}

function OpsCard({ ops, onOpen }: { ops: OperationRow[] | null; onOpen: () => void }) {
  const now = useNow();
  const demo = ops === null || ops.length === 0;
  const rows = demo ? demoDaily(now) : ops;
  const regular = rows.filter((o) => !o.isBonus);
  const bonus = rows.find((o) => o.isBonus) ?? null;
  const ready = rows.filter((o) => o.claimable && !o.claimed);
  const done = rows.filter((o) => o.complete || o.claimed).length;
  const allClaimed = rows.length > 0 && rows.every((o) => o.claimed);
  const readyCr = ready.reduce((s, o) => s + o.rewardCredits, 0);
  const readyXp = ready.reduce((s, o) => s + o.rewardXp, 0);
  const resetMs = rows[0] ? Date.parse(rows[0].resetsAt) : nextLocalMidnight(now);
  const resetAt = Number.isFinite(resetMs) ? resetMs : nextLocalMidnight(now);
  const urgent = resetAt - now < 2 * 3600 * 1000;
  const state = ready.length > 0 ? "ready" : allClaimed ? "done" : "active";
  const title = state === "ready" ? "Recompensas prontas" : state === "done" ? "Dia cumprido" : "Daily em andamento";

  return (
    <aside className={`ops-brief is-${state}`} aria-label="Operações diárias">
      <span className="ops-brief__scan" aria-hidden />
      <header className="ops-brief__head">
        <p className="ops-brief__kicker">
          <span className="ops-brief__dot" aria-hidden />
          Operações diárias
        </p>
        {demo ? <span className="ops-brief__demo">exemplo</span> : null}
      </header>
      <h2 className="ops-brief__title">{title}</h2>
      <p className="ops-brief__sum">
        <strong>{done}</strong>/{rows.length} concluídas
        {ready.length > 0 ? (
          <>
            {" "}· <em>{ready.length} para resgatar</em>
          </>
        ) : null}
      </p>

      <ul className="ops-brief__list">
        {regular.slice(0, 3).map((o) => {
          const pct = Math.min(100, (o.progress / Math.max(1, o.target)) * 100);
          const st = o.claimed ? "claimed" : o.claimable ? "ready" : "active";
          return (
            <li key={o.id} className={`ops-brief__op is-${st}`}>
              <span className="ops-brief__check" aria-hidden>
                {st !== "active" ? (
                  <svg viewBox="0 0 16 16">
                    <path d="m3 8.5 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" />
                  </svg>
                ) : null}
              </span>
              <span className="ops-brief__op-body">
                <span className="ops-brief__op-title">{o.title}</span>
                <span className="ops-brief__bar">
                  <span style={{ width: `${pct}%` }} />
                </span>
              </span>
              <span className="ops-brief__op-n">
                {Math.min(o.progress, o.target)}/{o.target}
              </span>
            </li>
          );
        })}
      </ul>

      {bonus ? (
        <div className="ops-brief__bonus">
          <span>Bônus diário</span>
          <span className="ops-brief__pips" aria-label={`${Math.min(bonus.progress, bonus.target)} de ${bonus.target}`}>
            {Array.from({ length: bonus.target }, (_, i) => (
              <i key={i} className={i < bonus.progress ? "is-on" : ""} />
            ))}
          </span>
        </div>
      ) : null}

      <div className="ops-brief__foot">
        <span className={`ops-brief__timer${urgent ? " is-urgent" : ""}`}>
          <small>Renova em</small>
          {clock(resetAt, now)}
        </span>
        {ready.length > 0 ? (
          <span className="ops-brief__loot">
            <img src="/ui/currency/icon_cr.png" alt="" />+{readyCr.toLocaleString("pt-BR")}
            <b>+{readyXp} XP</b>
          </span>
        ) : null}
      </div>

      <button type="button" className="ops-brief__cta" data-sfx="select" onClick={onOpen}>
        {state === "ready" ? "Resgatar na Carreira" : "Abrir operações"}
        <span aria-hidden>›</span>
      </button>
    </aside>
  );
}
