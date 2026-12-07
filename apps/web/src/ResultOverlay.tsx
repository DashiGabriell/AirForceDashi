import type { MissionRewardDto } from "@afd/shared-types";
import { challengeFor, type ChallengeMatchResult } from "@afd/economy";
import { aircraftFromId, aircraftLabel } from "@afd/game-core";
import { HubFx } from "./HubFx";
import { MenuTop } from "./MenuTop";

interface Props {
  reward: MissionRewardDto;
  /** Desafio de aeronave que andou nesta partida (null = nenhum). */
  challenge?: ChallengeMatchResult | null;
  credits?: number;
  dashiCoins?: number;
  /** When set (cleared checkpoint with a following level), shows "Próximo nível". */
  nextLevel?: number | null;
  onNextLevel?: () => void;
  onRetry: () => void;
  onMenu: () => void;
  onHangar?: () => void;
  onModes?: () => void;
}

/** Linha do desafio: caça, objetivo e o contador antes → depois. */
function ChallengeLine({ result }: { result: ChallengeMatchResult }) {
  const plane = aircraftFromId(result.aircraftId);
  const name = plane != null ? aircraftLabel(plane) : result.aircraftId.toUpperCase();
  const def = challengeFor(result.aircraftId);
  const pct = Math.min(100, (result.after / Math.max(1, result.target)) * 100);
  const from = Math.min(100, (result.before / Math.max(1, result.target)) * 100);
  return (
    <article
      className={`aar-challenge${result.unlocked ? " is-unlocked" : ""}`}
      aria-label={`Desafio ${name}`}
    >
      <p className="aar-challenge__kicker">
        {result.unlocked ? "Caça liberado" : "Desafio de aeronave"}
      </p>
      <div className="aar-challenge__row">
        <strong className="aar-challenge__name">{name}</strong>
        <span className="aar-challenge__count">
          {result.before} → <b>{result.after}</b> / {result.target} {result.unit}
        </span>
      </div>
      <div className="aar-challenge__bar" aria-hidden>
        <span className="aar-challenge__from" style={{ width: `${from}%` }} />
        <span className="aar-challenge__fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="aar-challenge__note">
        {result.unlocked
          ? "Já está no hangar, com o emblema de conquista."
          : (def?.title ?? "Continue voando")}
      </p>
    </article>
  );
}

export function ResultOverlay({
  reward,
  challenge = null,
  credits = 0,
  dashiCoins = 0,
  nextLevel = null,
  onNextLevel,
  onRetry,
  onMenu,
  onHangar,
  onModes,
}: Props) {
  const canAdvance =
    reward.won &&
    (reward.mode === "checkpoint" || reward.mode === "targetpractice") &&
    nextLevel != null &&
    onNextLevel != null;
  return (
    <div className="tela tela--hub tela--result result-overlay">
      <HubFx screenKey="result">
      <MenuTop
        mode="hub"
        kicker="AFTER ACTION"
        title="Resultado"
        credits={credits}
        dashiCoins={dashiCoins}
        backLabel="← HUD"
        onBack={onRetry}
      />

      <main className="aar-shell glitch-el">
        <section className="aar-hero">
          <p className="aar-hero__kicker">
            {reward.mode.toUpperCase()} · Lv {reward.level} ·{" "}
            {reward.callsign.toUpperCase()}
          </p>
          <h2 className="aar-hero__title">{reward.won ? "CLEAR" : "FAIL"}</h2>
          <div className="aar-hero__accent" />
          <div className="aar-hero__claim">
            <span className={`tag ${reward.won ? "tag--ok" : "tag--warn"}`}>
              {reward.won ? "REIVINDICAR" : "SEM CLAIM"}
            </span>
            <span className="meta">
              +{reward.creditsPreview} CR · +{reward.xpPreview} XP
            </span>
          </div>
          {challenge ? <ChallengeLine result={challenge} /> : null}
        </section>

        <section className="aar-stats" aria-label="Recompensas">
          <article className="aar-stat">
            <span className="aar-stat__label">Credits</span>
            <strong className="aar-stat__value">+{reward.creditsPreview}</strong>
          </article>
          <article className="aar-stat">
            <span className="aar-stat__label">XP</span>
            <strong className="aar-stat__value">+{reward.xpPreview}</strong>
          </article>
          <article className="aar-stat">
            <span className="aar-stat__label">Tempo restante</span>
            <strong className="aar-stat__value">
              {reward.timeLeftSec != null
                ? `${reward.timeLeftSec.toFixed(1)}s`
                : "—"}
            </strong>
          </article>
          <article className="aar-stat">
            <span className="aar-stat__label">
              {reward.kills != null ? "Kills" : "Daily"}
            </span>
            <strong className="aar-stat__value">
              {reward.kills != null ? reward.kills : "2/3"}
            </strong>
          </article>
        </section>

        <nav className="aar-actions" aria-label="Próximos passos">
          {canAdvance ? (
            <button
              type="button"
              className="btn btn--primary"
              data-sfx="confirm"
              onClick={onNextLevel}
            >
              Próximo nível · Lv {nextLevel}
            </button>
          ) : null}
          <button
            type="button"
            className={canAdvance ? "btn btn--ghost" : "btn btn--primary"}
            data-sfx={canAdvance ? "select" : "confirm"}
            onClick={onRetry}
          >
            Jogar de novo
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            data-sfx="select"
            onClick={onModes ?? onMenu}
          >
            Trocar modo
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            data-sfx="select"
            onClick={onHangar ?? onMenu}
          >
            Hangar
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            data-sfx="select"
            onClick={onMenu}
          >
            Menu
          </button>
        </nav>
      </main>
      </HubFx>
    </div>
  );
}
