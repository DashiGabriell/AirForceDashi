import { useId } from "react";
import { LEGAL_MIN_AGE } from "@afd/economy";
import { LegalLink } from "./LegalModal";
import "./legal.css";

/** Caixa de aceite: sempre começa desmarcada. */
export function LegalConsent({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="lgl-consent">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <p>
        <label htmlFor={id}>Li e aceito os</label> <LegalLink doc="terms">Termos de Uso</LegalLink>, a{" "}
        <LegalLink doc="privacy">Política de Privacidade</LegalLink> e a{" "}
        <LegalLink doc="purchases">Política de Compras</LegalLink>.{" "}
        <label htmlFor={id}>
          Tenho {LEGAL_MIN_AGE} anos ou mais e, se for menor de 18, meu responsável autorizou.
        </label>
      </p>
    </div>
  );
}
