import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { claimDailyLoginApi, loadErrorMessage, type DailyView, type MailRewardRow } from "./api/economyClient";
import "./mail.css";
import "./daily.css";

const ICON: Partial<Record<MailRewardRow["kind"], string>> = {
  credits: "/ui/currency/icon_cr.png",
  dc: "/ui/currency/icon_dc.png",
};

interface Props {
  token: string;
  daily: DailyView;
  onClose: () => void;
  onDaily: (daily: DailyView) => void;
  /** Saldo novo e o XP de conta que o prêmio deu (casa de XP). */
  onWallet: (wallet: { credits: number; dashiCoins: number }, xpGained: number) => void;
}

/** Prêmio de login: ciclo de 7 dias, uma casa por dia. */
export function DailyLoginPanel({ token, daily, onClose, onDaily, onWallet }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [got, setGot] = useState<string[] | null>(null);
  const { login } = daily;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const claim = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await claimDailyLoginApi(token);
      setGot(res.granted);
      onDaily(res.daily);
      const xp = (login.calendar[res.day] ?? [])
        .filter((r) => r.kind === "xp")
        .reduce((sum, r) => sum + (r.amount ?? 0), 0);
      onWallet(res.wallet, xp);
    } catch (e) {
      setErr(loadErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="mbx" role="dialog" aria-modal="true" aria-labelledby="dly-title">
      <button type="button" className="mbx__scrim" aria-label="Fechar" onClick={onClose} />
      <section className="mbx__panel dly">
        <header className="mbx__head">
          <div>
            <span className="mbx__kicker">Bem-vindo de volta, piloto</span>
            <h2 id="dly-title" className="mbx__title">Prêmio diário</h2>
          </div>
          <button type="button" className="mbx__x" aria-label="Fechar" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
        </header>

        <div className="dly__body">
          <ol className="dly__grid">
            {login.calendar.map((rewards, i) => {
              const state =
                i < login.day || (i === login.day && login.claimedToday)
                  ? "done"
                  : i === login.day
                    ? "today"
                    : "next";
              return (
                <li key={i} className={`dly__cell is-${state}${i === 6 ? " is-big" : ""}`}>
                  <span className="dly__day">Dia {i + 1}</span>
                  <span className="dly__loot">
                    {rewards.map((r, j) => (
                      <span key={j} className="dly__reward">
                        {ICON[r.kind] ? (
                          <img src={ICON[r.kind]} alt="" width={26} height={26} />
                        ) : (
                          <span className="dly__xp" aria-hidden>
                            XP
                          </span>
                        )}
                        <b>{r.label}</b>
                      </span>
                    ))}
                  </span>
                  {state === "done" ? (
                    <span className="dly__check" aria-label="Resgatado">
                      ✓
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>

          <p className="mbx__soft dly__note">
            Cada dia que você entra avança uma casa — faltar não zera o ciclo. Renova à meia-noite (UTC).
          </p>

          {got ? (
            <p className="dly__got" role="status">
              Recebido: {got.join(" · ")}
            </p>
          ) : null}
          {err ? <p className="mbx__err">{err}</p> : null}

          {login.claimable ? (
            <button
              type="button"
              className="mbx__btn mbx__btn--hot mbx__btn--wide"
              data-sfx="confirm"
              disabled={busy}
              onClick={() => void claim()}
            >
              {busy ? "Resgatando…" : `Resgatar dia ${login.day + 1}`}
            </button>
          ) : (
            <button type="button" className="mbx__btn mbx__btn--wide" onClick={onClose}>
              Volte amanhã · Fechar
            </button>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        d="M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}
