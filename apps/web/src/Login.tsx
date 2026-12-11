import { useId, useState, type FormEvent } from "react";
import {
  CALLSIGN_MAX,
  CALLSIGN_MIN,
  PASSWORD_MIN,
  isValidCallsign,
  isValidEmail,
  isValidPassword,
  normalizeCallsign,
  normalizeEmail,
} from "@afd/economy";
import {
  authErrorMessage,
  loginApi,
  registerApi,
  type Session,
} from "./api/economyClient";
import { MenuTop } from "./MenuTop";
import { LegalConsent } from "./legal/LegalConsent";
import "./auth.css";

export type AuthKind = "login" | "register";

interface Props {
  /** Token do guest atual: no cadastro, essa conta é promovida (mantém progresso). */
  guestToken?: string | null;
  defaultCallsign?: string;
  initialTab?: AuthKind;
  /** true = aberta de dentro do jogo (Config); false = tela inicial, sem sessão. */
  inSession?: boolean;
  onAuthenticated: (session: Session, kind: AuthKind) => void;
  /** Só na tela inicial: entrar sem conta. */
  onGuest?: () => void;
  guestBusy?: boolean;
  onBack?: () => void;
}

type Strength = 0 | 1 | 2 | 3;

function passwordStrength(pw: string): Strength {
  if (!pw) return 0;
  if (pw.length < PASSWORD_MIN) return 1;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  return pw.length >= 12 && classes >= 3 ? 3 : classes >= 2 ? 2 : 1;
}

const STRENGTH_LABEL = ["", "Fraca", "Boa", "Forte"] as const;

export function Login({
  guestToken = null,
  defaultCallsign = "",
  initialTab = "login",
  inSession = false,
  onAuthenticated,
  onGuest,
  guestBusy = false,
  onBack,
}: Props) {
  const uid = useId();
  const [tab, setTab] = useState<AuthKind>(initialTab);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [callsign, setCallsign] = useState(
    /^dashi-1$/i.test(defaultCallsign) ? "" : defaultCallsign,
  );
  const [showPw, setShowPw] = useState(false);
  /** Vale para o cadastro e para o convidado. */
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRegister = tab === "register";
  const strength = passwordStrength(password);
  const working = busy || guestBusy;

  const switchTab = (next: AuthKind) => {
    if (next === tab || working) return;
    setTab(next);
    setError(null);
    setConfirm("");
  };

  const validate = (): string | null => {
    if (!isValidEmail(normalizeEmail(email))) return "Informe um e-mail válido.";
    if (!isRegister) return password ? null : "Informe a senha.";
    if (!isValidCallsign(normalizeCallsign(callsign))) {
      return `Callsign: ${CALLSIGN_MIN} a ${CALLSIGN_MAX} caracteres (letras, números, _ ou -).`;
    }
    if (!isValidPassword(password)) {
      return `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
    }
    if (password !== confirm) return "As senhas não coincidem.";
    if (!accepted) return "Aceite os termos para criar a conta.";
    return null;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (working) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = isRegister
        ? await registerApi(
            {
              email: normalizeEmail(email),
              password,
              callsign: normalizeCallsign(callsign),
            },
            guestToken,
          )
        : await loginApi({ email: normalizeEmail(email), password });
      onAuthenticated(session, tab);
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
    }
  };

  const id = (name: string) => `${uid}-${name}`;

  const consent = (
    <LegalConsent
      checked={accepted}
      onChange={(v) => {
        setAccepted(v);
        setError(null);
      }}
    />
  );

  return (
    <>
      <MenuTop mode="brand" />

      <main className="auth-shell">
        <section
          className="auth-card panel panel--solid glitch-el"
          aria-labelledby={id("title")}
        >
          <span className="panel__corners panel__corners--solid" aria-hidden="true" />

          <header className="auth-card__head">
            <p className="auth-card__kicker">
              {inSession ? "CONTA" : "ACESSO · PILOTO"}
            </p>
            <h1 className="auth-card__title" id={id("title")}>
              {isRegister ? "Criar conta" : "Entrar"}
            </h1>
          </header>

          <div className="auth-tabs" role="tablist" aria-label="Acesso">
            {(
              [
                ["login", "Entrar"],
                ["register", "Criar conta"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`auth-tabs__item${tab === key ? " is-on" : ""}`}
                data-sfx="select"
                onClick={() => switchTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <form className="auth-form" onSubmit={submit} noValidate>
            {isRegister ? (
              <div className="field">
                <label className="auth-label" htmlFor={id("callsign")}>
                  Callsign
                </label>
                <input
                  id={id("callsign")}
                  className="input"
                  type="text"
                  name="callsign"
                  autoComplete="nickname"
                  maxLength={CALLSIGN_MAX}
                  placeholder="VIPER-1"
                  value={callsign}
                  onChange={(e) => setCallsign(e.target.value)}
                  spellCheck={false}
                  autoCapitalize="off"
                />
              </div>
            ) : null}

            <div className="field">
              <label className="auth-label" htmlFor={id("email")}>
                E-mail
              </label>
              <input
                id={id("email")}
                className="input"
                type="email"
                name="email"
                autoComplete="username"
                inputMode="email"
                placeholder="piloto@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                spellCheck={false}
                autoCapitalize="off"
                autoFocus
              />
            </div>

            <div className="field">
              <label className="auth-label" htmlFor={id("password")}>
                Senha
              </label>
              <div className="auth-pw">
                <input
                  id={id("password")}
                  className="input"
                  type={showPw ? "text" : "password"}
                  name="password"
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  placeholder={isRegister ? `mínimo ${PASSWORD_MIN} caracteres` : "••••••••"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={isRegister ? id("pw-hint") : undefined}
                />
                <button
                  type="button"
                  className="auth-pw__toggle"
                  data-sfx="toggle"
                  aria-pressed={showPw}
                  onClick={() => setShowPw((v) => !v)}
                >
                  {showPw ? "Ocultar" : "Mostrar"}
                </button>
              </div>
              {isRegister ? (
                <div className="auth-strength" id={id("pw-hint")}>
                  <span
                    className={`auth-strength__bar is-${strength}`}
                    aria-hidden="true"
                  />
                  <span className="auth-strength__label">
                    {strength ? STRENGTH_LABEL[strength] : `Mínimo ${PASSWORD_MIN} caracteres`}
                  </span>
                </div>
              ) : null}
            </div>

            {isRegister ? (
              <div className="field">
                <label className="auth-label" htmlFor={id("confirm")}>
                  Confirmar senha
                </label>
                <input
                  id={id("confirm")}
                  className="input"
                  type={showPw ? "text" : "password"}
                  name="confirm"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
            ) : null}

            {isRegister ? consent : null}

            {error ? (
              <p className="auth-error" role="alert">
                {error}
              </p>
            ) : null}

            {isRegister && guestToken ? (
              <p className="auth-note">
                Seu progresso de convidado (Credits e frota) será mantido na nova conta.
              </p>
            ) : null}
            {!isRegister && inSession && guestToken ? (
              <p className="auth-note auth-note--warn">
                Entrar em outra conta troca o progresso de convidado atual.
              </p>
            ) : null}

            <button
              type="submit"
              className="btn btn--primary auth-submit"
              data-sfx="confirm"
              disabled={working}
            >
              {busy
                ? isRegister
                  ? "Criando…"
                  : "Entrando…"
                : isRegister
                  ? "Criar conta"
                  : "Entrar"}
            </button>
          </form>

          {onGuest ? (
            <>
              <div className="auth-sep" aria-hidden="true">
                <span>ou</span>
              </div>
              {isRegister ? null : consent}
              <button
                type="button"
                className="btn btn--ghost auth-guest"
                data-sfx="select"
                disabled={working}
                onClick={() =>
                  accepted ? onGuest() : setError("Aceite os termos para jogar como convidado.")
                }
              >
                {guestBusy ? "Conectando…" : "Jogar como convidado"}
              </button>
              <p className="auth-foot">
                Convidados podem criar uma conta depois, em Config → Conta.
              </p>
            </>
          ) : null}

          {onBack ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm auth-back"
              data-sfx="select"
              disabled={working}
              onClick={onBack}
            >
              ← Voltar
            </button>
          ) : null}
        </section>
      </main>
    </>
  );
}
