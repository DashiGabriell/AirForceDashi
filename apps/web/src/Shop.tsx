import { useEffect, useRef, useState, type ReactNode } from "react";
import { FLEET, upsertJetSkins, type LocalProgress } from "@afd/game-core";
import {
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  createJetHangarPreview,
  createJetPreview,
  type JetHangarPreviewHandle,
  type JetPreviewHandle,
} from "@afd/game-render";
import { Aircraft, aircraftForDecalSlot, type DecalSlotId } from "@afd/shared-types";
import { DECAL_SLOTS, SEASON_LEVELS } from "@afd/economy";
import {
  fetchPremiumShop,
  fetchShopCatalogFull,
  fetchShopRotation,
  loadErrorMessage,
  purchaseBundleApi,
  purchaseItemApi,
  purchasePremiumApi,
  purchaseRotationApi,
  buyPassWithDcApi,
  startCheckout,
  type DcPack,
  type PassOffer,
  type PremiumItem,
  type Remote,
  type RotationOfferRow,
  type ShopBundle,
  type ShopItem,
  type ShopRotation,
} from "./api/economyClient";
import { RemoteGate } from "./Career";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";
import { Notice, NOTICE_MS, type NoticeData } from "./Notice";
import { friendlyError } from "./api/errorText";
import { publishedDecal, useDecals, type PublishedDecal } from "./api/publishedCosmetics";
import { skinAssetUrl } from "./api/publishedSkins";
import "./shop-rotation.css";
import { LEGAL_PURCHASE_AGE } from "@afd/economy";
import { LegalLink } from "./legal/LegalModal";

type Tab = "offers" | "credits" | "premium" | "pass";
type KindFilter = "all" | "skin" | "emblem" | "decal" | "frame";

interface Props {
  progress: LocalProgress;
  dashiCoins: number;
  onProgress: (p: LocalProgress) => void;
  onDashiCoins: (n: number) => void;
  apiToken: string | null;
  /** null = convidado. Pix e cartão exigem e-mail. */
  accountEmail: string | null;
  onNavigate: (hub: HubId) => void;
  onOpenSeason?: () => void;
  /** Aviso vindo da volta do checkout (a loja mostra e descarta). */
  payNotice?: NoticeData | null;
  onPayNoticeConsumed?: () => void;
}

/** Compra aguardando confirmação no diálogo. */
type Pending =
  | { kind: "deal"; deal: RotationOfferRow }
  | { kind: "item"; item: ShopItem }
  | { kind: "bundle"; bundle: ShopBundle }
  | { kind: "premium"; item: PremiumItem }
  | { kind: "pack"; pack: DcPack }
  | { kind: "pass"; offer: PassOffer; pay: "brl" | "dc" };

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

function decalMetaText(slot: DecalSlotId): { slotLabel: string; fitsText: string } {
  const slotLabel = DECAL_SLOTS.find((s) => s.id === slot)?.label ?? slot;
  const supported = aircraftForDecalSlot(slot);
  if (supported.length >= FLEET.length) {
    return { slotLabel, fitsText: "Todas as aeronaves" };
  }
  const missing = FLEET.filter((e) => !supported.includes(e.aircraft)).map((e) => e.shortLabel);
  if (missing.length <= 2) {
    return { slotLabel, fitsText: `Todas (exceto ${missing.join(", ")})` };
  }
  const names = supported
    .slice(0, 4)
    .map((ac) => FLEET.find((e) => e.aircraft === ac)?.shortLabel ?? String(ac));
  return {
    slotLabel,
    fitsText: supported.length > 4 ? `${names.join(", ")} +${supported.length - 4}` : names.join(", "),
  };
}

function ItemCard({
  name,
  kind,
  rarity,
  price,
  currency,
  balance,
  owned = false,
  delay,
  onBuy,
  thumb,
  aircraft,
  subtitle,
  onView,
}: {
  name: string;
  kind: string;
  rarity: string;
  price: number;
  currency: "cr" | "dc";
  balance: number;
  owned?: boolean;
  delay: number;
  onBuy: () => void;
  /** Skin de textura: miniatura da aeronave pintada. */
  thumb?: string | undefined;
  /** Skin de textura: só vale nesta aeronave. */
  aircraft?: number | undefined;
  /** Informação extra (ex.: ponto e aeronaves de um decalque). */
  subtitle?: string | undefined;
  /** Abre a prévia 3D (skins de textura e decalques). */
  onView?: (() => void) | undefined;
}) {
  const short = !owned && balance < price;
  const forAircraft = aircraft == null ? null : (FLEET.find((e) => e.aircraft === aircraft)?.shortLabel ?? null);
  return (
    <article className={`shp-item r-${rarity}${owned ? " is-owned" : ""}`} style={{ animationDelay: `${delay}ms` }}>
      {/* Moldura/decalque: a arte inteira (contain); pintura preenche o card. */}
      <div className={`shp-item__art${thumb ? " has-thumb" : ""}${thumb && kind !== "skin" ? " is-contain" : ""}`}>
        {thumb ? (
          <img className="shp-item__thumb" src={skinAssetUrl(thumb)} alt="" loading="lazy" />
        ) : (
          <span className="shp-item__glyph">
            <Ico d={ICO[kind] ?? ICO.emblem!} />
          </span>
        )}
        <span className="shp-item__rarity">{RARITY_LABEL[rarity] ?? rarity}</span>
        {onView ? (
          <button type="button" className="shp-item__view" data-sfx="select" onClick={onView} aria-label={`Ver ${name} em 3D`}>
            <Ico d={VIEW_3D_ICO} />
            Ver em 3D
          </button>
        ) : null}
      </div>
      <div className="shp-item__body">
        <span className="shp-item__kind">
          {KIND_LABEL[kind] ?? kind}
          {forAircraft ? ` · ${forAircraft}` : ""}
        </span>
        <h3 className="shp-item__name">{name}</h3>
        {subtitle ? (
          <p style={{ margin: "4px 0 0", fontSize: 11, opacity: 0.72, lineHeight: 1.35 }}>
            {subtitle}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className={`shp-item__buy${short ? " is-short" : ""}`}
        data-sfx="confirm"
        disabled={owned}
        onClick={onBuy}
        aria-label={
          owned
            ? `${name}: você já possui`
            : `Comprar ${name} por ${fmt(price)} ${currency === "cr" ? "créditos" : "Dashi Coins"}`
        }
      >
        <span className="shp-item__price">
          <Cur c={currency} />
          {fmt(price)}
        </span>
        <span className="shp-item__cta">{owned ? "Possuído" : short ? `faltam ${fmt(price - balance)}` : "Comprar"}</span>
      </button>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Prévia 3D de uma skin                                               */
/* ------------------------------------------------------------------ */

const VIEW_3D_ICO = "M12 2 3 7v10l9 5 9-5V7zm0 2.3L18.7 8 12 11.7 5.3 8zM5 9.7l6 3.3v6.6l-6-3.3zm8 9.9V13l6-3.3v6.6z";

/** Skin de textura ou decalque publicado: dá para ver em 3D. */
const viewable = (i: ShopItem): boolean =>
  (i.kind === "skin" && i.aircraft != null && !!(i.texture || i.thumb)) ||
  (i.kind === "decal" && !!publishedDecal(i.id));

function DecalViewer({
  item,
  decal,
  balance,
  preferredAircraft,
  onClose,
  onBuy,
}: {
  item: ShopItem;
  decal: PublishedDecal;
  balance: number;
  preferredAircraft: Aircraft;
  onClose: () => void;
  onBuy: () => void;
}) {
  const supported = aircraftForDecalSlot(decal.slot);
  const initialAc = supported.includes(preferredAircraft)
    ? preferredAircraft
    : (supported[0] ?? Aircraft.F22_RAPTOR);
  const [aircraft, setAircraft] = useState<Aircraft>(initialAc);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<JetHangarPreviewHandle | null>(null);
  const meta = decalMetaText(decal.slot);
  const owned = item.owned === true;
  const short = !owned && balance < item.costDashiCoins;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preview = createJetHangarPreview(canvas, aircraft, {
      skinId: "factory",
      decals: [{ slot: decal.slot, image: decal.image }],
    });
    previewRef.current = preview;
    return () => {
      preview.dispose();
      previewRef.current = null;
    };
  }, [decal.slot, decal.image, aircraft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal hg-modal">
      <div className="modal__backdrop" onClick={onClose} aria-hidden />
      <div className="hg-dialog shp-viewer" role="dialog" aria-modal="true" aria-labelledby="shp-decal-title">
        <header className="hg-dialog__head">
          <div>
            <p className="car-head__kicker">
              {RARITY_LABEL[item.rarity] ?? item.rarity} · Decalque · Ponto: {meta.slotLabel}
            </p>
            <h3 id="shp-decal-title" className="hg-dialog__title">
              {item.name}
            </h3>
          </div>
          <button type="button" className="hg-x" data-sfx="select" aria-label="Fechar" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="shp-viewer__stage">
          <canvas ref={canvasRef} className="shp-viewer__canvas" aria-label={`Prévia 3D de ${item.name}`} />
          <p className="shp-viewer__hint">Arraste para girar · role ou pince para aproximar</p>
        </div>
        <footer className="shp-viewer__foot" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
            <span>Testar em:</span>
            <select
              value={aircraft}
              onChange={(e) => setAircraft(Number(e.target.value) as Aircraft)}
              style={{ padding: "4px 8px", background: "#141c27", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 4 }}
            >
              {supported.map((ac) => (
                <option key={ac} value={ac}>
                  {FLEET.find((e) => e.aircraft === ac)?.label ?? `Caça #${ac}`}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`shp-item__buy${short ? " is-short" : ""}`}
            data-sfx="confirm"
            disabled={owned}
            onClick={onBuy}
          >
            <span className="shp-item__price">
              <Cur c="dc" />
              {fmt(item.costDashiCoins)}
            </span>
            <span className="shp-item__cta">{owned ? "Possuído" : short ? `faltam ${fmt(item.costDashiCoins - balance)}` : "Comprar"}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

function SkinViewer({
  item,
  balance,
  onClose,
  onBuy,
}: {
  item: ShopItem;
  balance: number;
  onClose: () => void;
  onBuy: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handle = useRef<JetPreviewHandle | null>(null);
  const [zoom, setZoom] = useState(1);
  const aircraft = item.aircraft as Aircraft;
  const plane = FLEET.find((e) => e.aircraft === aircraft);
  const owned = item.owned === true;
  const short = !owned && balance < item.costDashiCoins;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Registra a textura (caso o jogo ainda não tenha baixado a lista de skins).
    if (item.texture) {
      upsertJetSkins([
        {
          id: item.id,
          label: item.name,
          tint: 0xffffff,
          aircraft,
          texture: skinAssetUrl(item.texture),
          ...(item.thumb ? { thumb: skinAssetUrl(item.thumb) } : {}),
        },
      ]);
    }
    handle.current = createJetPreview(canvas, aircraft, item.id, { inspect: true, onZoom: setZoom });
    return () => {
      handle.current?.dispose();
      handle.current = null;
    };
  }, [item.id, item.name, item.texture, item.thumb, aircraft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") handle.current?.setZoom(handle.current.getZoom() * 1.2);
      else if (e.key === "-") handle.current?.setZoom(handle.current.getZoom() / 1.2);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const zoomTo = (z: number) => handle.current?.setZoom(z);

  return (
    <div className="modal hg-modal">
      <div className="modal__backdrop" onClick={onClose} aria-hidden />
      <div className="hg-dialog shp-viewer" role="dialog" aria-modal="true" aria-labelledby="shp-viewer-title">
        <header className="hg-dialog__head">
          <div>
            <p className="car-head__kicker">
              {RARITY_LABEL[item.rarity] ?? item.rarity} · Pintura{plane ? ` · ${plane.label}` : ""}
            </p>
            <h3 id="shp-viewer-title" className="hg-dialog__title">
              {item.name}
            </h3>
          </div>
          <button type="button" className="hg-x" data-sfx="select" aria-label="Fechar" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="shp-viewer__stage">
          <canvas ref={canvasRef} className="shp-viewer__canvas" aria-label={`Prévia 3D de ${item.name}`} />
          <p className="shp-viewer__hint">Arraste para girar · role ou pince para aproximar</p>
          <div className="shp-viewer__zoom" role="group" aria-label="Zoom">
            <button type="button" aria-label="Afastar" onClick={() => zoomTo(zoom / 1.25)} disabled={zoom <= PREVIEW_ZOOM_MIN + 0.001}>
              −
            </button>
            <input
              type="range"
              min={PREVIEW_ZOOM_MIN}
              max={PREVIEW_ZOOM_MAX}
              step={0.01}
              value={zoom}
              aria-label="Zoom"
              onChange={(e) => zoomTo(Number(e.target.value))}
            />
            <button type="button" aria-label="Aproximar" onClick={() => zoomTo(zoom * 1.25)} disabled={zoom >= PREVIEW_ZOOM_MAX - 0.001}>
              +
            </button>
            <span className="shp-viewer__pct">{Math.round(zoom * 100)}%</span>
            <button type="button" className="shp-viewer__reset" onClick={() => zoomTo(1)}>
              Ajustar
            </button>
          </div>
        </div>

        <footer className="hg-info__foot shp-viewer__foot">
          <p className="shp-viewer__note">
            Exclusiva {plane ? `do ${plane.shortLabel}` : "desta aeronave"} · sem efeito em combate
          </p>
          <span className="shp-feature__price">
            <Cur c="dc" />
            {fmt(item.costDashiCoins)}
          </span>
          <button type="button" className="hg-cta" data-sfx="confirm" disabled={owned} onClick={onBuy}>
            {owned ? "Possuído" : short ? `Faltam ${fmt(item.costDashiCoins - balance)}` : "Comprar"}
          </button>
        </footer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vitrine do dia                                                      */
/* ------------------------------------------------------------------ */

function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
function clock(toMs: number, now: number): string {
  const s = Math.max(0, Math.floor((toMs - now) / 1000));
  const d = Math.floor(s / 86_400);
  const hms = `${pad2(Math.floor((s % 86_400) / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
  return d > 0 ? `${d}d ${hms}` : hms;
}

function DealCard({
  deal,
  balance,
  now,
  delay,
  onBuy,
  thumb,
  onView,
}: {
  deal: RotationOfferRow;
  balance: number;
  now: number;
  delay: number;
  onBuy: () => void;
  thumb?: string | undefined;
  onView?: (() => void) | undefined;
}) {
  const short = !deal.owned && balance < deal.price;
  const unit = deal.currency === "cr" ? "créditos" : "Dashi Coins";
  return (
    <article
      className={`shp-item shp-deal r-${deal.rarity}${deal.featured ? " shp-deal--featured" : ""}${
        deal.owned ? " is-owned" : ""
      }`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className={`shp-item__art${thumb ? " has-thumb" : ""}${thumb && deal.kind !== "skin" ? " is-contain" : ""}`}>
        {thumb ? (
          <img className="shp-item__thumb" src={skinAssetUrl(thumb)} alt="" loading="lazy" />
        ) : (
          <span className="shp-item__glyph">
            <Ico d={ICO[deal.kind] ?? ICO.emblem!} />
          </span>
        )}
        <span className="shp-item__rarity">{RARITY_LABEL[deal.rarity] ?? deal.rarity}</span>
        <span className="shp-deal__off">-{deal.discountPct}%</span>
        {deal.featured ? <span className="shp-deal__flag">Oferta do dia</span> : null}
        {onView ? (
          <button
            type="button"
            className="shp-item__view"
            data-sfx="select"
            onClick={onView}
            aria-label={`Ver ${deal.name} em 3D`}
          >
            <Ico d={VIEW_3D_ICO} />
            Ver em 3D
          </button>
        ) : null}
      </div>
      <div className="shp-item__body">
        <span className="shp-item__kind">{KIND_LABEL[deal.kind] ?? deal.kind}</span>
        <h3 className="shp-item__name">{deal.name}</h3>
        <p className="shp-deal__ends">Termina em {clock(Date.parse(deal.endsAt), now)}</p>
      </div>
      <button
        type="button"
        className={`shp-item__buy${short ? " is-short" : ""}`}
        data-sfx="confirm"
        disabled={deal.owned}
        onClick={onBuy}
        aria-label={
          deal.owned
            ? `${deal.name}: você já possui`
            : `Comprar ${deal.name} por ${fmt(deal.price)} ${unit} (de ${fmt(deal.basePrice)})`
        }
      >
        <span className="shp-item__price">
          <Cur c={deal.currency} />
          {fmt(deal.price)}
          <s className="shp-deal__was">{fmt(deal.basePrice)}</s>
        </span>
        <span className="shp-item__cta">
          {deal.owned ? "Possuído" : short ? `faltam ${fmt(deal.price - balance)}` : "Comprar"}
        </span>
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
  accountEmail,
  onNavigate,
  onOpenSeason,
  payNotice,
  onPayNoticeConsumed,
}: Props) {
  const [tab, setTab] = useState<Tab>("offers");
  useDecals();
  const [rotation, setRotation] = useState<Remote<ShopRotation>>({ status: "loading" });
  const [rotationRetry, setRotationRetry] = useState(0);
  const now = useNow(1000);
  const [filter, setFilter] = useState<KindFilter>("all");
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const [bundles, setBundles] = useState<ShopBundle[]>([]);
  /** Skin aberta na prévia 3D. */
  const [viewing, setViewing] = useState<ShopItem | null>(null);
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
    fetchShopCatalogFull(apiToken)
      .then((data) => {
        if (cancelled) return;
        setItems(data.items);
        setBundles(data.bundles);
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

  // Vitrine: carrega à parte (se falhar, o resto da loja segue funcionando).
  useEffect(() => {
    let cancelled = false;
    setRotation((r) => (r.status === "ready" ? r : { status: "loading" }));
    fetchShopRotation(apiToken)
      .then((data) => {
        if (!cancelled) setRotation({ status: "ready", data });
      })
      .catch((e: unknown) => {
        if (!cancelled) setRotation({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [apiToken, rotationRetry]);

  // Virou o dia com a loja aberta: busca a vitrine nova.
  const refreshesAt = rotation.status === "ready" ? Date.parse(rotation.data.refreshesAt) : Number.NaN;
  const rotationStale = Number.isFinite(refreshesAt) && now >= refreshesAt + 1500;
  useEffect(() => {
    if (rotationStale) setRotationRetry((n) => n + 1);
  }, [rotationStale]);

  useEffect(() => {
    if (!payNotice) return;
    setToast(payNotice);
    onPayNoticeConsumed?.();
  }, [payNotice, onPayNoticeConsumed]);

  useEffect(() => {
    if (!toast) return;
    const ms = toast.kicker.startsWith("Pagamento") ? 12_000 : NOTICE_MS;
    const t = window.setTimeout(() => setToastState(null), ms);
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

  // Destaque: o mais caro que o piloto ainda não tem.
  const featured =
    [...shopItems].filter((i) => !i.owned).sort((a, b) => b.costDashiCoins - a.costDashiCoins)[0] ?? null;
  // Em "Todos" o destaque não se repete na grade; num filtro, ele aparece junto da categoria.
  const listed = shopItems.filter((i) =>
    filter === "all" ? i.id !== featured?.id : i.kind === filter,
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
    const money = p.kind === "pack" || (p.kind === "pass" && p.pay === "brl");
    if (money && !accountEmail) {
      setToast({
        tone: "err",
        kicker: "Conta necessária",
        title: "Cadastre um e-mail para pagar com Pix ou cartão",
        detail: "A conta fica em Configurações.",
      });
      return;
    }
    setPending(p);
  };

  const confirm = async () => {
    if (!pending || !apiToken) return;
    setBusy(true);
    try {
      if (pending.kind === "deal") {
        const res = await purchaseRotationApi(apiToken, pending.deal.offerId);
        setRotation({ status: "ready", data: { offers: res.offers, refreshesAt: res.refreshesAt } });
        onDashiCoins(res.wallet.dashiCoins);
        onProgress({ ...progress, credits: res.wallet.credits });
        setToast(done(pending.deal.name));
      } else if (pending.kind === "item") {
        const res = await purchaseItemApi(apiToken, pending.item.id);
        onDashiCoins(res.wallet.dashiCoins);
        const boughtId = pending.item.id;
        setItems((list) => list?.map((i) => (i.id === boughtId ? { ...i, owned: true } : i)) ?? list);
        setBundles((list) =>
          list.map((b) => {
            const nextItems = b.items.map((p) => (p.id === boughtId ? { ...p, owned: true } : p));
            return { ...b, items: nextItems, owned: nextItems.every((p) => p.owned) };
          }),
        );
        setToast(done(pending.item.name));
      } else if (pending.kind === "bundle") {
        const res = await purchaseBundleApi(apiToken, pending.bundle.id);
        onDashiCoins(res.wallet.dashiCoins);
        const granted = new Set(res.granted);
        setItems((list) => list?.map((i) => (granted.has(i.id) ? { ...i, owned: true } : i)) ?? list);
        setBundles((list) =>
          list.map((b) => {
            const nextItems = b.items.map((p) => (granted.has(p.id) ? { ...p, owned: true } : p));
            return { ...b, items: nextItems, owned: nextItems.every((p) => p.owned) };
          }),
        );
        setToast(done(pending.bundle.name));
      } else if (pending.kind === "premium") {
        const res = await purchasePremiumApi(apiToken, pending.item.id);
        onDashiCoins(res.wallet.dashiCoins);
        onProgress({ ...progress, credits: res.wallet.credits });
        setToast(done(pending.item.name));
      } else if (pending.kind === "pack") {
        const res = await startCheckout(apiToken, { kind: "dc_pack", packId: pending.pack.id });
        window.location.assign(res.url);
        return;
      } else if (pending.pay === "brl") {
        const res = await startCheckout(apiToken, { kind: "pass", offerId: pending.offer.id });
        window.location.assign(res.url);
        return;
      } else {
        const res = await buyPassWithDcApi(apiToken, pending.offer.id);
        onDashiCoins(res.wallet.dashiCoins);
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
          : pending.kind === "bundle"
            ? pending.bundle.name
            : pending.kind === "pass"
              ? pending.offer.name
              : pending.kind === "deal"
                ? pending.deal.name
                : pending.item.name;
      const meter =
        f.code === "insufficient_dc" && pending.kind === "item"
          ? { have: dashiCoins, need: pending.item.costDashiCoins, unit: "DC" }
          : f.code === "insufficient_dc" && pending.kind === "bundle"
            ? { have: dashiCoins, need: pending.bundle.costDashiCoins, unit: "DC" }
            : f.code === "insufficient_dc" && pending.kind === "premium"
            ? { have: dashiCoins, need: pending.item.costDashiCoins, unit: "DC" }
            : f.code === "insufficient_dc" && pending.kind === "pass"
              ? { have: dashiCoins, need: pending.offer.priceDc, unit: "DC" }
            : f.code === "insufficient_credits" && pending.kind === "deal"
              ? { have: progress.credits, need: pending.deal.price, unit: "CR" }
              : f.code === "insufficient_dc" && pending.kind === "deal"
                ? { have: dashiCoins, need: pending.deal.price, unit: "DC" }
                : undefined;
      // A vitrine virou: mostra a nova.
      if (f.code === "offer_expired" || f.code === "already_owned") setRotationRetry((n) => n + 1);
      if (f.code === "already_owned" && pending.kind === "item") {
        const ownedId = pending.item.id;
        setItems((list) => list?.map((i) => (i.id === ownedId ? { ...i, owned: true } : i)) ?? list);
      }
      setToast({
        tone: "err",
        kicker: `Compra recusada · ${name}`,
        title: f.title,
        detail: f.detail,
        meter,
        action:
          f.code === "insufficient_dc"
            ? { label: "Comprar Dashi Coins", onClick: () => { setToastState(null); setPending(null); setTab("premium"); } }
            : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: "offers", label: "Destaques" },
    { id: "credits", label: "Cosméticos" },
    { id: "premium", label: "Dashi Coins" },
    { id: "pass", label: "Passe" },
  ];


  return (
    <>
      <MenuTop
        mode="hub"
        kicker="STORE"
        title="Loja"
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
          {/* ============================ DESTAQUES ============================ */}
          <div className={`hub-panel${tab === "offers" ? " is-on" : ""}`} hidden={tab !== "offers"}>
            {tab === "offers" ? (() => {
              const SEVEN_DAYS_MS = 7 * 86_400_000;
              const newItems = (items ?? [])
                .filter((i) => i.createdAt && now - Date.parse(i.createdAt) <= SEVEN_DAYS_MS)
                .sort((a, b) => Date.parse(b.createdAt!) - Date.parse(a.createdAt!));
              return (
              <div className="car-main">
                <SectionHead
                  kicker="Loja · Vitrine"
                  title="Destaques"
                  aside={
                    rotation.status === "ready" ? (
                      <span className="shp-wallet shp-renew" title="Hora UTC">
                        <small>Renova em</small>
                        <strong>{clock(refreshesAt, now)}</strong>
                      </span>
                    ) : undefined
                  }
                />
                <p className="car-sub">Ofertas do dia</p>
                <RemoteGate
                  state={rotation}
                  what="a vitrine"
                  onRetry={() => setRotationRetry((n) => n + 1)}
                >
                  {(data) =>
                    data.offers.length === 0 ? (
                      <p className="car-empty">Nenhuma oferta agora. Volte depois da virada do dia.</p>
                    ) : (
                      <>
                        <p className="car-sub shp-deal__intro">
                          Itens com desconto que trocam todo dia. Cosméticos, sem efeito em combate.
                        </p>
                        <div className="shp-grid shp-deals">
                          {data.offers.map((deal, i) => {
                            const catItem = (items ?? []).find((it) => it.id === deal.itemId);
                            return (
                              <DealCard
                                key={deal.offerId}
                                deal={deal}
                                balance={deal.currency === "cr" ? progress.credits : dashiCoins}
                                now={now}
                                delay={i * 60}
                                onBuy={() => ask({ kind: "deal", deal })}
                                thumb={catItem?.thumb}
                                onView={catItem && viewable(catItem) ? () => setViewing(catItem) : undefined}
                              />
                            );
                          })}
                        </div>
                      </>
                    )
                  }
                </RemoteGate>

                <p className="car-sub" style={{ marginTop: 28 }}>Novidades · últimos 7 dias</p>
                {newItems.length === 0 ? (
                  <p className="car-empty">Nenhum lançamento nos últimos 7 dias.</p>
                ) : (
                  <div className="shp-grid">
                    {newItems.map((item, i) => {
                      const dcl = item.kind === "decal" ? publishedDecal(item.id) : null;
                      const dclMeta = dcl ? decalMetaText(dcl.slot) : null;
                      return (
                        <ItemCard
                          key={item.id}
                          name={item.name}
                          kind={item.kind}
                          rarity={item.rarity}
                          price={item.costDashiCoins}
                          currency="dc"
                          balance={dashiCoins}
                          owned={item.owned === true}
                          delay={Math.min(i, 10) * 40}
                          onBuy={() => ask({ kind: "item", item })}
                          thumb={item.thumb}
                          aircraft={item.aircraft}
                          subtitle={dclMeta ? `Ponto: ${dclMeta.slotLabel} · Serve em: ${dclMeta.fitsText}` : undefined}
                          onView={viewable(item) ? () => setViewing(item) : undefined}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })() : null}
          </div>

          {/* ========================== COSMÉTICOS (DC) ========================== */}
          <div className={`hub-panel${tab === "credits" ? " is-on" : ""}`} hidden={tab !== "credits"}>
            {tab === "credits" && !catalogReady ? catalogGate : tab === "credits" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Loja · Cosméticos"
                  title="Arsenal visual"
                  aside={
                    <>
                      <span className="shp-wallet">
                        <Cur c="dc" />
                        <strong>{fmt(dashiCoins)}</strong>
                        <small>disponíveis</small>
                      </span>
                    </>
                  }
                />

                {featured ? (
                  <article className="shp-feature">
                    <div className={`shp-feature__art${featured.thumb ? " has-thumb" : ""}${featured.thumb && featured.kind !== "skin" ? " is-contain" : ""}`} aria-hidden>
                      {featured.thumb ? <img src={skinAssetUrl(featured.thumb)} alt="" /> : null}
                    </div>
                    <div className="shp-feature__body">
                      <p className="shp-feature__kicker">
                        <span className="shp-flag">Destaque</span>
                        {RARITY_LABEL[featured.rarity] ?? featured.rarity} · {KIND_LABEL[featured.kind] ?? featured.kind}
                        {featured.aircraft != null
                          ? ` · ${FLEET.find((e) => e.aircraft === featured.aircraft)?.shortLabel ?? ""}`
                          : ""}
                      </p>
                      <h3 className="shp-feature__name">{featured.name}</h3>
                      <p className="shp-feature__copy">
                        {featured.aircraft != null ? "Pintura exclusiva desta aeronave. " : ""}Visual completo para sua aeronave. Sem efeito em combate: o que conta lá em cima é a sua pilotagem.
                      </p>
                      <div className="shp-feature__row">
                        <span className="shp-feature__price">
                          <Cur c="dc" />
                          {fmt(featured.costDashiCoins)}
                        </span>
                        <button
                          type="button"
                          className="hg-cta"
                          data-sfx="confirm"
                          onClick={() => ask({ kind: "item", item: featured })}
                        >
                          Comprar
                        </button>
                        {viewable(featured) ? (
                          <button type="button" className="hg-ghost shp-feature__view" data-sfx="select" onClick={() => setViewing(featured)}>
                            <Ico d={VIEW_3D_ICO} />
                            Ver em 3D
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                ) : null}

                {bundles.length > 0 ? (
                  <section className="shp-bundles" aria-label="Pacotes">
                    <p className="car-sub">Pacotes</p>
                    <div className="shp-bundles__grid">
                      {bundles.map((b) => {
                        const off = b.totalDc > b.costDashiCoins ? Math.round((1 - b.costDashiCoins / b.totalDc) * 100) : 0;
                        const can = dashiCoins >= b.costDashiCoins;
                        return (
                          <article key={b.id} className={`shp-bundle rarity-${b.rarity}${b.owned ? " is-owned" : ""}`}>
                            {b.coverUrl ? <img className="shp-bundle__cover" src={skinAssetUrl(b.coverUrl)} alt="" loading="lazy" /> : null}
                            <div className="shp-bundle__head">
                              <span className="shp-bundle__tag">
                                {RARITY_LABEL[b.rarity] ?? b.rarity} · {b.items.length} peças
                              </span>
                              {off > 0 ? <span className="shp-bundle__off">-{off}%</span> : null}
                            </div>
                            <h3 className="shp-bundle__name">{b.name}</h3>
                            <div className="shp-bundle__thumbs">
                              {b.items.map((p) => (
                                <div key={p.id} className={`shp-bundle__piece${p.owned ? " is-owned" : ""}`} title={p.name}>
                                  {p.thumb ? (
                                    <img src={skinAssetUrl(p.thumb)} alt={p.name} />
                                  ) : (
                                    <span>{KIND_LABEL[p.kind] ?? p.kind}</span>
                                  )}
                                  <small>{p.name}</small>
                                </div>
                              ))}
                            </div>
                            <div className="shp-bundle__foot">
                              <div className="shp-bundle__price">
                                <Cur c="dc" />
                                <strong>{fmt(b.costDashiCoins)}</strong>
                                {b.totalDc > b.costDashiCoins ? <s className="shp-deal__was">{fmt(b.totalDc)}</s> : null}
                              </div>
                              {b.owned ? (
                                <span className="shp-bundle__owned">Possuído</span>
                              ) : (
                                <button
                                  type="button"
                                  className="hg-cta"
                                  data-sfx="confirm"
                                  disabled={!can}
                                  onClick={() => ask({ kind: "bundle", bundle: b })}
                                >
                                  Comprar
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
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
                    {listed.map((item, i) => {
                      const dcl = item.kind === "decal" ? publishedDecal(item.id) : null;
                      const dclMeta = dcl ? decalMetaText(dcl.slot) : null;
                      return (
                        <ItemCard
                          key={item.id}
                          name={item.name}
                          kind={item.kind}
                          rarity={item.rarity}
                          price={item.costDashiCoins}
                          currency="dc"
                          balance={dashiCoins}
                          owned={item.owned === true}
                          delay={Math.min(i, 10) * 40}
                          onBuy={() => ask({ kind: "item", item })}
                          thumb={item.thumb}
                          aircraft={item.aircraft}
                          subtitle={dclMeta ? `Ponto: ${dclMeta.slotLabel} · Serve em: ${dclMeta.fitsText}` : undefined}
                          onView={viewable(item) ? () => setViewing(item) : undefined}
                        />
                      );
                    })}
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
                  {passOffers.map((offer, i) => (
                    <article
                      key={offer.id}
                      className="shp-offer is-best"
                      style={{ animationDelay: `${120 + i * 80}ms` }}
                    >
                      <p className="shp-offer__kicker">Um preço só</p>
                      <h3 className="shp-offer__name">{offer.name}</h3>
                      <ul className="shp-offer__list">
                        <li>Trilha premium completa · {SEASON_LEVELS} níveis</li>
                        <li className="is-dim">Sem nível avulso · sem moeda de volta</li>
                      </ul>
                      <div className="shp-offer__foot">
                        <span className="shp-offer__price">{brl(offer.priceBrl)}</span>
                        <button
                          type="button"
                          className="hg-cta"
                          data-sfx="confirm"
                          onClick={() => ask({ kind: "pass", offer, pay: "brl" })}
                        >
                          Comprar
                        </button>
                      </div>
                      <div className="shp-offer__foot">
                        <span className="shp-offer__price">
                          <Cur c="dc" /> {fmt(offer.priceDc)}
                        </span>
                        <button
                          type="button"
                          className="hg-ghost shp-offer__btn"
                          data-sfx="confirm"
                          onClick={() => ask({ kind: "pass", offer, pay: "dc" })}
                        >
                          Usar Dashi Coins
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </main>

      {toast ? (
        <Notice
          key={toast.id}
          data={toast}
          ms={toast.kicker.startsWith("Pagamento") ? 12_000 : NOTICE_MS}
          onClose={() => setToastState(null)}
        />
      ) : null}

      {viewing ? (() => {
        const cur = items?.find((i) => i.id === viewing.id) ?? viewing;
        const dcl = cur.kind === "decal" ? publishedDecal(cur.id) : null;
        if (dcl) {
          return (
            <DecalViewer
              item={cur}
              decal={dcl}
              balance={dashiCoins}
              preferredAircraft={progress.aircraft}
              onClose={() => setViewing(null)}
              onBuy={() => {
                setViewing(null);
                ask({ kind: "item", item: cur });
              }}
            />
          );
        }
        return (
          <SkinViewer
            item={cur}
            balance={dashiCoins}
            onClose={() => setViewing(null)}
            onBuy={() => {
              setViewing(null);
              ask({ kind: "item", item: cur });
            }}
          />
        );
      })() : null}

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
                    : pending.kind === "bundle"
                      ? pending.bundle.name
                      : pending.kind === "deal"
                        ? pending.deal.name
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
              {pending.kind === "deal" ? (
                <>
                  <div>
                    <dt>Preço · -{pending.deal.discountPct}%</dt>
                    <dd>
                      <Cur c={pending.deal.currency} /> {fmt(pending.deal.price)}{" "}
                      <s className="shp-deal__was">{fmt(pending.deal.basePrice)}</s>
                    </dd>
                  </div>
                  <div>
                    <dt>Saldo após</dt>
                    {(() => {
                      const bal = pending.deal.currency === "cr" ? progress.credits : dashiCoins;
                      return (
                        <dd className={bal < pending.deal.price ? "is-neg" : ""}>
                          <Cur c={pending.deal.currency} /> {fmt(bal - pending.deal.price)}
                        </dd>
                      );
                    })()}
                  </div>
                </>
              ) : pending.kind === "item" ? (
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
              ) : pending.kind === "bundle" ? (
                <>
                  <div>
                    <dt>Peças</dt>
                    <dd>{pending.bundle.items.map((p) => p.name).join(", ")}</dd>
                  </div>
                  <div>
                    <dt>Preço</dt>
                    <dd>
                      <Cur c="dc" /> {fmt(pending.bundle.costDashiCoins)}
                    </dd>
                  </div>
                  <div>
                    <dt>Saldo após</dt>
                    <dd className={dashiCoins < pending.bundle.costDashiCoins ? "is-neg" : ""}>
                      <Cur c="dc" /> {fmt(dashiCoins - pending.bundle.costDashiCoins)}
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
                    <dd>Trilha premium da temporada</dd>
                  </div>
                  <div>
                    <dt>Valor</dt>
                    <dd>
                      {pending.pay === "dc" ? (
                        <>
                          <Cur c="dc" /> {fmt(pending.offer.priceDc)}
                        </>
                      ) : (
                        brl(pending.offer.priceBrl)
                      )}
                    </dd>
                  </div>
                  {pending.pay === "dc" ? (
                    <div>
                      <dt>Saldo após</dt>
                      <dd className={dashiCoins < pending.offer.priceDc ? "is-neg" : ""}>
                        <Cur c="dc" /> {fmt(dashiCoins - pending.offer.priceDc)}
                      </dd>
                    </div>
                  ) : null}
                </>
              )}
            </dl>
            <p className="shp-confirm__note">
              {pending.kind === "pack" || (pending.kind === "pass" && pending.pay === "brl")
                ? "O pagamento abre na InfinitePay, com Pix ou cartão. O item entra na conta quando o pagamento for confirmado."
                : "Itens cosméticos · sem efeito em combate"}
            </p>
            {pending.kind === "pack" || (pending.kind === "pass" && pending.pay === "brl") ? (
              <p className="shp-confirm__note">
                Ao continuar, você declara ter {LEGAL_PURCHASE_AGE} anos ou mais e aceita a{" "}
                <LegalLink doc="purchases">Política de Compras e Reembolso</LegalLink>.
              </p>
            ) : null}
            <footer className="hg-info__foot">
              <button type="button" className="hg-ghost" data-sfx="select" disabled={busy} onClick={() => setPending(null)}>
                Cancelar
              </button>
              <button type="button" className="hg-cta" data-sfx="confirm" disabled={busy} onClick={() => void confirm()}>
                {(() => {
                  const money = pending.kind === "pack" || (pending.kind === "pass" && pending.pay === "brl");
                  if (busy) return money ? "Abrindo…" : "Processando…";
                  return money ? "Ir ao pagamento" : "Confirmar";
                })()}
              </button>
            </footer>
          </div>
        ) : null}
      </div>
    </>
  );
}
