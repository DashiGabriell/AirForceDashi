import { useEffect, useState } from "react";
import type { PerfSnapshot } from "@afd/shared-types";

interface Props {
  snap: PerfSnapshot | null;
  /** Linha extra (ex.: diagnóstico de rede no TvT). */
  extra?: string | null;
}

/** Painel de desempenho: escondido no jogo normal, F3 liga/desliga (lembra a escolha). */
const PERF_KEY = "afd:perf-hud";

function readPerfPref(): boolean {
  try {
    return localStorage.getItem(PERF_KEY) === "1";
  } catch {
    return false;
  }
}

export function PerfHud({ snap, extra = null }: Props) {
  const [on, setOn] = useState(readPerfPref);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "F3" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setOn((v) => {
        const next = !v;
        try {
          localStorage.setItem(PERF_KEY, next ? "1" : "0");
        } catch {
          /* storage bloqueado: vale só nesta sessão */
        }
        return next;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!snap || !on) return null;
  const heap =
    snap.jsHeapMb != null ? `${snap.jsHeapMb.toFixed(0)} MB` : "n/a";
  const lines = [
    `FPS  ${snap.fps.toFixed(0).padStart(3, " ")}`,
    `ms   ${snap.frameMs.toFixed(1).padStart(4, " ")}`,
    `draw ${String(snap.drawCalls).padStart(3, " ")}`,
    `tris ${snap.triangles}`,
    `heap ${heap}`,
  ];
  if (snap.vfxParticles != null || snap.vfxBooms != null) {
    const p = snap.vfxParticles ?? 0;
    const b = snap.vfxBooms ?? 0;
    const d = snap.vfxDropped ?? 0;
    lines.push(`vfx  p${p} b${b} d${d}`);
  }
  if (extra) lines.push(`net  ${extra}`);
  return <div className="perf">{lines.join("\n")}</div>;
}
