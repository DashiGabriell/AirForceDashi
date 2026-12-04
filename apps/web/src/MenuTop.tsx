import { xpProgress } from "@afd/economy";
import { avatarPublicPath, clampAvatarId } from "@afd/game-core";
import type { HubId } from "./HubNav";
import { Envelope } from "./MailPanel";
import { CalendarIcon } from "./DailyLoginPanel";
import { Flare, boostLabel } from "./EventsPanel";
import type { LiveEventChip } from "./api/economyClient";

function fmt(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString("pt-BR");
}

interface Props {
  /** Brand wordmark (main menu) OR back + title (hubs). */
  mode: "brand" | "hub";
  kicker?: string;
  title?: string;
  credits?: number;
  dashiCoins?: number;
  opsReady?: number;
  callsign?: string;
  rank?: string;
  level?: number;
  /** XP total: com ele o chip mostra o progresso até o próximo nível. */
  xp?: number | undefined;
  avatarId?: number;
  showPilot?: boolean;
  showAudio?: boolean;
  /** Quando true, mostra o badge mesmo com 0 (main-menu.html sempre tem o chip). */
  showOpsBadge?: boolean;
  versionChip?: string;
  roomChip?: string;
  backLabel?: string;
  onBack?: (() => void) | undefined;
  onNavigate?: ((hub: HubId) => void) | undefined;
  onOps?: (() => void) | undefined;
  /** Mostra o botão do correio (só com sessão na API). */
  onMail?: (() => void) | undefined;
  mailUnread?: number;
  /** Eventos ao vivo: mostra o chip quando há algum. */
  liveEvents?: LiveEventChip[];
  onEvents?: (() => void) | undefined;
  /** Prêmio de login de hoje ainda não resgatado: mostra o chip. */
  onDailyLogin?: (() => void) | undefined;
}

export function MenuTop({
  mode,
  kicker = "HUB",
  title = "",
  credits,
  dashiCoins,
  opsReady = 0,
  callsign = "DASHI-1",
  rank = "Cadete",
  level = 1,
  xp,
  avatarId = 0,
  showPilot = false,
  showAudio = true,
  showOpsBadge = false,
  versionChip,
  roomChip,
  backLabel = "← Menu",
  onBack,
  onNavigate,
  onOps,
  onMail,
  mailUnread = 0,
  liveEvents = [],
  onEvents,
  onDailyLogin,
}: Props) {
  const avatar = avatarPublicPath(clampAvatarId(avatarId));
  const prog = xp != null ? xpProgress(xp) : null;
  const lv = prog ? prog.level : Math.max(1, Math.floor(level));
  const rankLine = `${prog ? prog.rank : rank} · Lv ${lv}`;
  const xpPct = prog && prog.need > 0 ? Math.min(100, (prog.into / prog.need) * 100) : 0;
  const showOps = showOpsBadge || opsReady > 0;

  return (
    <header className="menu-top">
      {mode === "brand" ? (
        <div className="menu-top__brand">
          <img
            className="menu-top__logo"
            src="/ui/logo.png"
            alt="Air Force Dashi"
          />
        </div>
      ) : (
        <div className="menu-top__left">
          {onBack ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm glitch-el"
              data-sfx="select"
              onClick={onBack}
            >
              {backLabel}
            </button>
          ) : null}
          <div className="pre-title glitch-el">
            <span className="pre-title__kicker">{kicker}</span>
            <h1 className="pre-title__name">{title}</h1>
          </div>
        </div>
      )}

      <div className="menu-top__right">
        {roomChip ? (
          <div className="menu__chip glitch-el">{roomChip}</div>
        ) : null}
        {credits != null ? (
          <div
            className="menu__chip menu__chip--currency glitch-el"
            aria-label={`Credits ${fmt(credits)}`}
          >
            <span className="menu__chip-icon-wrap" aria-hidden>
              <img
                className="menu__chip-icon"
                src="/ui/currency/icon_cr.png"
                alt=""
                width={26}
                height={26}
                draggable={false}
              />
            </span>
            <span>{fmt(credits)}</span>
          </div>
        ) : null}
        {dashiCoins != null ? (
          <div
            className="menu__chip menu__chip--currency glitch-el"
            aria-label={`Dashi Coins ${fmt(dashiCoins)}`}
          >
            <span className="menu__chip-icon-wrap" aria-hidden>
              <img
                className="menu__chip-icon"
                src="/ui/currency/icon_dc.png"
                alt=""
                width={26}
                height={26}
                draggable={false}
              />
            </span>
            <span>{fmt(dashiCoins)}</span>
          </div>
        ) : null}
        {versionChip ? (
          <div className="menu__chip glitch-el">{versionChip}</div>
        ) : null}
        {showOps ? (
          <button
            type="button"
            className="menu__badge glitch-el"
            data-sfx="confirm"
            onClick={() => {
              onOps?.();
              onNavigate?.("career");
            }}
          >
            {opsReady} {opsReady === 1 ? "missão" : "missões"}
          </button>
        ) : null}
        {onDailyLogin ? (
          <button
            type="button"
            className="dly-chip glitch-el"
            data-sfx="select"
            title="Prêmio diário disponível"
            onClick={onDailyLogin}
          >
            <CalendarIcon />
            <span className="dly-chip__label">Prêmio diário</span>
          </button>
        ) : null}
        {onEvents && liveEvents.length ? (
          <button
            type="button"
            className="evt-chip glitch-el"
            data-sfx="select"
            title={liveEvents.map((e) => `${e.name}${boostLabel(e.multipliers) ? ` — ${boostLabel(e.multipliers)}` : ""}`).join(" | ")}
            onClick={onEvents}
          >
            <Flare />
            <span className="evt-chip__label">
              {liveEvents.length > 1
                ? `${liveEvents.length} eventos`
                : boostLabel(liveEvents[0]!.multipliers) || "Evento"}
            </span>
          </button>
        ) : null}
        {onMail ? (
          <button
            type="button"
            className="mail-btn glitch-el"
            data-sfx="select"
            aria-label={
              mailUnread > 0 ? `Correio, ${mailUnread} não lidas` : "Correio"
            }
            title="Correio"
            onClick={onMail}
          >
            <Envelope />
            {mailUnread > 0 ? (
              <span className="mail-btn__count" aria-hidden>
                {mailUnread > 9 ? "9+" : mailUnread}
              </span>
            ) : null}
          </button>
        ) : null}
        {showPilot ? (
          <button
            type="button"
            className="pilot-chip glitch-el"
            data-sfx="select"
            aria-label={
              prog
                ? `Perfil — ${rankLine}, ${fmt(prog.into)} de ${fmt(prog.need)} XP`
                : "Perfil"
            }
            title={prog ? `${fmt(prog.into)} / ${fmt(prog.need)} XP até o Lv ${lv + 1}` : undefined}
            onClick={() => onNavigate?.("profile")}
          >
            <img
              className="pilot-chip__avatar"
              src={avatar}
              alt=""
              width={34}
              height={34}
              draggable={false}
            />
            <span className="pilot-chip__text">
              <span className="pilot-chip__name">{callsign.toUpperCase()}</span>
              <span className="pilot-chip__rank">{rankLine}</span>
              {prog ? (
                <span className="pilot-chip__xp" aria-hidden>
                  <span className="pilot-chip__bar">
                    <i style={{ width: `${xpPct}%` }} />
                  </span>
                  <span className="pilot-chip__xpv">
                    {fmt(prog.into)}
                    <small>/{fmt(prog.need)} XP</small>
                  </span>
                </span>
              ) : null}
            </span>
          </button>
        ) : null}
        {showAudio ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm btn--icon glitch-el"
            data-audio-toggle
            data-sfx="toggle"
            aria-pressed="false"
            title="Áudio"
          >
            ♪
          </button>
        ) : null}
      </div>
    </header>
  );
}
