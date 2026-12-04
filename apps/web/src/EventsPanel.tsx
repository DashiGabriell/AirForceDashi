import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  claimEventMissionApi,
  fetchEvents,
  loadErrorMessage,
  type EventMultipliers,
  type EventRow,
  type EventsView,
  type Remote,
} from "./api/economyClient";
import "./mail.css";
import "./events.css";

const MODE_LABEL: Record<string, string> = {
  checkpoint: "CheckPoint",
  antidrone: "Anti-Drone",
  freeflight: "Voo livre",
  attack: "Ataque",
  targetpractice: "Tiro ao alvo",
  tvt: "TvT",
};

/** "2x XP · 1,5x créditos" — só o que de fato multiplica. */
export function boostLabel(m: EventMultipliers): string {
  const fmt = (v: number) => `${String(Math.round(v * 100) / 100).replace(".", ",")}x`;
  const parts: string[] = [];
  if (m.xp > 1) parts.push(`${fmt(m.xp)} XP`);
  if (m.seasonXp > 1) parts.push(`${fmt(m.seasonXp)} XP de temporada`);
  if (m.credits > 1) parts.push(`${fmt(m.credits)} créditos`);
  return parts.join(" · ");
}

/** "termina em 2d 4h" / "começa em 5h". */
export function eventCountdown(iso: string, now: number, verb: "termina" | "começa"): string {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return verb === "termina" ? "encerrado" : "começando";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `${verb} em ${Math.floor(h / 24)}d ${h % 24}h`;
  if (h >= 1) return `${verb} em ${h}h`;
  return `${verb} em ${Math.max(1, Math.floor(ms / 60_000))}min`;
}

interface Props {
  token: string;
  onClose: () => void;
  onWallet: (wallet: { credits: number; dashiCoins: number }) => void;
  /** Lista atualizada (para o chip do menu). */
  onEvents: (view: EventsView) => void;
  /** O prêmio final foi para o correio: atualizar o badge. */
  onMailSent: () => void;
}

/** Eventos ao vivo: bônus, missões próprias e prêmio final (via correio). */
export function EventsPanel({ token, onClose, onWallet, onEvents, onMailSent }: Props) {
  const [view, setView] = useState<Remote<EventsView>>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const now = Date.now();

  const apply = useCallback(
    (next: EventsView) => {
      setView({ status: "ready", data: next });
      onEvents(next);
    },
    [onEvents],
  );

  const load = useCallback(async () => {
    setView((v) => (v.status === "ready" ? v : { status: "loading" }));
    try {
      apply(await fetchEvents(token));
    } catch (e) {
      setView({ status: "error", message: loadErrorMessage(e) });
    }
  }, [token, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const claim = async (eventId: string, missionId: string) => {
    const key = `${eventId}/${missionId}`;
    setBusy(key);
    setActionErr(null);
    try {
      const res = await claimEventMissionApi(token, eventId, missionId);
      apply(res.events);
      onWallet(res.wallet);
      const got = [
        res.credited ? `${res.credited} créditos` : null,
        res.xp ? `${res.xp} XP` : null,
      ].filter(Boolean);
      setFlash(
        res.finalMail
          ? `Recebido: ${got.join(" · ")} — prêmio final enviado ao correio!`
          : `Recebido: ${got.join(" · ") || "missão concluída"}`,
      );
      if (res.finalMail) onMailSent();
    } catch (e) {
      setActionErr(loadErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const data = view.status === "ready" ? view.data : null;
  const empty = data && !data.live.length && !data.upcoming.length;

  return createPortal(
    <div className="mbx" role="dialog" aria-modal="true" aria-labelledby="evp-title">
      <button type="button" className="mbx__scrim" aria-label="Fechar eventos" onClick={onClose} />
      <section className="mbx__panel evp">
        <header className="mbx__head">
          <div>
            <span className="mbx__kicker">Operações especiais</span>
            <h2 id="evp-title" className="mbx__title">Eventos</h2>
          </div>
          <button type="button" className="mbx__x" aria-label="Fechar" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
        </header>

        {flash ? (
          <p className="mbx__flash" role="status" onAnimationEnd={() => setFlash(null)}>
            {flash}
          </p>
        ) : null}
        {actionErr ? <p className="evp__err">{actionErr}</p> : null}

        {view.status === "loading" ? (
          <p className="mbx__state">Carregando eventos…</p>
        ) : view.status === "error" ? (
          <div className="mbx__state">
            <p>Não foi possível carregar os eventos: {view.message}</p>
            <button type="button" className="mbx__btn" onClick={() => void load()}>
              Tentar de novo
            </button>
          </div>
        ) : empty ? (
          <div className="mbx__state mbx__state--empty">
            <span className="mbx__empty-ico" aria-hidden>
              <Flare />
            </span>
            <p>Nenhum evento no momento.</p>
            <p className="mbx__soft">Fique de olho: eventos trazem bônus e missões exclusivas.</p>
          </div>
        ) : data ? (
          <div className="evp__body">
            {data.live.map((e) => (
              <EventCard key={e.id} e={e} now={now} busy={busy} onClaim={claim} />
            ))}
            {data.upcoming.length ? (
              <>
                <span className="mbx__kicker evp__section">Em breve</span>
                {data.upcoming.map((e) => (
                  <EventCard key={e.id} e={e} now={now} busy={busy} onClaim={claim} />
                ))}
              </>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>,
    document.body,
  );
}

function EventCard({
  e,
  now,
  busy,
  onClaim,
}: {
  e: EventRow;
  now: number;
  busy: string | null;
  onClaim: (eventId: string, missionId: string) => void;
}) {
  const boost = boostLabel(e.multipliers);
  const done = e.missions.filter((m) => m.claimed).length;
  return (
    <article className={`evp__card${e.live ? "" : " is-soon"}`}>
      <header className="evp__card-head">
        <div>
          <h3 className="evp__name">{e.name}</h3>
          <p className="mbx__soft">
            {e.live ? eventCountdown(e.endsAt, now, "termina") : eventCountdown(e.startsAt, now, "começa")}
            {e.modes?.length ? ` · ${e.modes.map((m) => MODE_LABEL[m] ?? m).join(", ")}` : " · todos os modos"}
          </p>
        </div>
        {boost ? <span className="evp__boost">{boost}</span> : null}
      </header>
      {e.description ? <p className="evp__desc">{e.description}</p> : null}

      {e.missions.length ? (
        <ul className="evp__missions">
          {e.missions.map((m) => {
            const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
            const key = `${e.id}/${m.id}`;
            return (
              <li key={m.id} className={m.claimed ? "is-claimed" : ""}>
                <div className="evp__m-main">
                  <span className="evp__m-title">{m.title}</span>
                  <span className="evp__bar" aria-hidden>
                    <i style={{ width: `${pct}%` }} />
                  </span>
                  <span className="evp__m-meta">
                    {Math.min(m.progress, m.target)}/{m.target}
                    {m.rewardCredits ? ` · ${m.rewardCredits} CR` : ""}
                    {m.rewardXp ? ` · ${m.rewardXp} XP` : ""}
                  </span>
                </div>
                {m.claimed ? (
                  <span className="mbx__done">✓</span>
                ) : m.claimable ? (
                  <button
                    type="button"
                    className="mbx__btn mbx__btn--hot"
                    data-sfx="confirm"
                    disabled={busy !== null}
                    onClick={() => onClaim(e.id, m.id)}
                  >
                    {busy === key ? "…" : "Resgatar"}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {e.finalRewards.length ? (
        <footer className="evp__final">
          <span className="mbx__kicker">
            Prêmio final {e.missions.length ? `· ${done}/${e.missions.length} missões` : ""}
          </span>
          <span className="evp__final-items">{e.finalRewards.map((r) => r.label).join(" · ")}</span>
          {e.finalSent ? <span className="evp__sent">✓ Enviado ao correio</span> : null}
        </footer>
      ) : null}
    </article>
  );
}

export function Flare() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        d="M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
