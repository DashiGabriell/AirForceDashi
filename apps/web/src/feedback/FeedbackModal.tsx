import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { FEEDBACK_LIMITS, validateFeedbackForm, type FeedbackForm } from "@afd/economy";
import { loadApiToken } from "../api/economyClient";
import { GAME_VERSION } from "../version";
import { FeedbackFields, type FeedbackValues } from "./FeedbackFields";
import { closeFeedback, feedbackIsOpen, subscribeFeedback } from "./openFeedback";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");

function authHeader(): Record<string, string> {
  const token = loadApiToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function errorText(code: string): string {
  if (code === "too_many") return "Você já enviou vários feedbacks agora. Tente de novo mais tarde.";
  if (code === "feedback_closed") return "O formulário está fechado no momento.";
  if (code === "invalid:message") return `Escreva pelo menos ${FEEDBACK_LIMITS.messageMin} caracteres.`;
  if (code === "invalid:category") return "O formulário mudou. Feche e abra de novo.";
  return "Não foi possível enviar. Confira sua conexão e tente de novo.";
}

/** Modal de feedback, montado uma vez ao lado do jogo. */
export function FeedbackModal() {
  const open = useSyncExternalStore(subscribeFeedback, feedbackIsOpen);
  return open ? createPortal(<Dialog />, document.body) : null;
}

function Dialog() {
  const [form, setForm] = useState<FeedbackForm | "loading" | "closed" | "error">("loading");
  /** null enquanto não se sabe: não mostra o aviso de convidado à toa. */
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [values, setValues] = useState<FeedbackValues>({ category: "", message: "", rating: null, answers: [] });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/feedback/form`);
        if (!res.ok) throw new Error(String(res.status));
        const next = validateFeedbackForm(((await res.json()) as { form: unknown }).form);
        if (!alive) return;
        setForm(next.enabled ? next : "closed");
        setValues((v) => ({ ...v, category: next.categories[0]! }));
      } catch {
        if (alive) setForm("error");
      }
    })();
    void (async () => {
      const headers = authHeader();
      if (!headers.Authorization) return setRegistered(false);
      const res = await fetch(`${API_BASE}/me`, { headers }).catch(() => null);
      if (!res?.ok || !alive) return;
      setRegistered(((await res.json()) as { registered?: boolean }).registered === true);
    })();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeFeedback();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (values.message.trim().length < FEEDBACK_LIMITS.messageMin) return setError(errorText("invalid:message"));
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({
          ...values,
          context: {
            screen: [...(document.querySelector(".shell.tela")?.classList ?? [])].find((c) => c.startsWith("tela--")) ?? "",
            version: GAME_VERSION,
            userAgent: navigator.userAgent,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
          },
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errorText(body.error ?? ""));
        return;
      }
      setSent(true);
    } catch {
      setError(errorText(""));
    } finally {
      setSending(false);
    }
  };

  const ready = typeof form === "object";
  return (
    // Digitar aqui não pode disparar atalhos do menu.
    <div
      className="fdb"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fdb-title"
      onKeyDown={(e) => {
        if (e.key !== "Escape") e.stopPropagation();
      }}
    >
      <button
        type="button"
        className="fdb__scrim"
        aria-label="Fechar"
        // Clique fora não joga fora o que já foi escrito.
        onClick={() => (sent || !values.message.trim() ? closeFeedback() : undefined)}
      />
      <form className="fdb__panel" onSubmit={(e) => void send(e)}>
        <header className="fdb__head">
          <div>
            <span className="fdb__kicker">Feedback</span>
            <h2 className="fdb__title" id="fdb-title">
              {ready ? form.title : "Fale com a gente"}
            </h2>
          </div>
          <button type="button" className="fdb__close" aria-label="Fechar" data-sfx="back" onClick={closeFeedback}>
            ✕
          </button>
        </header>
        <div className="fdb__body">
          {sent && ready ? (
            <p className="fdb__done">{form.thanks}</p>
          ) : form === "loading" ? (
            <p className="fdb__intro">Carregando…</p>
          ) : form === "closed" ? (
            <p className="fdb__intro">O formulário está fechado no momento.</p>
          ) : form === "error" ? (
            <p className="fdb__intro">Não foi possível abrir o formulário. Tente de novo daqui a pouco.</p>
          ) : (
            <>
              {form.intro ? <p className="fdb__intro">{form.intro}</p> : null}
              <FeedbackFields form={form} values={values} onChange={setValues} />
              {registered === false && form.guestNote ? <p className="fdb__note">{form.guestNote}</p> : null}
            </>
          )}
        </div>
        <footer className="fdb__foot">
          {error ? (
            <p className="fdb__error" role="alert">
              {error}
            </p>
          ) : null}
          {ready && !sent ? (
            <button type="submit" className="fdb__btn fdb__btn--hot" disabled={sending} data-sfx="confirm">
              {sending ? "Enviando…" : "Enviar"}
            </button>
          ) : (
            <button type="button" className="fdb__btn" onClick={closeFeedback} data-sfx="back">
              Fechar
            </button>
          )}
        </footer>
      </form>
    </div>
  );
}
