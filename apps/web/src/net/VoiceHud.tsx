import { useEffect, useState, type PointerEvent } from "react";
import type { PlayerInfo, VoiceChannel } from "@afd/net-protocol";
import { PTT_PROX_LABEL, PTT_TEAM_LABEL, type VoiceChat, type VoiceState } from "./VoiceChat";

/**
 * In flight: who is talking now (team radio or an enemy close by), our own
 * transmit lights, and push-to-talk buttons on touch screens.
 */
export function VoiceHud({
  voice,
  state,
  players,
}: {
  voice: VoiceChat | null;
  state: VoiceState;
  players: readonly PlayerInfo[];
}) {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  if (!state.teamOn && !state.proxOn) return null;
  const talking = state.talking
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is PlayerInfo => !!p);

  const ptt = (ch: VoiceChannel, down: boolean) => (e: PointerEvent) => {
    e.preventDefault();
    voice?.setPtt(ch, down);
  };
  const pttButton = (ch: VoiceChannel, label: string, on: boolean) => (
    <button
      type="button"
      className={`voice-ptt voice-ptt--${ch}${on ? " is-on" : ""}`}
      onPointerDown={ptt(ch, true)}
      onPointerUp={ptt(ch, false)}
      onPointerCancel={ptt(ch, false)}
      onPointerLeave={ptt(ch, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="voice-hud" aria-live="polite">
        {state.teamOn ? (
          <span className={`voice-hud__tx${state.transmitting ? " is-on" : ""}`}>
            {state.transmitting ? "● TX RÁDIO" : `RÁDIO · segure ${PTT_TEAM_LABEL}`}
          </span>
        ) : null}
        {state.proxOn ? (
          <span className={`voice-hud__tx voice-hud__tx--prox${state.transmittingProx ? " is-on" : ""}`}>
            {state.transmittingProx ? "● FALANDO AO REDOR" : `PROXIMIDADE · segure ${PTT_PROX_LABEL}`}
          </span>
        ) : null}
        {talking.map((p) => {
          const near = state.proxTalking.includes(p.id);
          return (
            <span
              key={p.id}
              className={`voice-hud__who voice-hud__who--${p.team === 0 ? "blue" : "red"}`}
            >
              {near ? "◉ " : "◂ "}
              {p.callsign.toUpperCase()}
              {near ? " · perto" : ""}
            </span>
          );
        })}
      </div>
      {coarse ? (
        <div className="voice-ptts">
          {state.teamOn ? pttButton("team", "RÁDIO", state.transmitting) : null}
          {state.proxOn ? pttButton("prox", "PERTO", state.transmittingProx) : null}
        </div>
      ) : null}
    </>
  );
}
