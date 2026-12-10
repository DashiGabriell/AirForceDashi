import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MEDAL_CATALOG, type MedalCategory } from "@afd/economy";
import { medalPublicPath } from "@afd/game-core";
import { gameAudio } from "../audio/GameAudio";
import { MEDAL_IMPACT_SEC } from "../audio/medalSting";
import { medalFeed, type MedalPop } from "./medalFeed";
import "./medals.css";

/** Tempo em cena; mais curto quando há outra esperando. */
const HOLD_MS = 4200;
const HOLD_QUEUED_MS = 2900;
const EXIT_MS = 420;
const IMPACT_MS = MEDAL_IMPACT_SEC * 1000;

const CATEGORY_LABEL: Record<MedalCategory, string> = {
  missions: "MISSÕES",
  combat: "COMBATE",
  career: "CARREIRA",
  fleet: "FROTA",
  routine: "ROTINA",
};

/** Faíscas do impacto, desenhadas num canvas por cima do clarão. */
function Sparks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const size = 640;
    canvas.width = size;
    canvas.height = size;
    const parts = Array.from({ length: 110 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 220 + Math.random() * 620;
      return {
        x: size / 2 + Math.cos(angle) * 70,
        y: size / 2 + Math.sin(angle) * 70,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.72,
        life: 0.45 + Math.random() * 0.9,
        width: 1 + Math.random() * 2.2,
        hue: 36 + Math.random() * 16,
      };
    });
    let raf = 0;
    let start = 0;
    let last = 0;
    const draw = (now: number) => {
      if (!start) start = last = now;
      const t = (now - start) / 1000;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, size, size);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (const p of parts) {
        const left = 1 - t / p.life;
        if (left <= 0) continue;
        p.vx *= 1 - 3.2 * dt;
        p.vy = p.vy * (1 - 3.2 * dt) + 420 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.strokeStyle = `hsla(${p.hue}, 100%, ${60 + left * 30}%, ${left})`;
        ctx.lineWidth = p.width * left;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
      }
      if (t < 1.4) raf = requestAnimationFrame(draw);
    };
    const wait = window.setTimeout(() => (raf = requestAnimationFrame(draw)), IMPACT_MS);
    return () => {
      window.clearTimeout(wait);
      cancelAnimationFrame(raf);
    };
  }, []);
  return <canvas ref={ref} className="medal-pop__sparks" aria-hidden />;
}

function Pop({ pop, queued }: { pop: MedalPop; queued: boolean }) {
  const [out, setOut] = useState(false);
  const born = useRef(performance.now());
  const medal = MEDAL_CATALOG.find((m) => m.id === pop.id);
  const src = medalPublicPath(medal?.art ?? pop.id);

  useEffect(() => {
    gameAudio.playMedal();
  }, []);

  // Se outra entra na fila, o tempo em cena encurta (conta desde o início).
  useEffect(() => {
    const hold = queued ? HOLD_QUEUED_MS : HOLD_MS;
    const age = performance.now() - born.current;
    const leave = window.setTimeout(() => setOut(true), Math.max(0, hold - age));
    return () => window.clearTimeout(leave);
  }, [queued]);

  useEffect(() => {
    if (!out) return;
    const end = window.setTimeout(() => medalFeed.done(pop.key), EXIT_MS);
    return () => window.clearTimeout(end);
  }, [out, pop.key]);

  if (!medal) return null;
  return (
    <div className={`medal-pop${out ? " is-out" : ""}`} role="status" aria-live="polite">
      <div className="medal-pop__shade" aria-hidden />
      <div className="medal-pop__stage" aria-hidden>
        <span className="medal-pop__rays" />
        <span className="medal-pop__beam" />
        <span className="medal-pop__flash" />
        <span className="medal-pop__ring" />
        <span className="medal-pop__ring medal-pop__ring--late" />
        <Sparks />
        <div className="medal-pop__medal">
          <img src={src} alt="" draggable={false} />
          <span
            className="medal-pop__shine"
            style={{ maskImage: `url(${src})`, WebkitMaskImage: `url(${src})` }}
          />
        </div>
      </div>
      <div className="medal-pop__text">
        <p className="medal-pop__kicker">MEDALHA CONQUISTADA</p>
        <p className="medal-pop__name">
          <span>{medal.name}</span>
        </p>
        <p className="medal-pop__desc">{medal.description}</p>
        <p className="medal-pop__meta">
          <b>{CATEGORY_LABEL[medal.category]}</b>
          {pop.count != null ? (
            <span>
              {pop.count} / {MEDAL_CATALOG.length}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

/**
 * Aviso de medalha na tela, uma por vez. Fica fora das telas do jogo para
 * sobreviver à troca entre voo e resultado.
 */
export const MedalCelebration = memo(function MedalCelebration() {
  const queue = useSyncExternalStore(medalFeed.subscribe, medalFeed.snapshot);
  const pop = queue[0];
  return pop ? <Pop key={pop.key} pop={pop} queued={queue.length > 1} /> : null;
});
