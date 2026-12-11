import { useLayoutEffect, useRef } from "react";
import { BetaBannerView } from "./BetaBannerView";
import { useSiteBanner } from "./siteBanner";

/**
 * Faixa fixa no topo dos menus. A altura real vira `--bnr-h` no <html>, e as
 * telas descontam esse espaço (banner.css), então nada fica coberto.
 */
export function BetaBanner() {
  const banner = useSiteBanner();
  const ref = useRef<HTMLDivElement>(null);
  const shown = banner !== null;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!shown || !el) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty("--bnr-h", `${el.offsetHeight}px`);
    apply();
    const watch = new ResizeObserver(apply);
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--bnr-h");
    };
  }, [shown]);

  return banner ? (
    <div className="bnr-slot">
      <BetaBannerView banner={banner} innerRef={ref} />
    </div>
  ) : null;
}
