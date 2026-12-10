import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { medalIdFromMail } from "@afd/economy";
import { medalPublicPath } from "@afd/game-core";
import {
  claimAllMailApi,
  claimMailApi,
  fetchMail,
  loadErrorMessage,
  readMailApi,
  type MailBox,
  type MailRow,
  type Remote,
} from "./api/economyClient";
import "./mail.css";

const KIND_LABEL: Record<MailRow["kind"], string> = {
  system: "Comunicado",
  compensation: "Compensação",
  event: "Evento",
  gift: "Presente",
};

const REWARD_ICON: Partial<Record<MailRow["rewards"][number]["kind"], string>> = {
  credits: "/ui/currency/icon_cr.png",
  dc: "/ui/currency/icon_dc.png",
};

const tagOf = (m: MailRow) => (medalIdFromMail(m.id) ? "medal" : m.kind);
const tagLabel = (m: MailRow) => (medalIdFromMail(m.id) ? "Medalha" : KIND_LABEL[m.kind]);

function timeLeft(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return "expirada";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `expira em ${Math.floor(h / 24)}d`;
  if (h >= 1) return `expira em ${h}h`;
  return `expira em ${Math.max(1, Math.floor(ms / 60_000))}min`;
}

function sentAt(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

interface Props {
  token: string;
  onClose: () => void;
  /** Saldo atualizado depois de um resgate. */
  onWallet: (wallet: { credits: number; dashiCoins: number }) => void;
  /** Contagem de não lidas, para o badge da barra. */
  onUnread: (unread: number) => void;
}

/** Caixa de correio: comunicados, compensações, presentes e prêmios de evento. */
export function MailPanel({ token, onClose, onWallet, onUnread }: Props) {
  const [box, setBox] = useState<Remote<MailBox>>({ status: "loading" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const now = Date.now();

  const apply = useCallback(
    (next: MailBox) => {
      setBox({ status: "ready", data: next });
      onUnread(next.unread);
    },
    [onUnread],
  );

  const load = useCallback(async () => {
    setBox((b) => (b.status === "ready" ? b : { status: "loading" }));
    try {
      const next = await fetchMail(token);
      apply(next);
      setOpenId((id) => id ?? next.mail[0]?.id ?? null);
    } catch (e) {
      setBox({ status: "error", message: loadErrorMessage(e) });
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

  const mail = box.status === "ready" ? box.data.mail : [];
  const open = useMemo(() => mail.find((m) => m.id === openId) ?? null, [mail, openId]);
  const openMedal = open ? medalIdFromMail(open.id) : null;

  // Abrir uma carta sem recompensa = lida. Com recompensa, lida ao resgatar.
  useEffect(() => {
    if (!open || open.read || open.rewards.length) return;
    let cancelled = false;
    readMailApi(token, open.id)
      .then((next) => !cancelled && apply(next))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, token, apply]);

  const claim = async (id: string | "all") => {
    setBusy(id);
    setActionErr(null);
    try {
      const res = id === "all" ? await claimAllMailApi(token) : await claimMailApi(token, id);
      apply(res);
      onWallet(res.wallet);
      const labels =
        id === "all"
          ? (res.granted as { rewards: string[] }[]).flatMap((g) => g.rewards)
          : (res.granted as string[]);
      setFlash(labels.length ? `Recebido: ${labels.join(" · ")}` : "Nada para resgatar");
    } catch (e) {
      setActionErr(loadErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const claimable = box.status === "ready" ? box.data.claimable : 0;

  // Portal no body: o hub é animado (transform/filter), o que prenderia um
  // `position: fixed` no contexto dele, atrás do cartão de operações.
  return createPortal(
    <div className="mbx" role="dialog" aria-modal="true" aria-labelledby="mbx-title">
      <button type="button" className="mbx__scrim" aria-label="Fechar correio" onClick={onClose} />
      <section className="mbx__panel">
        <header className="mbx__head">
          <div>
            <span className="mbx__kicker">Central de mensagens</span>
            <h2 id="mbx-title" className="mbx__title">Correio</h2>
          </div>
          <div className="mbx__head-side">
            {claimable > 1 ? (
              <button
                type="button"
                className="mbx__btn mbx__btn--hot"
                data-sfx="confirm"
                disabled={busy !== null}
                onClick={() => void claim("all")}
              >
                {busy === "all" ? "Resgatando…" : `Resgatar tudo (${claimable})`}
              </button>
            ) : null}
            <button type="button" className="mbx__x" aria-label="Fechar" onClick={onClose}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
          </div>
        </header>

        {flash ? (
          <p className="mbx__flash" role="status" onAnimationEnd={() => setFlash(null)}>
            {flash}
          </p>
        ) : null}

        {box.status === "loading" ? (
          <p className="mbx__state">Carregando mensagens…</p>
        ) : box.status === "error" ? (
          <div className="mbx__state">
            <p>Não foi possível abrir o correio: {box.message}</p>
            <button type="button" className="mbx__btn" onClick={() => void load()}>
              Tentar de novo
            </button>
          </div>
        ) : box.status === "signedout" ? null : mail.length === 0 ? (
          <div className="mbx__state mbx__state--empty">
            <span className="mbx__empty-ico" aria-hidden>
              <Envelope />
            </span>
            <p>Nenhuma mensagem por enquanto.</p>
            <p className="mbx__soft">Compensações, presentes e prêmios de evento chegam aqui.</p>
          </div>
        ) : (
          <div className="mbx__body">
            <ul className="mbx__list">
              {mail.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`mbx__item${m.id === openId ? " is-on" : ""}${m.read ? "" : " is-unread"}`}
                    data-sfx="select"
                    onClick={() => setOpenId(m.id)}
                  >
                    <span className={`mbx__tag mbx__tag--${tagOf(m)}`}>{tagLabel(m)}</span>
                    <span className="mbx__item-title">{m.title}</span>
                    <span className="mbx__item-meta">
                      {sentAt(m.startsAt)}
                      {m.claimable ? <b className="mbx__pill">Resgatar</b> : null}
                      {m.claimed ? <span className="mbx__done">✓</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {open ? (
              <article className="mbx__read" key={open.id}>
                <span className={`mbx__tag mbx__tag--${tagOf(open)}`}>{tagLabel(open)}</span>
                {openMedal ? (
                  <img className="mbx__medal" src={medalPublicPath(openMedal)} alt="" width={132} height={132} />
                ) : null}
                <h3 className="mbx__read-title">{open.title}</h3>
                <p className="mbx__soft">
                  {sentAt(open.startsAt)}
                  {timeLeft(open.expiresAt, now) ? ` · ${timeLeft(open.expiresAt, now)}` : ""}
                </p>
                {open.body ? <p className="mbx__text">{open.body}</p> : null}

                {open.rewards.length ? (
                  <div className="mbx__rewards">
                    <span className="mbx__kicker">Anexos</span>
                    <ul>
                      {open.rewards.map((r, i) => (
                        <li key={i} className={open.claimed ? "is-claimed" : ""}>
                          {REWARD_ICON[r.kind] ? (
                            <img src={REWARD_ICON[r.kind]} alt="" width={22} height={22} />
                          ) : (
                            <span className="mbx__reward-dot" aria-hidden />
                          )}
                          {r.label}
                        </li>
                      ))}
                    </ul>
                    {open.claimed ? (
                      <p className="mbx__done-line">✓ Resgatado</p>
                    ) : (
                      <button
                        type="button"
                        className="mbx__btn mbx__btn--hot mbx__btn--wide"
                        data-sfx="confirm"
                        disabled={busy !== null}
                        onClick={() => void claim(open.id)}
                      >
                        {busy === open.id ? "Resgatando…" : "Resgatar anexos"}
                      </button>
                    )}
                    {actionErr ? <p className="mbx__err">{actionErr}</p> : null}
                  </div>
                ) : null}
              </article>
            ) : null}
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}

export function Envelope() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        d="M3.5 6.5h17v11h-17zM3.5 7l8.5 6.5L20.5 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}
