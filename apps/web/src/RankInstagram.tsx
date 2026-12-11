import { useState } from "react";
import { instagramUrl } from "@afd/economy";
import { ApiError, reportInstagram } from "./api/economyClient";
import { InstagramIcon } from "./InstagramIcon";
import "./instagram.css";

/** @ de um piloto no ranking, com denúncia em dois toques. */
export function RankInstagram({
  handle,
  playerId,
  token,
}: {
  handle: string;
  playerId: string;
  /** null = não dá para denunciar (a própria linha ou sem sessão). */
  token: string | null;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "sending" | "done" | "failed" | "guest">("idle");

  async function report() {
    if (!token) return;
    if (step === "idle") {
      setStep("confirm");
      return;
    }
    setStep("sending");
    try {
      await reportInstagram(token, playerId);
      setStep("done");
    } catch (e) {
      setStep(e instanceof ApiError && e.code === "account_required" ? "guest" : "failed");
    }
  }

  const label = {
    idle: "!",
    confirm: "Denunciar?",
    sending: "…",
    done: "Denunciado",
    failed: "Falhou",
    guest: "Só com conta",
  }[step];

  return (
    <span className="rank-ig">
      <a className="rank-ig__link" href={instagramUrl(handle)} target="_blank" rel="noopener noreferrer" title={`Instagram: @${handle}`}>
        <InstagramIcon />
        <span>@{handle}</span>
      </a>
      {token ? (
        <button
          type="button"
          className={`rank-ig__report${step === "idle" ? "" : " is-open"}`}
          title="Denunciar este @"
          aria-label={step === "idle" ? `Denunciar o Instagram @${handle}` : label}
          disabled={step === "sending" || step === "done" || step === "guest"}
          onClick={() => void report()}
          onBlur={() => setStep((s) => (s === "confirm" ? "idle" : s))}
        >
          {label}
        </button>
      ) : null}
    </span>
  );
}
