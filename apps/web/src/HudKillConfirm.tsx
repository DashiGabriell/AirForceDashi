import { useEffect, useRef, useState } from "react";

/** Quanto tempo a confirmação fica na tela (ms). */
const SHOW_MS = 1600;
/** Abates dentro desta janela somam no multiplicador (×2, ×3…). */
const COMBO_MS = 2600;

interface Hit {
  id: number;
  at: number;
  combo: number;
}

/**
 * Confirmação de abate no centro da tela: aparece quando `count` sobe.
 * O pai re-renderiza a cada quadro (telemetria), então a visibilidade é
 * calculada pelo relógio, sem timers.
 */
export function HudKillConfirm({
  count,
  label,
  detail = null,
}: {
  count: number;
  label: string;
  /** Linha menor (ex.: nome do abatido no TvT). */
  detail?: string | null;
}) {
  const prev = useRef(count);
  const [hit, setHit] = useState<Hit | null>(null);

  useEffect(() => {
    const gained = count - prev.current;
    prev.current = count;
    if (gained <= 0) return;
    const now = performance.now();
    setHit((h) => ({
      id: (h?.id ?? 0) + 1,
      at: now,
      combo: h && now - h.at < COMBO_MS ? h.combo + gained : gained,
    }));
  }, [count]);

  if (!hit || performance.now() - hit.at > SHOW_MS) return null;
  return (
    <div className="hud-kill" key={hit.id} aria-live="polite">
      <span className="hud-kill__kicker">CONFIRMADO</span>
      <span className="hud-kill__label">
        {label}
        {hit.combo > 1 ? <b className="hud-kill__combo">×{hit.combo}</b> : null}
      </span>
      {detail ? <span className="hud-kill__detail">{detail}</span> : null}
    </div>
  );
}
