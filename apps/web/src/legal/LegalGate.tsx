import { useState } from "react";
import { createPortal } from "react-dom";
import { acceptTermsApi, authErrorMessage } from "../api/economyClient";
import { LegalConsent } from "./LegalConsent";
import "./legal.css";

interface Props {
  token: string;
  /** Convidado que recusa perde o progresso: o aviso muda. */
  guest: boolean;
  onAccepted: () => void;
  onDecline: () => void;
}

/** Bloqueia o jogo para quem ainda não aceitou a versão vigente. */
export function LegalGate({ token, guest, onAccepted, onDecline }: Props) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await acceptTermsApi(token);
      onAccepted();
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
    }
  };

  return createPortal(
    <div className="lgl lgl--gate">
      <section className="lgl__card lgl__card--gate panel panel--solid" role="alertdialog" aria-modal="true" aria-labelledby="lgl-gate-title">
        <span className="panel__corners panel__corners--solid" aria-hidden="true" />
        <header>
          <p className="lgl__kicker">ANTES DE DECOLAR</p>
          <h2 className="lgl__title" id="lgl-gate-title">
            Termos do jogo
          </h2>
        </header>
        <p className="lgl__lead">Para continuar jogando, leia e aceite os documentos abaixo.</p>
        <LegalConsent checked={checked} onChange={setChecked} />
        {error ? (
          <p className="lgl__error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="button" className="btn btn--primary" data-sfx="confirm" disabled={!checked || busy} onClick={() => void accept()}>
          {busy ? "Salvando…" : "Aceitar e continuar"}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" data-sfx="select" disabled={busy} onClick={onDecline}>
          {guest ? "Recusar e sair (apaga o acesso de convidado)" : "Recusar e sair"}
        </button>
      </section>
    </div>,
    document.body,
  );
}
