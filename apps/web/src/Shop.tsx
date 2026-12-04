import { useEffect, useState, type ReactNode } from "react";
import type { LocalProgress } from "@afd/game-core";
import { SEASON_LEVELS } from "@afd/economy";
import {
  fetchPremiumShop,
  fetchShop,
  loadErrorMessage,
  purchaseItemApi,
  purchasePremiumApi,
  stubBuyPass,
  stubCheckoutDc,
  type DcPack,
  type PassOffer,
  type PremiumItem,
  type Remote,
  type ShopItem,
} from "./api/economyClient";
import { RemoteGate } from "./Career";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";
import { Notice, NOTICE_MS, type NoticeData } from "./Notice";
import { friendlyError } from "./api/errorText";

type Tab = "credits" | "premium" | "pass";
type KindFilter = "all" | "skin" | "emblem" | "decal" | "frame";

interface Props {
  progress: LocalProgress;
  dashiCoins: number;
  onProgress: (p: LocalProgress) => void;
  onDashiCoins: (n: number) => void;
  apiToken: string | null;
  onNavigate: (hub: HubId) => void;
  onOpenSeason?: () => void;
}

/** Compra aguardando confirmação no diálogo. */
type Pending =
  | { kind: "item"; item: ShopItem }
  | { kind: "premium"; item: PremiumItem }
  | { kind: "pack"; pack: DcPack }
  | { kind: "pass"; offer: PassOffer };

const fmt = (n: number) => n.toLocaleString("pt-BR");
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const KIND_LABEL: Record<string, string> = {
  skin: "Pintura",
  emblem: "Emblema",
  decal: "Decalque",
  frame: "Moldura",
  effect: "Efeito",
};
const RARITY_LABEL: Record<string, string> = {
  common: "Comum",
  rare: "Raro",
  epic: "Épico",
  legendary: "Lendário",
};

/** Tipo do cosmético premium pelo prefixo do id (fx_, skin_, frame_, pack_). */
function premiumKind(id: string): string {
  if (id.startsWith("fx_")) return "effect";
  if (id.startsWith("skin_")) return "skin";
  if (id.startsWith("frame_")) return "frame";
  return "emblem";
}

/* ------------------------------------------------------------------ */
/* Ícones                                                              */
/* ------------------------------------------------------------------ */

const ICO: Record<string, string> = {
  skin: "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z",
  emblem: "M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5zm0 4 1.6 3.3 3.6.5-2.6 2.5.6 3.6L12 14.2l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z",
  decal: "M4 4h10l6 6v10H4zm9 1.5V11h5.5zM7 14h10v2H7zm0 3h7v2H7z",
  frame: "M3 3h18v18H3zm3 3v12h12V6zm2 2h8v8H8z",
  effect: "M13 2 4 14h6l-1 8 9-12h-6z",
  check: "m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 11-11-1.4-1.4z",
  shield: "M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5zm-1 13.5-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4z",
  info: "M11 10h2v8h-2zm0-4h2v2h-2z",
};

function Ico({ d }: { d: string }) {
  return (
    <svg className="hg-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Cur({ c }: { c: "cr" | "dc" }) {
  return <img className="car-cr" src={`/ui/currency/icon_${c}.png`} alt="" />;
}

function SectionHead({ kicker, title, aside }: { kicker: string; title: string; aside?: ReactNode }) {
  return (
    <header className="car-head">
      <div>
        <p className="car-head__kicker">{kicker}</p>
        <h2 className="car-head__title">{title}</h2>
      </div>
      {aside ? <div className="car-head__aside">{aside}</div> : null}
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Card de cosmético                                                   */
/* ------------------------------------------------------------------ */

function ItemCard({
  name,
  kind,
  rarity,
  price,
  currency,
  balance,
  delay,
  onBuy,
}: {
  name: string;
  kind: string;
  rarity: string;
  price: number;
  currency: "cr" | "dc";
  balance: number;
  delay: number;
  onBuy: () => void;
}) {
  const short = balance < price;
  return (
    <article className={`shp-item r-${rarity}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="shp-item__art">
        <span className="shp-item__glyph">
          <Ico d={ICO[kind] ?? ICO.emblem!} />
        </span>
        <span className="shp-item__rarity">{RARITY_LABEL[rarity] ?? rarity}</span>
      </div>
      <div className="shp-item__body">
        <span className="shp-item__kind">{KIND_LABEL[kind] ?? kind}</span>
        <h3 className="shp-item__name">{name}</h3>
      </div>
      <button
        type="button"
        className={`shp-item__buy${short ? " is-short" : ""}`}
        data-sfx="confirm"
        onClick={onBuy}
        aria-label={`Comprar ${name} por ${fmt(price)} ${currency === "cr" ? "créditos" : "Dashi Coins"}`}
      >
        <span className="shp-item__price">
          <Cur c={currency} />
          {fmt(price)}
        </span>
        <span className="shp-item__cta">{short ? `faltam ${fmt(price - balance)}` : "Comprar"}</span>
      </button>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Loja                                                                */
/* ------------------------------------------------------------------ */

export function Shop({
  progress,
  dashiCoins,
  onProgress,
  onDashiCoins,
  apiToken,
  onNavigate,
  onOpenSeason,
}: Props) {
  const [tab, setTab] = useState<Tab>("credits");
  const [filter, setFilter] = useState<KindFilter>("all");
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const [packs, setPacks] = useState<DcPack[] | null>(null);
  const [premium, setPremium] = useState<PremiumItem[] | null>(null);
  const [passes, setPasses] = useState<PassOffer[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  /** Aviso de compra (id reinicia a animação quando o mesmo aviso se repete). */
  const [toast, setToastState] = useState<(NoticeData & { id: number }) | null>(null);
  const setToast = (n: NoticeData | null) =>
    setToastState((prev) => (n ? { ...n, id: (prev?.id ?? 0) + 1 } : null));
  const done = (title: string): NoticeData => ({ tone: "ok", kicker: "Compra concluída", title });

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    const fail = (e: unknown) => {
      if (!cancelled) setLoadError(loadErrorMessage(e));
    };
    fetchShop(apiToken)
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch(fail);
    fetchPremiumShop(apiToken)
      .then((data) => {
        if (cancelled) return;
        setPacks(data.packs);
        setPremium(data.items);
        setPasses(data.passes);
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [apiToken, retry]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToastState(null), NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape" && !busy) setPending(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, busy]);

  // Só o catálogo servido pela API (com o que esta conta já possui).
  const catalog: Remote<null> =
    items !== null && packs !== null
      ? { status: "ready", data: null }
      : loadError
        ? { status: "error", message: loadError }
        : { status: "loading" };
  const catalogReady = catalog.status === "ready";
  const catalogGate = (
    <div className="car-main">
      <RemoteGate state={catalog} what="a loja" onRetry={() => setRetry((n) => n + 1)}>
        {() => null}
      </RemoteGate>
    </div>
  );
  const shopItems: ShopItem[] = items ?? [];
  const dcPacks: DcPack[] = packs ?? [];
  const premiumItems: PremiumItem[] = premium ?? [];
  const passOffers: PassOffer[] = passes ?? [];

  const featured = [...shopItems].sort((a, b) => b.costCredits - a.costCredits)[0] ?? null;
  const listed = shopItems.filter(
    (i) => i.id !== featured?.id && (filter === "all" || i.kind === filter),
  );

  const regularPacks = dcPacks.filter((p) => !p.oneTime);
  const oneTime = dcPacks.find((p) => p.oneTime && p.available !== false && !p.owned) ?? null;
  const bestValueId = [...regularPacks].sort(
    (a, b) => b.dashiCoins / b.priceBrl - a.dashiCoins / a.priceBrl,
  )[0]?.id;
  const popularId = regularPacks[Math.floor(regularPacks.length / 2)]?.id;
  const minRate = Math.min(...regularPacks.map((p) => p.dashiCoins / p.priceBrl));

  const ask = (p: Pending) => {
    if (!apiToken) {
      setToast({
        tone: "err",
        kicker: "Conta necessária",
        title: "Entre na sua conta para comprar",
        detail: "Convidados não fazem compras na Loja.",
      });
      return;
    }
    setPending(p);
  };

  const confirm = async () => {
    if (!pending || !apiToken) return;
    setBusy(true);
    try {
      if (pending.kind === "item") {
        const res = await purchaseItemApi(apiToken, pending.item.id);
        onProgress({ ...progress, credits: res.wallet.credits });
        setToast(done(pending.item.name));
      } else if (pending.kind === "premium") {
        const res = await purchasePremiumApi(apiToken, pending.item.id);
        onDashiCoins(res.wallet.dashiCoins);
        onProgress({ ...progress, credits: res.wallet.credits });
        setToast(done(pending.item.name));
      } else if (pending.kind === "pack") {
        const res = await stubCheckoutDc(apiToken, pending.pack.id);
        onDashiCoins(res.wallet.dashiCoins);
        onProgress({ ...progress, credits: res.wallet.credits });
        setToast(done(`+${fmt(res.creditedDc)} Dashi Coins`));
      } else {
        await stubBuyPass(apiToken, pending.offer.id);
        setToast(done(`${pending.offer.name} desbloqueado`));
        setPending(null);
        onOpenSeason?.();
        return;
      }
      setPending(null);
    } catch (e) {
      const f = friendlyError(e, "Não foi possível comprar");
      const name =
        pending.kind === "pack"
          ? pending.pack.name
          : pending.kind === "pass"
            ? pending.offer.name
            : pending.item.name;
      const meter =
        f.code === "insufficient_credits" && pending.kind === "item"
          ? { have: progress.credits, need: pending.item.costCredits, unit: "CR" }
          : f.code === "insufficient_dc" && pending.kind === "premium"
            ? { have: dashiCoins, need: pending.item.costDashiCoins, unit: "DC" }
            : undefined;
      setToast({
        tone: "err",
        kicker: `Compra recusada · ${name}`,
        title: f.title,
        detail: f.detail,
        meter,
        action:
          f.code === "insufficient_credits"
            ? { label: "Ganhar créditos", onClick: () => { setToastState(null); setPending(null); onNavigate("career"); } }
            : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: "credits", label: "Créditos" },
    { id: "premium", label: "Dashi Coins" },
    { id: "pass", label: "Passe" },
  ];


  return (
    <>
      <MenuTop
        mode="hub"
        kicker="STORE"
        title="Loja"
        credits={progress.credits}
        dashiCoins={dashiCoins}
        onBack={() => onNavigate("menu")}
        onNavigate={onNavigate}
      />

      <main className="hub-shell shop">
        <nav className="hub-side" aria-label="Loja">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`hub-side__item${tab === t.id ? " is-on" : ""}`}
              data-sfx="select"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <section className="hub-main">
          {/* ============================ CRÉDITOS ============================ */}
          <div className={`hub-panel${tab === "credits" ? " is-on" : ""}`} hidden={tab !== "credits"}>
            {tab === "credits" && !catalogReady ? catalogGate : tab === "credits" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Loja · Créditos"
                  title="Arsenal visual"
                  aside={
                    <>
                      <span className="shp-wallet">
                        <Cur c="cr" />
                        <strong>{fmt(progress.credits)}</strong>
                        <small>disponíveis</small>
                      </span>
                    </>
                  }
                />

                {featured ? (
                  <article className="shp-feature">
                    <div className="shp-feature__art" aria-hidden />
                    <div className="shp-feature__body">
                      <p className="shp-feature__kicker">
                        <span className="shp-flag">Destaque</span>
                        {RARITY_LABEL[featured.rarity] ?? featured.rarity} · {KIND_LABEL[featured.kind] ?? featured.kind}
                      </p>
                      <h3 className="shp-feature__name">{featured.name}</h3>
                      <p className="shp-feature__copy">
                        Visual completo para sua aeronave. Sem efeito em combate: o que conta lá em cima é a sua pilotagem.
                      </p>
                      <div className="shp-feature__row">
                        <span className="shp-feature__price">
                          <Cur c="cr" />
                          {fmt(featured.costCredits)}
                        </span>
                        <button
                          type="button"
                          className="hg-cta"
                          data-sfx="confirm"
                          onClick={() => ask({ kind: "item", item: featured })}
                        >
                          Comprar
                        </button>
                      </div>
                    </div>
                  </article>
                ) : null}

                <div className="shp-bar">
                  <p className="car-sub">Catálogo</p>
                  <div className="hg-filter" role="tablist" aria-label="Filtrar catálogo">
                    {(
                      [
                        ["all", "Todos"],
                        ["skin", "Pinturas"],
                        ["emblem", "Emblemas"],
                        ["decal", "Decalques"],
                        ["frame", "Molduras"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={filter === id}
                        className={`hg-filter__btn${filter === id ? " is-on" : ""}`}
                        data-sfx="toggle"
                        onClick={() => setFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {listed.length === 0 ? (
                  <p className="car-empty">Nada nesta categoria por enquanto.</p>
                ) : (
                  <div className="shp-grid">
                    {listed.map((item, i) => (
                      <ItemCard
                        key={item.id}
                        name={item.name}
                        kind={item.kind}
                        rarity={item.rarity}
                        price={item.costCredits}
                        currency="cr"
                        balance={progress.credits}
                        delay={Math.min(i, 10) * 40}
                        onBuy={() => ask({ kind: "item", item })}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* ============================ DASHI COINS ============================ */}
          <div className={`hub-panel${tab === "premium" ? " is-on" : ""}`} hidden={tab !== "premium"}>
            {tab === "premium" && !catalogReady ? catalogGate : tab === "premium" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Loja · Premium"
                  title="Dashi Coins"
                  aside={
                    <>
                      <span className="shp-wallet shp-wallet--dc">
                        <Cur c="dc" />
                        <strong>{fmt(dashiCoins)}</strong>
                        <small>DC</small>
                      </span>
                    </>
                  }
                />

                <p className="shp-fair">
                  <Ico d={ICO.shield!} />
                  <span>
                    <strong>Sem pay-to-win.</strong> Dashi Coins compram apenas visual: nenhum item altera o desempenho em
                    combate.
                  </span>
                </p>

                {oneTime ? (
                  <article className="shp-once">
                    <div className="shp-once__badge">Oferta única</div>
                    <img className="shp-once__coin" src="/ui/currency/icon_dc.png" alt="" />
                    <div className="shp-once__body">
                      <h3 className="shp-once__name">{oneTime.name}</h3>
                      <p className="shp-once__copy">
                        {fmt(oneTime.dashiCoins)} Dashi Coins para começar · disponível uma vez por conta
                      </p>
                    </div>
                    <button
                      type="button"
                      className="hg-cta"
                      data-sfx="confirm"
                      onClick={() => ask({ kind: "pack", pack: oneTime })}
                    >
                      {brl(oneTime.priceBrl)}
                    </button>
                  </article>
                ) : null}

                <p className="car-sub">Pacotes</p>
                <div className="shp-packs">
                  {regularPacks.map((pack, i) => {
                    const bonus = Math.round(((pack.dashiCoins / pack.priceBrl) / minRate - 1) * 100);
                    const best = pack.id === bestValueId;
                    const popular = pack.id === popularId && !best;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        className={`shp-pack${best ? " is-best" : ""}${popular ? " is-popular" : ""}`}
                        style={{ animationDelay: `${i * 60}ms`, ["--tier" as string]: i }}
                        data-sfx="confirm"
                        onClick={() => ask({ kind: "pack", pack })}
                      >
                        {best ? <span className="shp-pack__ribbon">Melhor valor</span> : null}
                        {popular ? <span className="shp-pack__ribbon">Mais popular</span> : null}
                        <span className="shp-pack__coins" aria-hidden>
                          {Array.from({ length: Math.min(3, 1 + Math.floor(i / 2)) }, (_, k) => (
                            <img key={k} src="/ui/currency/icon_dc.png" alt="" />
                          ))}
                        </span>
                        <span className="shp-pack__amount">
                          {fmt(pack.dashiCoins)}
                          <small>DC</small>
                        </span>
                        <span className="shp-pack__bonus">{bonus > 0 ? `+${bonus}% de valor` : " "}</span>
                        <span className="shp-pack__price">{brl(pack.priceBrl)}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="car-sub">Cosméticos premium</p>
                <div className="shp-grid">
                  {premiumItems.map((item, i) => (
                    <ItemCard
                      key={item.id}
                      name={item.name}
                      kind={premiumKind(item.id)}
                      rarity={item.rarity}
                      price={item.costDashiCoins}
                      currency="dc"
                      balance={dashiCoins}
                      delay={Math.min(i, 10) * 40}
                      onBuy={() => ask({ kind: "premium", item })}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* ============================ PASSE ============================ */}
          <div className={`hub-panel${tab === "pass" ? " is-on" : ""}`} hidden={tab !== "pass"}>
            {tab === "pass" && !catalogReady ? catalogGate : tab === "pass" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Loja · Temporada"
                  title="Passe de Batalha"
                  aside={
                    <>
                      <button type="button" className="hg-ghost" data-sfx="select" onClick={() => onOpenSeason?.()}>
                        Abrir temporada
                      </button>
                    </>
                  }
                />

                <section className="shp-pass">
                  <div className="shp-pass__art" aria-hidden />
                  <div className="shp-pass__intro">
                    <p className="shp-feature__kicker">
                      <span className="shp-flag">Temporada ativa</span>
                      {SEASON_LEVELS} níveis
                    </p>
                    <h3 className="shp-pass__title">Domine o céu.<br />Leve tudo.</h3>
                    <ul className="shp-perks">
                      <li>
                        <Ico d={ICO.check!} /> Trilha premium com {SEASON_LEVELS} recompensas exclusivas
                      </li>
                      <li>
                        <Ico d={ICO.check!} /> Pinturas, emblemas e efeitos da temporada
                      </li>
                      <li>
                        <Ico d={ICO.check!} /> Recompensas já conquistadas liberadas na hora
                      </li>
                      <li>
                        <Ico d={ICO.check!} /> 100% cosmético · zero vantagem em combate
                      </li>
                    </ul>
                  </div>
                </section>

                <div className="shp-offers">
                  {passOffers.map((offer, i) => {
                    const best = offer.bonusLevels > 0;
                    return (
                      <article
                        key={offer.id}
                        className={`shp-offer${best ? " is-best" : ""}`}
                        style={{ animationDelay: `${120 + i * 80}ms` }}
                      >
                        {best ? <span className="shp-pack__ribbon">Melhor oferta</span> : null}
                        <p className="shp-offer__kicker">{best ? "Pacote completo" : "Essencial"}</p>
                        <h3 className="shp-offer__name">{offer.name}</h3>
                        <ul className="shp-offer__list">
                          <li>Trilha premium completa</li>
                          {best ? (
                            <li className="is-plus">+{offer.bonusLevels} níveis na compra</li>
                          ) : (
                            <li className="is-dim">Sem níveis bônus</li>
                          )}
                        </ul>
                        <div className="shp-offer__foot">
                          <span className="shp-offer__price">{brl(offer.priceBrl)}</span>
                          <button
                            type="button"
                            className={best ? "hg-cta" : "hg-ghost shp-offer__btn"}
                            data-sfx="confirm"
                            onClick={() => ask({ kind: "pass", offer })}
                          >
                            Comprar
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </main>

      {toast ? <Notice key={toast.id} data={toast} onClose={() => setToastState(null)} /> : null}

      {/* ============================ CONFIRMAÇÃO ============================ */}
      <div className="modal hg-modal" hidden={!pending}>
        <div className="modal__backdrop" onClick={() => !busy && setPending(null)} aria-hidden />
        {pending ? (
          <div className="hg-dialog shp-confirm" role="dialog" aria-modal="true" aria-labelledby="shp-confirm-title">
            <header className="hg-dialog__head">
              <div>
                <p className="car-head__kicker">Confirmar compra</p>
                <h3 id="shp-confirm-title" className="hg-dialog__title">
                  {pending.kind === "item" || pending.kind === "premium"
                    ? pending.item.name
                    : pending.kind === "pack"
                      ? pending.pack.name
                      : pending.offer.name}
                </h3>
              </div>
              <button
                type="button"
                className="hg-x"
                data-sfx="select"
                aria-label="Cancelar"
                disabled={busy}
                onClick={() => setPending(null)}
              >
                ×
              </button>
            </header>
            <dl className="shp-receipt">
              {pending.kind === "item" ? (
                <>
                  <div>
                    <dt>Preço</dt>
                    <dd>
                      <Cur c="cr" /> {fmt(pending.item.costCredits)}
                    </dd>
                  </div>
                  <div>
                    <dt>Saldo após</dt>
                    <dd className={progress.credits < pending.item.costCredits ? "is-neg" : ""}>
                      <Cur c="cr" /> {fmt(progress.credits - pending.item.costCredits)}
                    </dd>
                  </div>
                </>
              ) : pending.kind === "premium" ? (
                <>
                  <div>
                    <dt>Preço</dt>
                    <dd>
                      <Cur c="dc" /> {fmt(pending.item.costDashiCoins)}
                    </dd>
                  </div>
                  <div>
                    <dt>Saldo após</dt>
                    <dd className={dashiCoins < pending.item.costDashiCoins ? "is-neg" : ""}>
                      <Cur c="dc" /> {fmt(dashiCoins - pending.item.costDashiCoins)}
                    </dd>
                  </div>
                </>
              ) : pending.kind === "pack" ? (
                <>
                  <div>
                    <dt>Você recebe</dt>
                    <dd>
                      <Cur c="dc" /> {fmt(pending.pack.dashiCoins)}
                    </dd>
                  </div>
                  <div>
                    <dt>Valor</dt>
                    <dd>{brl(pending.pack.priceBrl)}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>Inclui</dt>
                    <dd>
                      Trilha premium{pending.offer.bonusLevels > 0 ? ` + ${pending.offer.bonusLevels} níveis` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Valor</dt>
                    <dd>{brl(pending.offer.priceBrl)}</dd>
                  </div>
                </>
              )}
            </dl>
            <p className="shp-confirm__note">Itens cosméticos · sem efeito em combate</p>
            <footer className="hg-info__foot">
              <button type="button" className="hg-ghost" data-sfx="select" disabled={busy} onClick={() => setPending(null)}>
                Cancelar
              </button>
              <button type="button" className="hg-cta" data-sfx="confirm" disabled={busy} onClick={() => void confirm()}>
                {busy ? "Processando…" : "Confirmar"}
              </button>
            </footer>
          </div>
        ) : null}
      </div>
    </>
  );
}
