import { useEffect } from "react";
import { MEDAL_CATALOG } from "@afd/economy";
import { gameAudio } from "../audio/GameAudio";
import { medalFeed } from "../medals/medalFeed";

const SAMPLES = ["ten_kills", "cp_30", "tvt_ace", "kills_2000", "fleet_all", "daily_30"];

/** `?dev=medals`: dispara o aviso de medalha por botão. */
export function MedalPreview() {
  useEffect(() => gameAudio.bindUnlockGestures(), []);
  // `?bg=` troca o fundo (ex.: uma captura de voo).
  const bg = new URLSearchParams(window.location.search).get("bg");
  const background = bg
    ? `#10131a url(${JSON.stringify(bg)}) center / cover`
    : "radial-gradient(120% 90% at 50% 10%, #8fabc9, #3f5675 55%, #1a2233)";

  const show = (ids: string[]) => {
    gameAudio.setMuted(false);
    void gameAudio.unlock();
    ids.forEach((id) => medalFeed.push(id, MEDAL_CATALOG.findIndex((m) => m.id === id) + 1));
  };

  return (
    <div style={{ position: "fixed", inset: 0, background, display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", alignContent: "center", padding: 16 }}>
      {SAMPLES.map((id) => (
        <button key={id} type="button" className="btn" onClick={() => show([id])}>
          {MEDAL_CATALOG.find((m) => m.id === id)?.name}
        </button>
      ))}
      <button type="button" className="btn" onClick={() => show(SAMPLES.slice(0, 3))}>
        Três em fila
      </button>
    </div>
  );
}
