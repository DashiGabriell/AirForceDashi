import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AIRCRAFT_ROLE_LABEL,
  FLEET,
  WEAPON_CATEGORY_LABEL,
  aircraftGun,
  aircraftIdOf,
  aircraftProfile,
  ammoForGun,
  gunAmmoName,
  gunForAircraft,
  gunMagazineSeconds,
  gunRoundsPerSecond,
  DEFAULT_GUN_AMMO,
  currentLoadout,
  defaultLoadoutFor,
  fleetByGeneration,
  fleetEntry,
  resolveLoadoutPerformance,
  setAaWeapon,
  setAgWeapon,
  setEffect,
  setGunAmmo,
  setEmblem,
  setSkin,
  jetSkinById,
  onJetSkinsChanged,
  textureSkinsFor,
  weaponById,
  weaponsForAircraft,
  type LocalProgress,
  JET_EFFECTS,
  JET_EMBLEMS,
  PUBLISHED_EMBLEM_RE,
} from "@afd/game-core";
import {
  CHALLENGE_EVENT_CAP,
  DECAL_SLOTS,
  MASTERY_MAX_LEVEL,
  MASTERY_THRESHOLDS,
  masteryRewardsFor,
  type AircraftId,
} from "@afd/economy";
import {
  createJetHangarPreview,
  type JetHangarPreviewHandle,
} from "@afd/game-render";
import {
  Aircraft,
  AIRCRAFT_ID_BY_ENUM,
  aircraftDecalSlots,
  type DecalSlotId,
} from "@afd/shared-types";
import {
  challengesFromSnapshot,
  chooseStarterApi,
  equipItemApi,
  fetchMastery,
  fetchShop,
  loadErrorMessage,
  setActiveChallengeApi,
  setDecalApi,
  unequipKindApi,
  type MasteryRow,
  type Remote,
} from "./api/economyClient";
import {
  publishedDecal,
  publishedEmblem,
  resolveDecalLooks,
  setMyDecalLoadout,
  setMyDecalOptimistic,
  useDecals,
  useEmblems,
  useMyDecals,
  type ClientDecalLoadout,
} from "./api/publishedCosmetics";
import {
  hangarChallenges,
  setLocalActiveChallenge,
  starterSwappable,
  swapLocalStarter,
} from "./aircraftChallenges";
import { RemoteGate } from "./Career";
import { CountryFlag } from "./CountryFlag";
import { FleetCardThumb } from "./FleetCardThumb";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";
import { Notice, NOTICE_MS, type NoticeData } from "./Notice";
import { friendlyError } from "./api/errorText";
import { lobbySession } from "./net/lobbySession";
import { StatRadar, type StatRadarPoint } from "./StatRadar";

type Tab = "fleet" | "equip" | "mastery";
type FleetFilter = "all" | "owned" | "locked";

const JET_RADAR_AXIS = [
  "speed",
  "acceleration",
  "maneuver",
  "energy",
  "payload",
  "rcs",
] as const;

const AXIS_LABEL: Record<(typeof JET_RADAR_AXIS)[number], string> = {
  speed: "Veloc.",
  acceleration: "Acel.",
  maneuver: "Manobra",
  energy: "Energia",
  payload: "Carga",
  rcs: "Furtiv.",
};

function jetRadarPoints(
  perf: ReturnType<typeof resolveLoadoutPerformance>,
  deltas: number[],
): StatRadarPoint[] {
  return JET_RADAR_AXIS.map((id, i) => {
    const s = perf.displayStats.find((row) => row.id === id);
    const raw = s?.value ?? 50;
    const value = Math.round(id === "rcs" ? 100 - raw : raw);
    const delta = deltas[i] ?? 0;
    const point: StatRadarPoint = { label: AXIS_LABEL[id] ?? s?.label ?? id, value };
    if (delta !== 0) point.delta = delta;
    return point;
  });
}

interface Props {
  progress: LocalProgress;
  onProgress: (p: LocalProgress) => void;
  apiToken: string | null;
  dashiCoins?: number;
  onNavigate: (hub: HubId) => void;
}

const SKIN_CHIPS = [
  { id: "factory", label: "Default", swatch: "linear-gradient(135deg,#7d848c,#3d4248)" },
  { id: "ghost", label: "Lake Dusk", swatch: "linear-gradient(135deg,#9fb4c8,#4a5f73)" },
  { id: "night", label: "Night Ops", swatch: "linear-gradient(135deg,#2b2f36,#0c0d10)" },
];

/**
 * Tintas para qualquer aeronave + as skins de textura feitas para esta. As de
 * textura vêm da loja: sem a posse (`owned`), aparecem trancadas.
 */
function skinChipsFor(aircraft: Aircraft, owned: ReadonlySet<string>) {
  return [
    ...SKIN_CHIPS.map((c) => ({ ...c, locked: false })),
    ...textureSkinsFor(aircraft).map((skin) => ({
      id: skin.id,
      label: skin.label,
      swatch: skin.thumb ? `center / cover no-repeat url("${skin.thumb}")` : "#59606a",
      locked: !owned.has(skin.id),
    })),
  ];
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Nome do modo no texto do desafio. */
const MODE_LABEL: Record<string, string> = {
  checkpoint: "Checkpoint",
  antidrone: "Anti-Drone",
  targetpractice: "Tiro ao Alvo",
  attack: "Ataque",
  tvt: "Team vs Team",
};

/* ------------------------------------------------------------------ */
/* Ícones                                                              */
/* ------------------------------------------------------------------ */

function Ico({ d, className }: { d: string; className?: string }) {
  return (
    <svg className={`hg-ico${className ? ` ${className}` : ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICO = {
  aa: "M3 11.2h13l5 .8-5 .8H3zM3 11.2 1 8h3l2.4 3.2zM3 12.8 1 16h3l2.4-3.2zM12 11.2l1.6-2.2h2l-1 2.2zM12 12.8l1.6 2.2h2l-1-2.2z",
  ag: "M8 4h8l2 4v6l-6 6-6-6V8zm2 2-1 2.5V13l3 3 3-3V8.5L14 6z",
  gun: "M2 9h7l1.5 1.5v3L9 15H2zM10.5 10.2h11v1.2h-11zM10.5 12.6h11v1.2h-11z",
  skin: "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z",
  emblem: "M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5zm0 4 1.6 3.3 3.6.5-2.6 2.5.6 3.6L12 14.2l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z",
  fx: "M13 2 4 14h6l-1 8 9-12h-6z",
  lock: "M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10zm2 0h6V7a3 3 0 0 0-6 0z",
  check: "m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 11-11-1.4-1.4z",
  info: "M11 10h2v8h-2zm0-4h2v2h-2z",
  star: "m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z",
  rotate: "M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z",
  back: "M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z",
};

/* ------------------------------------------------------------------ */
/* Peças                                                               */
/* ------------------------------------------------------------------ */

function SectionHead({
  kicker,
  title,
  aside,
}: {
  kicker: string;
  title: string;
  aside?: ReactNode;
}) {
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

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <span className="hg-mini">
      <span className="hg-mini__label">{label}</span>
      <span className="hg-mini__bar">
        <span style={{ width: `${Math.max(4, Math.min(100, value))}%` }} />
      </span>
    </span>
  );
}

/** Ranhura do loadout: rótulo com ícone, item atual e opções. */
function Slot({
  icon,
  label,
  current,
  children,
  delay,
}: {
  icon: string;
  label: string;
  current: string;
  children: ReactNode;
  delay: number;
}) {
  return (
    <section className="hg-slot" style={{ animationDelay: `${delay}ms` }}>
      <header className="hg-slot__head">
        <span className="hg-slot__icon">
          <Ico d={icon} />
        </span>
        <span className="hg-slot__label">{label}</span>
        <span className="hg-slot__current">{current}</span>
      </header>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Mastery                                                             */
/* ------------------------------------------------------------------ */

interface MasteryView {
  aircraftId: string;
  xp: number;
  level: number;
}

function masteryProgress(xp: number, level: number) {
  if (level >= MASTERY_MAX_LEVEL) return { into: 1, need: 1, pct: 100, maxed: true };
  const from = MASTERY_THRESHOLDS[level - 1] ?? 0;
  const to = MASTERY_THRESHOLDS[level] ?? from + 1;
  const into = Math.max(0, xp - from);
  const need = Math.max(1, to - from);
  return { into, need, pct: Math.min(100, (into / need) * 100), maxed: false };
}

function rewardIcon(kind: string): string {
  if (kind === "title") return ICO.star;
  return ICO.emblem;
}

function MasteryTab({
  rows,
  activeId,
  ownedAircraft,
}: {
  rows: MasteryView[];
  activeId: string;
  ownedAircraft: Aircraft[];
}) {
  const ownedIds = new Set(ownedAircraft.map((a) => aircraftIdOf(a)));
  const byId = new Map(rows.map((r) => [r.aircraftId, r]));
  const [sel, setSel] = useState(activeId);
  useEffect(() => setSel(activeId), [activeId]);

  const selEntry = FLEET.find((e) => e.id === sel) ?? fleetEntry(FLEET[0]!.aircraft);
  const row = byId.get(sel) ?? { aircraftId: sel, xp: 0, level: 1 };
  const prog = masteryProgress(row.xp, row.level);
  const rewards = masteryRewardsFor(sel as AircraftId);
  const title = rewards.find((r) => r.kind === "title");
  const next = rewards.find((r) => r.level > row.level) ?? null;

  const list = FLEET.filter((e) => ownedIds.has(e.id))
    .map((e) => ({ entry: e, m: byId.get(e.id) ?? { aircraftId: e.id, xp: 0, level: 1 } }))
    .sort((a, b) => b.m.xp - a.m.xp);

  return (
    <div className="car-main">
      <SectionHead
        kicker="Hangar · Maestria"
        title="Mastery"
        aside={
          <span className="hg-pill">
            <Ico d={ICO.info} /> Somente cosmético · sem vantagem em combate
          </span>
        }
      />

      <article className="hg-mhero car-card">
        <div className="hg-mhero__thumb">
          <FleetCardThumb aircraft={selEntry.aircraft} label={selEntry.label} active />
          <span className="hg-mhero__lv">
            <small>Nível</small>
            {row.level}
            <small>/ {MASTERY_MAX_LEVEL}</small>
          </span>
        </div>
        <div className="hg-mhero__body">
          <p className="hg-mhero__kicker">{AIRCRAFT_ROLE_LABEL[aircraftProfile(selEntry.aircraft).role]}</p>
          <h3 className="hg-mhero__name">{selEntry.label}</h3>
          <p className="hg-mhero__title">
            <Ico d={ICO.star} />
            {row.level >= (title?.level ?? 99) ? title?.label : `Título «${title?.label ?? "Ace"}» no nível ${title?.level ?? 5}`}
          </p>
          <div className="hg-mhero__xp">
            <div className="car-xpbar">
              <span style={{ width: `${prog.pct}%` }} />
            </div>
            <p className="hg-mhero__xpline">
              {prog.maxed ? (
                <strong>Maestria completa</strong>
              ) : (
                <>
                  <strong>{fmt(prog.into)}</strong> / {fmt(prog.need)} XP
                  <span>· faltam {fmt(prog.need - prog.into)} para o nível {row.level + 1}</span>
                </>
              )}
            </p>
          </div>
          {next ? (
            <p className="hg-mhero__next">
              Próxima recompensa <strong>Nv {next.level} · {next.label}</strong>
            </p>
          ) : null}
        </div>
      </article>

      <p className="car-sub">Trilha de recompensas</p>
      <ol className="hg-track">
        {Array.from({ length: MASTERY_MAX_LEVEL }, (_, i) => i + 1).map((lv, i) => {
          const r = rewards.find((x) => x.level === lv);
          const state = lv <= row.level ? "done" : lv === row.level + 1 ? "next" : "locked";
          return (
            <li
              key={lv}
              className={`hg-track__node is-${state}`}
              style={{ animationDelay: `${120 + i * 45}ms` }}
            >
              <span className="hg-track__lv">{lv}</span>
              <span className="hg-track__gem">
                {r ? (
                  <Ico d={rewardIcon(r.kind)} />
                ) : (
                  <Ico d={ICO.check} />
                )}
              </span>
              <span className="hg-track__label">{r?.label ?? "Início"}</span>
            </li>
          );
        })}
      </ol>

      <p className="car-sub">Suas aeronaves</p>
      {list.length === 0 ? (
        <p className="car-empty">Nenhuma aeronave no hangar.</p>
      ) : (
        <ul className="hg-mlist">
          {list.map(({ entry, m }, i) => {
            const p = masteryProgress(m.xp, m.level);
            return (
              <li key={entry.id} style={{ animationDelay: `${200 + i * 40}ms` }}>
                <button
                  type="button"
                  className={`hg-mrow${entry.id === sel ? " is-on" : ""}`}
                  data-sfx="select"
                  onClick={() => setSel(entry.id)}
                >
                  <span className="hg-mrow__lv">{m.level}</span>
                  <span className="hg-mrow__name">
                    {entry.label}
                    {entry.id === activeId ? <em>Em uso</em> : null}
                  </span>
                  <span className="hg-mrow__bar">
                    <span style={{ width: `${p.pct}%` }} />
                  </span>
                  <span className="hg-mrow__xp">{fmt(m.xp)} XP</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hangar                                                              */
/* ------------------------------------------------------------------ */

export function Hangar({
  progress,
  onProgress,
  apiToken,
  dashiCoins = 0,
  onNavigate,
}: Props) {
  const [tab, setTab] = useState<Tab>("fleet");
  const [filter, setFilter] = useState<FleetFilter>("all");
  const [busy, setBusy] = useState(false);
  /** Aviso de compra (id reinicia a animação quando o mesmo erro se repete). */
  const [err, setErrState] = useState<(NoticeData & { id: number }) | null>(null);
  const setErr = (n: NoticeData | null) =>
    setErrState((prev) => (n ? { ...n, id: (prev?.id ?? 0) + 1 } : null));
  const [onboardOpen, setOnboardOpen] = useState(false);
  /** Ficha da Frota (país / ano / radar do loadout padrão). */
  const [infoAircraft, setInfoAircraft] = useState<Aircraft | null>(null);
  const [mastery, setMastery] = useState<Remote<MasteryRow[]>>(
    apiToken ? { status: "loading" } : { status: "signedout" },
  );
  const [masteryRetry, setMasteryRetry] = useState(0);
  /** Preview focado no GLB do míssil (scroll + inspeção). */
  const [focusWeaponId, setFocusWeaponId] = useState<string | null>(null);
  /** Deltas do radar do jato vs loadout anterior (+ verde / − vermelho). */
  const [jetStatDeltas, setJetStatDeltas] = useState<number[]>(() =>
    JET_RADAR_AXIS.map(() => 0),
  );
  const prevJetValuesRef = useRef<number[] | null>(null);
  const prevJetKeyRef = useRef<string>("");
  const stageRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<JetHangarPreviewHandle | null>(null);

  useEffect(() => {
    if (tab !== "mastery") return;
    if (!apiToken) {
      setMastery({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setMastery((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchMastery(apiToken)
      .then((rows) => {
        if (!cancelled) setMastery({ status: "ready", data: rows });
      })
      .catch((e: unknown) => {
        if (!cancelled) setMastery({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [apiToken, tab, masteryRetry]);

  useEffect(() => {
    if (tab !== "fleet") setInfoAircraft(null);
  }, [tab]);

  /** Cosméticos que o jogador tem (skins de textura só com posse). null = carregando. */
  const [ownedItems, setOwnedItems] = useState<ReadonlySet<string> | null>(null);
  const publishedEmblems = useEmblems();
  const [, setSkinsRev] = useState(0);
  useEffect(() => onJetSkinsChanged(() => setSkinsRev((n) => n + 1)), []);
  useEffect(() => {
    if (!apiToken) {
      setOwnedItems(new Set());
      return;
    }
    let cancelled = false;
    fetchShop(apiToken)
      .then((items) => {
        if (!cancelled) setOwnedItems(new Set(items.filter((i) => i.owned).map((i) => i.id)));
      })
      .catch(() => {
        // Sem resposta: não tranca nada que já esteja em uso.
        if (!cancelled) setOwnedItems(null);
      });
    return () => {
      cancelled = true;
    };
  }, [apiToken]);
  const ownedSkins = useMemo(
    () => ownedItems ?? new Set(progress.skinId ? [progress.skinId] : []),
    [ownedItems, progress.skinId],
  );

  // Emblemas publicados no painel que o piloto tem (os do código são de todos).
  const publishedDecals = useDecals();
  const myDecals = useMyDecals(progress.aircraft);
  const decalSlots = useMemo(
    () => aircraftDecalSlots(progress.aircraft),
    [progress.aircraft],
  );
  const myDecalLooks = useMemo(
    () => resolveDecalLooks(myDecals),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myDecals, publishedDecals],
  );
  const chooseDecal = (slot: DecalSlotId, itemId: string | null) => {
    showAircraftPreview();
    const acId = AIRCRAFT_ID_BY_ENUM[progress.aircraft];
    setMyDecalOptimistic(acId, slot, itemId);
    if (apiToken) {
      setDecalApi(apiToken, acId, slot, itemId)
        .then((res) => setMyDecalLoadout(res.decalLoadout as ClientDecalLoadout))
        .catch(() => {
          /* mantém otimista; próxima sincronização acerta */
        });
    }
  };

  const ownedEmblems = useMemo(
    () => [...publishedEmblems.values()].filter((e) => (ownedItems ? ownedItems.has(e.id) : e.id === progress.emblemId)),
    [publishedEmblems, ownedItems, progress.emblemId],
  );
  const emblemsInShop = useMemo(
    () => !!ownedItems && [...publishedEmblems.values()].some((e) => !ownedItems.has(e.id)),
    [publishedEmblems, ownedItems],
  );
  const chooseEmblem = (id: string) => {
    showAircraftPreview();
    onProgress(setEmblem(progress, id));
    // O servidor guarda o emblema equipado (o Hangar já trocou na hora).
    if (apiToken) {
      const call = publishedEmblem(id) ? equipItemApi(apiToken, id) : unequipKindApi(apiToken, "emblem");
      call.catch(() => {
        /* fica a escolha local; o servidor acerta na próxima troca */
      });
    }
  };

  // Emblema publicado em uso sem posse (conta trocada): volta ao padrão.
  useEffect(() => {
    if (!ownedItems) return;
    if (PUBLISHED_EMBLEM_RE.test(progress.emblemId) && !ownedItems.has(progress.emblemId)) {
      onProgress(setEmblem(progress, "wing"));
    }
  }, [ownedItems, progress, onProgress]);

  // Skin de textura em uso sem posse (conta trocada, saiu da conta): volta à de fábrica.
  useEffect(() => {
    if (!ownedItems) return;
    if (jetSkinById(progress.skinId)?.texture && !ownedItems.has(progress.skinId)) {
      onProgress(setSkin(progress, "factory"));
    }
  }, [ownedItems, progress, onProgress]);

  useEffect(() => {
    if (!err) return;
    const t = window.setTimeout(() => setErrState(null), NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [err]);

  useEffect(() => {
    // F-22 = Aircraft enum 0 — nunca usar truthiness em Aircraft.
    if (infoAircraft == null && !onboardOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      setInfoAircraft(null);
      setOnboardOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoAircraft, onboardOpen]);

  useEffect(() => {
    if (tab !== "equip") {
      previewRef.current?.dispose();
      previewRef.current = null;
      setFocusWeaponId(null);
      return;
    }
    const canvas = stageRef.current;
    if (!canvas) return;
    const preview = createJetHangarPreview(canvas, progress.aircraft, {
      skinId: progress.skinId,
      emblemId: progress.emblemId,
      emblemImage: publishedEmblem(progress.emblemId)?.image ?? null,
      effectId: progress.effectId,
      loadout: currentLoadout(progress),
      decals: myDecalLooks,
    });
    previewRef.current = preview;
    return () => {
      preview.dispose();
      if (previewRef.current === preview) previewRef.current = null;
    };
    // Remount when opening Equipar; look updates via setters below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || tab !== "equip") return;
    preview.setAircraft(progress.aircraft);
    preview.setSkin(progress.skinId);
    preview.setEmblem(progress.emblemId, publishedEmblem(progress.emblemId)?.image ?? null);
    preview.setEffect(progress.effectId);
    preview.setLoadout(currentLoadout(progress));
    preview.setDecals(myDecalLooks);
    preview.focusWeapon(focusWeaponId);
  }, [
    tab,
    progress.aircraft,
    progress.skinId,
    progress.emblemId,
    progress.effectId,
    progress.loadouts,
    myDecalLooks,
    focusWeaponId,
    publishedEmblems,
  ]);

  const loadout = currentLoadout(progress);
  const aaOptions = weaponsForAircraft(progress.aircraft, "aa");
  const agOptions = weaponsForAircraft(progress.aircraft, "ag");
  const focusedWeapon = weaponById(focusWeaponId);
  const gunDef = gunForAircraft(progress.aircraft);
  const gunMount = aircraftGun(progress.aircraft);
  const gunAmmoOptions = ammoForGun(gunDef);
  const gunAmmoSel = loadout.gunAmmoId || DEFAULT_GUN_AMMO;
  const gunAmmoDef = gunAmmoOptions.find((a) => a.id === gunAmmoSel) ?? null;
  const activeEntry = fleetEntry(progress.aircraft);
  const loadoutPerf = resolveLoadoutPerformance(progress.aircraft, loadout);
  const jetKey = `${progress.aircraft}:${loadout.aaWeaponId}:${loadout.agWeaponId}`;

  useEffect(() => {
    if (prevJetKeyRef.current === jetKey) return;
    const values = jetRadarPoints(
      resolveLoadoutPerformance(progress.aircraft, {
        aaWeaponId: loadout.aaWeaponId,
        agWeaponId: loadout.agWeaponId,
      }),
      [],
    ).map((p) => p.value);
    const sameAircraft = prevJetKeyRef.current.startsWith(
      `${progress.aircraft}:`,
    );
    if (prevJetValuesRef.current && sameAircraft) {
      setJetStatDeltas(
        values.map((v, i) => v - (prevJetValuesRef.current?.[i] ?? v)),
      );
    } else {
      setJetStatDeltas(JET_RADAR_AXIS.map(() => 0));
    }
    prevJetValuesRef.current = values;
    prevJetKeyRef.current = jetKey;
  }, [
    jetKey,
    progress.aircraft,
    loadout.aaWeaponId,
    loadout.agWeaponId,
  ]);

  /** Três barras por card (loadout padrão): velocidade, manobra, furtividade. */
  const cardStats = useMemo(() => {
    const m = new Map<Aircraft, StatRadarPoint[]>();
    for (const e of FLEET) {
      m.set(
        e.aircraft,
        jetRadarPoints(resolveLoadoutPerformance(e.aircraft, defaultLoadoutFor(e.aircraft)), []),
      );
    }
    return m;
  }, []);

  const dossierStats = jetRadarPoints(loadoutPerf, jetStatDeltas);
  // F-22 = 0 — `infoAircraft ?` / `&&` quebram a ficha.
  const infoProfile =
    infoAircraft != null ? aircraftProfile(infoAircraft) : null;
  const infoPerf =
    infoAircraft != null
      ? resolveLoadoutPerformance(infoAircraft, defaultLoadoutFor(infoAircraft))
      : null;
  const infoRadar = infoPerf ? jetRadarPoints(infoPerf, []) : [];
  const infoOwned =
    infoAircraft != null
      ? progress.ownedAircraft.includes(infoAircraft)
      : false;
  const infoEntry = infoAircraft != null ? fleetEntry(infoAircraft) : null;

  const showAircraftPreview = () => setFocusWeaponId(null);

  const equip = (a: Aircraft) => {
    if (!progress.ownedAircraft.includes(a)) return;
    setFocusWeaponId(null);
    onProgress({ ...progress, aircraft: a });
  };

  /** Desafios de aeronave: o caça bloqueado abre voando, nunca com moeda. */
  const challenges = useMemo(() => hangarChallenges(progress), [progress]);
  const activeChallenge = challenges.active ? (challenges.byId.get(challenges.active) ?? null) : null;
  const activeChallengeEntry = activeChallenge
    ? (FLEET.find((e) => e.id === activeChallenge.aircraftId) ?? null)
    : null;
  const infoChallenge = infoEntry ? (challenges.byId.get(infoEntry.id) ?? null) : null;

  /** Marca o desafio do caça bloqueado (o progresso dos outros continua salvo). */
  const markChallenge = async (a: Aircraft) => {
    if (progress.ownedAircraft.includes(a)) {
      equip(a);
      return;
    }
    const entry = fleetEntry(a);
    if (challenges.active === entry.id) return;
    setErr(null);
    setBusy(true);
    try {
      if (apiToken) {
        const res = await setActiveChallengeApi(apiToken, entry.id);
        onProgress({ ...progress, challenges: challengesFromSnapshot(res) });
      } else {
        onProgress(setLocalActiveChallenge(progress, entry.id as AircraftId));
      }
      const ch = challenges.byId.get(entry.id);
      setErr({
        tone: "ok",
        kicker: "Desafio ativo",
        title: entry.label,
        detail: ch ? `${ch.title}: ${ch.progress}/${ch.target} ${ch.unit}.` : undefined,
      });
    } catch (e) {
      const f = friendlyError(e, "Não foi possível marcar o desafio");
      setErr({ tone: "err", kicker: "Desafio", title: f.title, detail: f.detail });
    } finally {
      setBusy(false);
    }
  };

  /** Guia de início: troca o caça inicial antes de voar; depois vira desafio. */
  const pickStarter = async (a: Aircraft) => {
    setOnboardOpen(false);
    if (progress.ownedAircraft.includes(a)) {
      equip(a);
      return;
    }
    const entry = fleetEntry(a);
    if (!starterSwappable(progress) || (entry.id !== "f22" && entry.id !== "f15")) {
      void markChallenge(a);
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      if (apiToken) {
        const res = await chooseStarterApi(apiToken, entry.id);
        onProgress({
          ...progress,
          ownedAircraft: [a],
          aircraft: a,
          challenges: challengesFromSnapshot(res),
        });
      } else {
        onProgress(swapLocalStarter(progress, entry.id));
      }
    } catch (e) {
      const f = friendlyError(e, "Não foi possível trocar o caça inicial");
      setErr({ tone: "err", kicker: "Caça inicial", title: f.title, detail: f.detail });
    } finally {
      setBusy(false);
    }
  };

  // Came from a multiplayer room (Loadout): back returns there, still connected.
  const backToRoom = !!lobbySession()?.room;


  const ownedCount = FLEET.filter((e) => progress.ownedAircraft.includes(e.aircraft)).length;

  const TABS: { id: Tab; label: string; hint: string }[] = [
    { id: "fleet", label: "Frota", hint: `${ownedCount}/${FLEET.length}` },
    { id: "equip", label: "Equipar", hint: activeEntry.shortLabel },
    { id: "mastery", label: "Mastery", hint: "" },
  ];

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="ARMORY"
        title="Hangar"
        dashiCoins={dashiCoins}
        {...(backToRoom
          ? { backLabel: "← Sala", onBack: () => onNavigate("lobby") }
          : { onBack: () => onNavigate("menu") })}
        onNavigate={onNavigate}
      />

      <main className="hub-shell hangar">
        <nav className="hub-side" aria-label="Hangar">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`hub-side__item${tab === t.id ? " is-on" : ""}`}
              data-sfx="select"
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.hint ? <span className="hg-side-hint">{t.hint}</span> : null}
            </button>
          ))}
        </nav>

        <section className="hub-main">
          {/* ============================ FROTA ============================ */}
          <div
            className={`hub-panel${tab === "fleet" ? " is-on" : ""}`}
            hidden={tab !== "fleet"}
          >
            <div className="car-main">
              <SectionHead
                kicker="Hangar · Frota"
                title="Aeronaves"
                aside={
                  <>
                    <div className="hg-filter" role="tablist" aria-label="Filtrar frota">
                      {(
                        [
                          ["all", "Todas"],
                          ["owned", "No hangar"],
                          ["locked", "Bloqueadas"],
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
                    <button
                      type="button"
                      className="hg-ghost"
                      data-sfx="select"
                      onClick={() => setOnboardOpen(true)}
                    >
                      Guia de início
                    </button>
                  </>
                }
              />

              {activeChallenge && activeChallengeEntry ? (
                <article className="hg-target" aria-label="Desafio ativo">
                  <div className="hg-target__thumb">
                    <FleetCardThumb
                      aircraft={activeChallengeEntry.aircraft}
                      label={activeChallengeEntry.label}
                      active={tab === "fleet"}
                    />
                  </div>
                  <div className="hg-target__body">
                    <p className="hg-target__kicker">Desafio ativo · próximo caça</p>
                    <h3 className="hg-target__name">{activeChallengeEntry.label}</h3>
                    <p className="hg-target__goal">
                      {activeChallenge.title} · modo{" "}
                      {activeChallenge.modes.map((m) => MODE_LABEL[m] ?? m).join(" ou ")}
                    </p>
                    <div className="hg-target__bar" aria-hidden>
                      <span
                        style={{
                          width: `${Math.min(100, (activeChallenge.progress / activeChallenge.target) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="hg-target__count">
                    <strong>{activeChallenge.progress}</strong>
                    <span>
                      / {activeChallenge.target} {activeChallenge.unit}
                    </span>
                  </div>
                  <p className="hg-target__rule">
                    Até {CHALLENGE_EVENT_CAP} por partida · abandono e voo livre não contam · toque num
                    caça bloqueado para trocar o alvo
                  </p>
                </article>
              ) : (
                <p className="hg-target hg-target--done">Frota completa · todos os caças liberados</p>
              )}

              <div className="hg-gens">
                {fleetByGeneration().map((gen) => {
                  const entries = gen.entries.filter((e) => {
                    const owned = progress.ownedAircraft.includes(e.aircraft);
                    return filter === "all" || (filter === "owned" ? owned : !owned);
                  });
                  if (entries.length === 0) return null;
                  const genOwned = gen.entries.filter((e) =>
                    progress.ownedAircraft.includes(e.aircraft),
                  ).length;
                  return (
                    <section key={gen.id} className="hg-gen">
                      <header className="hg-gen__head">
                        <h3 className="hg-gen__title">{gen.label}</h3>
                        <span className="hg-gen__line" aria-hidden />
                        <span className="hg-gen__count">
                          <strong>{genOwned}</strong>/{gen.entries.length}
                        </span>
                      </header>
                      <div className="hg-grid">
                        {entries.map((entry, i) => {
                          const owned = progress.ownedAircraft.includes(entry.aircraft);
                          const active = progress.aircraft === entry.aircraft;
                          const ch = challenges.byId.get(entry.id) ?? null;
                          const target = !owned && ch?.active === true;
                          const stats = cardStats.get(entry.aircraft) ?? [];
                          const pick = (label: string) =>
                            stats.find((s) => s.label === label)?.value ?? 0;
                          const state = active ? "active" : owned ? "owned" : "locked";
                          return (
                            <article
                              key={entry.id}
                              className={`hg-card is-${state}${target ? " is-target" : ""}`}
                              style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
                            >
                              <button
                                type="button"
                                className="hg-card__main"
                                disabled={busy || active}
                                data-sfx={owned ? "select" : "confirm"}
                                aria-label={
                                  active
                                    ? `${entry.label} em uso`
                                    : owned
                                      ? `Selecionar ${entry.label}`
                                      : target
                                        ? `${entry.label}: desafio ativo`
                                        : `Marcar o desafio do ${entry.label}`
                                }
                                onClick={() =>
                                  owned ? equip(entry.aircraft) : void markChallenge(entry.aircraft)
                                }
                              >
                                <span className="hg-card__stage">
                                  <FleetCardThumb
                                    aircraft={entry.aircraft}
                                    label={entry.label}
                                    active={tab === "fleet"}
                                  />
                                  <span className="hg-card__tier">{entry.tierLabel}</span>
                                  <span className={`hg-card__state hg-card__state--${state}`}>
                                    {state === "locked" ? <Ico d={ICO.lock} /> : null}
                                    {state === "active" ? <Ico d={ICO.check} /> : null}
                                    {state === "active"
                                      ? "Em uso"
                                      : state === "owned"
                                        ? "No hangar"
                                        : target
                                          ? "Desafio ativo"
                                          : "Bloqueada"}
                                  </span>
                                </span>
                                <span className="hg-card__body">
                                  <span className="hg-card__name">{entry.label}</span>
                                  <span className="hg-card__role">
                                    {AIRCRAFT_ROLE_LABEL[aircraftProfile(entry.aircraft).role]}
                                  </span>
                                  <span className="hg-card__stats">
                                    <MiniStat label="VEL" value={pick("Veloc.")} />
                                    <MiniStat label="MAN" value={pick("Manobra")} />
                                    <MiniStat label="FUR" value={pick("Furtiv.")} />
                                  </span>
                                </span>
                                <span className="hg-card__foot">
                                  {state === "active" ? (
                                    <span className="hg-card__cta hg-card__cta--on">Equipada</span>
                                  ) : state === "owned" ? (
                                    <span className="hg-card__cta">Selecionar</span>
                                  ) : ch ? (
                                    <span className="hg-card__goal">
                                      <span className="hg-card__goal-row">
                                        <span className="hg-card__goal-title">{ch.title}</span>
                                        <span className="hg-card__goal-count">
                                          <strong>{ch.progress}</strong>/{ch.target}
                                        </span>
                                      </span>
                                      <span className="hg-card__goal-bar" aria-hidden>
                                        <span
                                          style={{
                                            width: `${Math.min(100, (ch.progress / ch.target) * 100)}%`,
                                          }}
                                        />
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="hg-card__cta">Bloqueada</span>
                                  )}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="hg-card__info"
                                data-sfx="select"
                                aria-label={`Ficha técnica de ${entry.label}`}
                                title="Ficha técnica"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setInfoAircraft(entry.aircraft);
                                }}
                              >
                                <Ico d={ICO.info} />
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ============================ EQUIPAR ============================ */}
          <div
            className={`hub-panel${tab === "equip" ? " is-on" : ""}`}
            hidden={tab !== "equip"}
          >
            <div className="hg-equip car-main">
              <div className="hg-show">
                <div className="hg-stage">
                  <canvas
                    ref={stageRef}
                    className="equip-stage__canvas"
                    aria-label={`Preview 3D ${focusedWeapon?.label ?? activeEntry.label}`}
                  />
                  <span className="hg-stage__corner hg-stage__corner--tl" aria-hidden />
                  <span className="hg-stage__corner hg-stage__corner--tr" aria-hidden />
                  <span className="hg-stage__corner hg-stage__corner--bl" aria-hidden />
                  <span className="hg-stage__corner hg-stage__corner--br" aria-hidden />
                  <div className="hg-stage__title">
                    <p className="hg-stage__kicker">
                      {focusedWeapon
                        ? WEAPON_CATEGORY_LABEL[focusedWeapon.category]
                        : loadoutPerf.roleLabel}
                    </p>
                    <h2 className="hg-stage__name">
                      {focusedWeapon ? focusedWeapon.label : activeEntry.label}
                    </h2>
                  </div>
                  {focusedWeapon ? (
                    <button
                      type="button"
                      className="hg-stage__back"
                      data-sfx="select"
                      onClick={showAircraftPreview}
                    >
                      <Ico d={ICO.back} /> Aeronave
                    </button>
                  ) : null}
                  <p className="hg-stage__hint">
                    <Ico d={ICO.rotate} />
                    Arraste para girar · scroll para zoom
                  </p>
                </div>

                <div className="hg-dossier" aria-live="polite">
                  <div className="hg-dossier__copy">
                    <p className="hg-dossier__kicker">
                      {focusedWeapon ? "Ficha do armamento" : "Ficha da aeronave"}
                    </p>
                    <p className="hg-dossier__blurb">
                      {focusedWeapon ? focusedWeapon.blurb : loadoutPerf.aircraftBlurb}
                    </p>
                    {focusedWeapon ? (
                      <p className="hg-dossier__trade">{focusedWeapon.tradeoff}</p>
                    ) : (
                      <>
                        <p className="hg-tag hg-tag--ok">{loadoutPerf.strengths}</p>
                        <p className="hg-tag hg-tag--warn">{loadoutPerf.limitations}</p>
                      </>
                    )}
                    <p className="hg-dossier__summary">
                      <span>Loadout</span> {loadoutPerf.loadoutSummary}
                    </p>
                  </div>
                  <StatRadar stats={dossierStats} size={210} className="hg-dossier__radar" />
                </div>
              </div>

              <div className="hg-loadout">
                <p className="hg-group">Armamento</p>
                <Slot
                  icon={ICO.aa}
                  label="Ar-ar"
                  current={aaOptions.find((w) => w.id === loadout.aaWeaponId)?.shortLabel ?? "—"}
                  delay={60}
                >
                  {aaOptions.length === 0 ? (
                    <p className="hg-slot__none">Nenhum AA compatível nesta aeronave</p>
                  ) : (
                    <div className="hg-opts">
                      {aaOptions.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          className={`hg-opt${loadout.aaWeaponId === w.id ? " is-on" : ""}${
                            focusWeaponId === w.id ? " is-focus" : ""
                          }`}
                          data-sfx="toggle"
                          title={`Equipar e ver ${w.label}`}
                          onClick={() => {
                            onProgress(setAaWeapon(progress, w.id));
                            setFocusWeaponId(w.id);
                          }}
                        >
                          <span className="hg-opt__name">{w.shortLabel}</span>
                          <span className="hg-opt__sub">{WEAPON_CATEGORY_LABEL[w.category]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </Slot>

                <Slot
                  icon={ICO.ag}
                  label="Ar-solo"
                  current={agOptions.find((w) => w.id === loadout.agWeaponId)?.shortLabel ?? "—"}
                  delay={110}
                >
                  {agOptions.length === 0 ? (
                    <p className="hg-slot__none">Nenhum AG compatível nesta aeronave</p>
                  ) : (
                    <div className="hg-opts">
                      {agOptions.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          className={`hg-opt${loadout.agWeaponId === w.id ? " is-on" : ""}${
                            focusWeaponId === w.id ? " is-focus" : ""
                          }`}
                          data-sfx="toggle"
                          title={`Equipar e ver ${w.label}`}
                          onClick={() => {
                            onProgress(setAgWeapon(progress, w.id));
                            setFocusWeaponId(w.id);
                          }}
                        >
                          <span className="hg-opt__name">{w.shortLabel}</span>
                          <span className="hg-opt__sub">{WEAPON_CATEGORY_LABEL[w.category]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </Slot>

                <Slot
                  icon={ICO.gun}
                  label="Canhão"
                  current={gunDef && gunAmmoDef ? gunAmmoDef.shortLabel : "—"}
                  delay={160}
                >
                  {gunDef && gunMount ? (
                    <>
                      <dl className="hg-spec">
                        <div>
                          <dt>Arma</dt>
                          <dd>{gunDef.label}</dd>
                        </div>
                        <div>
                          <dt>Calibre</dt>
                          <dd>{gunDef.caliberMm} mm</dd>
                        </div>
                        <div>
                          <dt>Cadência</dt>
                          <dd>{fmt(Math.round(gunRoundsPerSecond(gunDef) * 60))}/min</dd>
                        </div>
                        <div>
                          <dt>Carga</dt>
                          <dd>
                            {gunMount.rounds} · {gunMagazineSeconds(progress.aircraft).toFixed(1).replace(".", ",")} s
                          </dd>
                        </div>
                      </dl>
                      <div className="hg-opts">
                        {gunAmmoOptions.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            className={`hg-opt${gunAmmoSel === a.id ? " is-on" : ""}`}
                            data-sfx="toggle"
                            title={`${gunAmmoName(gunDef, a.id)} · ${a.upside} · ${a.downside}`}
                            onClick={() => onProgress(setGunAmmo(progress, a.id))}
                          >
                            <span className="hg-opt__name">{a.shortLabel}</span>
                          </button>
                        ))}
                      </div>
                      {gunAmmoDef ? (
                        <p className="hg-ammo">
                          <strong>{gunAmmoName(gunDef, gunAmmoDef.id)}</strong>
                          <span className="hg-ammo__up">+ {gunAmmoDef.upside}</span>
                          <span className="hg-ammo__down">− {gunAmmoDef.downside}</span>
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="hg-slot__none">Sem canhão interno nesta aeronave</p>
                  )}
                </Slot>

                <p className="hg-group">Visual</p>
                <Slot
                  icon={ICO.skin}
                  label="Pintura"
                  current={
                    skinChipsFor(progress.aircraft, ownedSkins).find((s) => s.id === progress.skinId)?.label ??
                    "Default"
                  }
                  delay={210}
                >
                  <div className="hg-opts">
                    {skinChipsFor(progress.aircraft, ownedSkins).map((skin) => (
                      <button
                        key={skin.id}
                        type="button"
                        className={`hg-opt hg-opt--swatch${progress.skinId === skin.id ? " is-on" : ""}${skin.locked ? " is-locked" : ""}`}
                        data-sfx={skin.locked ? "select" : "toggle"}
                        title={skin.locked ? "Disponível na Loja" : undefined}
                        onClick={() => {
                          if (skin.locked) {
                            onNavigate("shop");
                            return;
                          }
                          showAircraftPreview();
                          onProgress(setSkin(progress, skin.id));
                        }}
                      >
                        <span className="hg-opt__swatch" style={{ background: skin.swatch }} />
                        <span className="hg-opt__name">{skin.label}</span>
                        {skin.locked ? <span className="hg-opt__lock">Na loja</span> : null}
                      </button>
                    ))}
                  </div>
                </Slot>

                <div className="hg-slot-pair">
                  <Slot
                    icon={ICO.emblem}
                    label="Emblema"
                    current={
                      JET_EMBLEMS.find((e) => e.id === progress.emblemId)?.label ??
                      publishedEmblem(progress.emblemId)?.name ??
                      "—"
                    }
                    delay={260}
                  >
                    <div className="hg-opts">
                      {JET_EMBLEMS.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className={`hg-opt${progress.emblemId === e.id ? " is-on" : ""}`}
                          data-sfx="toggle"
                          onClick={() => chooseEmblem(e.id)}
                        >
                          <span className="hg-opt__name">{e.label}</span>
                        </button>
                      ))}
                      {ownedEmblems.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className={`hg-opt hg-opt--swatch${progress.emblemId === e.id ? " is-on" : ""}`}
                          data-sfx="toggle"
                          onClick={() => chooseEmblem(e.id)}
                        >
                          <img className="hg-opt__emblem" src={e.thumb} alt="" decoding="async" draggable={false} />
                          <span className="hg-opt__name">{e.name}</span>
                        </button>
                      ))}
                      {emblemsInShop ? (
                        <button
                          type="button"
                          className="hg-opt is-locked"
                          data-sfx="select"
                          title="Emblemas à venda na Loja"
                          onClick={() => onNavigate("shop")}
                        >
                          <span className="hg-opt__name">Mais</span>
                          <span className="hg-opt__lock">Na loja</span>
                        </button>
                      ) : null}
                    </div>
                  </Slot>
                  <Slot
                    icon={ICO.fx}
                    label="Efeito"
                    current={JET_EFFECTS.find((e) => e.id === progress.effectId)?.label ?? "—"}
                    delay={300}
                  >
                    <div className="hg-opts">
                      {JET_EFFECTS.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          className={`hg-opt${progress.effectId === e.id ? " is-on" : ""}`}
                          data-sfx="toggle"
                          onClick={() => {
                            showAircraftPreview();
                            onProgress(setEffect(progress, e.id));
                          }}
                        >
                          <span className="hg-opt__name">{e.label}</span>
                        </button>
                      ))}
                    </div>
                  </Slot>
                </div>

                {decalSlots.length > 0 ? (
                  <Slot
                    icon={ICO.emblem}
                    label="Decalques"
                    current={(() => {
                      const count = decalSlots.filter((s) => !!myDecals[s]).length;
                      return count === 0 ? "Nenhum" : `${count} equipado${count > 1 ? "s" : ""}`;
                    })()}
                    delay={340}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {decalSlots.map((slotId) => {
                        const slotDef = DECAL_SLOTS.find((s) => s.id === slotId);
                        const currentId = myDecals[slotId] ?? null;
                        const allForSlot = [...publishedDecals.values()].filter((d) => d.slot === slotId);
                        const ownedForSlot = allForSlot.filter((d) =>
                          ownedItems ? ownedItems.has(d.id) : d.id === currentId,
                        );
                        const moreInShop =
                          !!ownedItems &&
                          allForSlot.some((d) => d.active && !ownedItems.has(d.id));
                        return (
                          <div key={slotId} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <span style={{ fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.72 }}>
                              {slotDef?.label ?? slotId}
                              {currentId ? ` · ${publishedDecal(currentId)?.name ?? currentId}` : ""}
                            </span>
                            <div className="hg-opts">
                              <button
                                type="button"
                                className={`hg-opt${!currentId ? " is-on" : ""}`}
                                data-sfx="toggle"
                                onClick={() => chooseDecal(slotId, null)}
                              >
                                <span className="hg-opt__name">Nenhum</span>
                              </button>
                              {ownedForSlot.map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  className={`hg-opt hg-opt--swatch${currentId === d.id ? " is-on" : ""}`}
                                  data-sfx="toggle"
                                  onClick={() => chooseDecal(slotId, d.id)}
                                >
                                  <img className="hg-opt__emblem" src={d.thumb} alt="" decoding="async" draggable={false} />
                                  <span className="hg-opt__name">{d.name}</span>
                                </button>
                              ))}
                              {moreInShop ? (
                                <button
                                  type="button"
                                  className="hg-opt is-locked"
                                  data-sfx="select"
                                  title="Decalques à venda na Loja"
                                  onClick={() => onNavigate("shop")}
                                >
                                  <span className="hg-opt__name">Mais</span>
                                  <span className="hg-opt__lock">Na loja</span>
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Slot>
                ) : null}
              </div>
            </div>
          </div>

          {/* ============================ MASTERY ============================ */}
          <div
            className={`hub-panel${tab === "mastery" ? " is-on" : ""}`}
            hidden={tab !== "mastery"}
          >
            {tab === "mastery" ? (
              <RemoteGate
                state={mastery}
                what="a maestria das suas aeronaves"
                onRetry={() => setMasteryRetry((n) => n + 1)}
              >
                {(rows) => (
                  <MasteryTab
                    rows={rows.map((m) => ({ aircraftId: m.aircraftId, xp: m.xp, level: m.level }))}
                    activeId={aircraftIdOf(progress.aircraft)}
                    ownedAircraft={progress.ownedAircraft}
                  />
                )}
              </RemoteGate>
            ) : null}
          </div>
        </section>
      </main>

      {err ? <Notice key={err.id} data={err} onClose={() => setErrState(null)} /> : null}

      {/* ============================ GUIA DE INÍCIO ============================ */}
      <div className="modal hg-modal" id="onboard-modal" hidden={!onboardOpen}>
        <div
          className="modal__backdrop"
          onClick={() => setOnboardOpen(false)}
          aria-hidden
        />
        <div
          className="hg-dialog hg-dialog--onboard"
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboard-title"
        >
          <header className="hg-dialog__head">
            <div>
              <p className="car-head__kicker">Guia de início</p>
              <h3 id="onboard-title" className="hg-dialog__title">
                Escolha sua aeronave
              </h3>
              <p className="hg-dialog__sub">
                {starterSwappable(progress)
                  ? "Escolha uma para voar agora · a outra abre com 4 partidas solo"
                  : "Seu caça inicial já foi escolhido · o outro abre pelo desafio"}
              </p>
            </div>
            <button
              type="button"
              className="hg-x"
              data-sfx="select"
              aria-label="Fechar"
              onClick={() => setOnboardOpen(false)}
            >
              ×
            </button>
          </header>
          <div className="hg-starters">
            {onboardOpen
              ? FLEET.filter((e) => e.id === "f22" || e.id === "f15").map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`hg-starter${progress.aircraft === entry.aircraft ? " is-on" : ""}`}
                    data-sfx="select"
                    disabled={busy}
                    onClick={() => void pickStarter(entry.aircraft)}
                  >
                    <FleetCardThumb aircraft={entry.aircraft} label={entry.label} active />
                    <span className="hg-starter__name">{entry.label}</span>
                    <span className="hg-starter__role">
                      {AIRCRAFT_ROLE_LABEL[aircraftProfile(entry.aircraft).role]}
                    </span>
                    <span className="hg-starter__price">
                      {progress.ownedAircraft.includes(entry.aircraft)
                        ? "No hangar"
                        : starterSwappable(progress)
                          ? "Escolher"
                          : `Desafio · ${challenges.byId.get(entry.id)?.progress ?? 0}/${challenges.byId.get(entry.id)?.target ?? 4}`}
                    </span>
                  </button>
                ))
              : null}
          </div>
        </div>
      </div>

      {/* ============================ FICHA TÉCNICA ============================ */}
      <div
        className="modal hg-modal"
        id="fleet-info-modal"
        hidden={infoAircraft == null}
      >
        <div
          className="modal__backdrop"
          onClick={() => setInfoAircraft(null)}
          aria-hidden
        />
        <div
          className="hg-dialog hg-dialog--info"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fleet-info-title"
        >
          {infoAircraft != null && infoProfile && infoPerf && infoEntry ? (
            <>
              <div className="hg-info__hero">
                <FleetCardThumb aircraft={infoAircraft} label={infoEntry.label} active />
                <CountryFlag className="hg-info__flag" code={infoProfile.origin.code} />
                <button
                  type="button"
                  className="hg-x"
                  data-sfx="select"
                  aria-label="Fechar"
                  onClick={() => setInfoAircraft(null)}
                >
                  ×
                </button>
              </div>
              <div className="hg-info__body">
                <div className="hg-info__copy">
                  <p className="car-head__kicker">Ficha técnica · {infoEntry.tierLabel}</p>
                  <h3 id="fleet-info-title" className="hg-dialog__title">
                    {infoEntry.label}
                  </h3>
                  <p className="hg-info__meta">
                    <span>{infoProfile.origin.label}</span>
                    <span>{infoProfile.origin.year}</span>
                    <span>{infoPerf.roleLabel}</span>
                  </p>
                  <p className="hg-info__blurb">{infoPerf.aircraftBlurb}</p>
                  {infoProfile.origin.note ? (
                    <p className="hg-info__note">{infoProfile.origin.note}</p>
                  ) : null}
                  <p className="hg-tag hg-tag--ok">{infoPerf.strengths}</p>
                  <p className="hg-tag hg-tag--warn">{infoPerf.limitations}</p>
                  <p className="hg-dossier__summary">
                    <span>Padrão</span> {infoPerf.loadoutSummary}
                  </p>
                </div>
                <StatRadar stats={infoRadar} size={236} className="hg-info__radar" />
              </div>
              <footer className="hg-info__foot">
                {infoOwned ? (
                  <button
                    type="button"
                    className="hg-cta"
                    data-sfx="confirm"
                    onClick={() => {
                      equip(infoAircraft);
                      setInfoAircraft(null);
                      setTab("equip");
                    }}
                  >
                    Equipar aeronave
                  </button>
                ) : (
                  <>
                    {infoChallenge ? (
                      <p className="hg-info__goal">
                        <span>Desafio</span> {infoChallenge.title} ·{" "}
                        <strong>
                          {infoChallenge.progress}/{infoChallenge.target}
                        </strong>{" "}
                        {infoChallenge.unit}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="hg-cta"
                      data-sfx="confirm"
                      disabled={busy || infoChallenge?.active === true}
                      onClick={() => {
                        void markChallenge(infoAircraft);
                        setInfoAircraft(null);
                      }}
                    >
                      {infoChallenge?.active ? "Desafio ativo" : "Marcar como desafio"}
                    </button>
                  </>
                )}
              </footer>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
