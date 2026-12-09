import { useState } from "react";
import {
  AD_LEVEL_COUNT,
  AT_LEVEL_COUNT,
  CP_LEVEL_COUNT,
  DEFAULT_GUN_AMMO,
  TP_LEVEL_COUNT,
  FLEET,
  MAPS,
  MapId,
  aircraftGun,
  aircraftLabel,
  ammoForGun,
  antidroneDef,
  attackDef,
  checkpointDef,
  currentLoadout,
  gunAmmoName,
  gunForAircraft,
  mapAllows,
  mapById,
  resolveLoadoutPerformance,
  resolveMap,
  targetPracticeDef,
  type LocalProgress,
  type MapId as MapIdValue,
  checkpointRoutesOnly,
  resolveCheckpointRoute,
} from "@afd/game-core";
import { Aircraft, CHECKPOINT_ROUTES, PlayMode, checkpointRoutesOn, type CheckpointRouteId } from "@afd/shared-types";
import type { HubId } from "./HubNav";
import { hangarChallenges } from "./aircraftChallenges";
import { MenuTop } from "./MenuTop";

export interface MissionLaunch {
  playMode: PlayMode;
  level: number;
  aircraft: Aircraft;
  callsign: string;
  mapId: MapIdValue;
  /** CheckPoint: percurso autoral do Pacific no lugar do nível numerado. */
  route?: CheckpointRouteId;
}

type ModeId = "cp" | "ad" | "aa" | "atk" | "tvt" | "free";

/** Card de cenário: imagem de fundo, título curto e uma linha. */
const MAP_CARD: Partial<Record<MapIdValue, { img: string; title: string; line: string; tag: string; pos: string }>> = {
  [MapId.PACIFIC]: { img: "/ui/maps/pacific.jpg", title: "Pacific Islands", line: "Ilhas, costa e base aérea", tag: "Missões", pos: "center 45%" },
  [MapId.ARENA]: { img: "/ui/maps/arena.jpg", title: "Arena", line: "Céu aberto sobre o mar", tag: "Combate", pos: "center 48%" },
  [MapId.METROPOLITAN]: { img: "/ui/maps/metropolitan.jpg", title: "Metropolitan", line: "Metrópole e circuito de portais", tag: "Em obras", pos: "center 58%" },
  [MapId.SAO_PAULO]: { img: "/ui/maps/sao-paulo.jpg", title: "São Paulo", line: "A cidade real em escala 1:1", tag: "Voo livre · CheckPoint · Ataque", pos: "center 34%" },
};

interface Props {
  progress: LocalProgress;
  onProgress: (p: LocalProgress) => void;
  credits?: number;
  dashiCoins?: number;
  rank?: string;
  pilotLevel?: number;
  pilotXp?: number | undefined;
  onLaunch: (launch: MissionLaunch) => void;
  onBack: () => void;
  onNavigate?: (hub: HubId) => void;
  /** Opens the screen already on free flight so the map row is the first choice. */
  initialMode?: ModeId;
}

const MODES: Array<{
  id: ModeId;
  name: string;
  meta: string;
  reward: string;
  kind: "light" | "mid";
  weight: string;
  line: string;
}> = [
  {
    id: "cp",
    name: "Checkpoint",
    meta: "Arcade · leve",
    reward: "+100 XP",
    kind: "light",
    weight: "LEVE",
    line: "Passe pelos anéis antes do tempo zerar.",
  },
  {
    id: "ad",
    name: "Anti-Drone",
    meta: "Arcade · leve",
    reward: "+120 XP",
    kind: "light",
    weight: "LEVE",
    line: "Derrube drones antes que vazem pela linha.",
  },
  {
    id: "aa",
    name: "Tiro ao alvo",
    meta: "Treino · leve",
    reward: "+100 XP",
    kind: "light",
    weight: "LEVE",
    line: "Treine mira com e sem trava em alvos no céu.",
  },
  {
    id: "atk",
    name: "Ataque",
    meta: "Missão · médio",
    reward: "+120 XP",
    kind: "mid",
    weight: "MÉDIO",
    line: "Destruir alvos no solo",
  },
  {
    id: "tvt",
    name: "Team vs Team",
    meta: "Lobby · expansão",
    reward: "+120 XP",
    kind: "mid",
    weight: "MÉDIO",
    line: "Lobby stub 4v4",
  },
  {
    id: "free",
    name: "Voo Livre",
    meta: "Sandbox · leve",
    reward: "0 XP",
    kind: "light",
    weight: "LEVE",
    line: "Explore o mapa sem ranking nem timer.",
  },
];

export function PreMission({
  progress,
  onProgress,
  credits,
  dashiCoins = 0,
  rank = "Cadete",
  pilotLevel = 1,
  pilotXp,
  onLaunch,
  onBack,
  onNavigate,
  initialMode = "cp",
}: Props) {
  const [mode, setMode] = useState<ModeId>(initialMode);
  const [level, setLevel] = useState(1);
  const [mapId, setMapId] = useState<MapIdValue>(MapId.PACIFIC);
  const [routePick, setRoutePick] = useState<CheckpointRouteId | null>(null);
  /** Percursos do mapa escolhido (São Paulo só tem percursos; no Pacific, nulo = níveis). */
  const route = mode === "cp" ? resolveCheckpointRoute(mapId, routePick) : null;
  const mapRoutes = mode === "cp" ? checkpointRoutesOn(mapId) : [];
  const routeDef = route ? CHECKPOINT_ROUTES[route] : null;

  const unlocked =
    mode === "cp"
      ? progress.cpUnlocked
      : mode === "ad"
        ? progress.adUnlocked
        : mode === "aa"
          ? progress.tpUnlocked
          : mode === "atk"
            ? progress.atUnlocked
            : 1;
  const max =
    mode === "cp"
      ? CP_LEVEL_COUNT
      : mode === "ad"
        ? AD_LEVEL_COUNT
        : mode === "aa"
          ? TP_LEVEL_COUNT
          : mode === "atk"
            ? AT_LEVEL_COUNT
            : 1;
  const safeLevel = Math.min(level, Math.max(1, unlocked));
  const def =
    mode === "cp"
      ? checkpointDef(safeLevel)
      : mode === "ad"
        ? antidroneDef(safeLevel)
        : mode === "aa"
          ? targetPracticeDef(safeLevel)
          : mode === "atk"
            ? attackDef(safeLevel)
            : null;

  const modeMeta = MODES.find((m) => m.id === mode)!;
  const acLabel = aircraftLabel(progress.aircraft);
  const sortieLoadout = currentLoadout(progress);
  const sortiePerf = resolveLoadoutPerformance(progress.aircraft, sortieLoadout);
  const sortieGun = gunForAircraft(progress.aircraft);
  const sortieGunMount = aircraftGun(progress.aircraft);
  const sortieGunLine = (() => {
    if (!sortieGun || !sortieGunMount) return "Sem canhão";
    const wanted = sortieLoadout.gunAmmoId || DEFAULT_GUN_AMMO;
    const options = ammoForGun(sortieGun);
    const ammo = (options.find((a) => a.id === wanted) ?? options[0])?.id ?? DEFAULT_GUN_AMMO;
    return `Canhão: ${sortieGun.label} · ${gunAmmoName(sortieGun, ammo)} · ${sortieGunMount.rounds} tiros`;
  })();

  /** Desafio de aeronave em vigor (o teaser do dock mostra o progresso dele). */
  const challenges = hangarChallenges(progress);

  /** Dock compacto: owned + o caça do desafio ativo (não a frota inteira). */
  const dockFleet = (() => {
    const owned = FLEET.filter((e) =>
      progress.ownedAircraft.includes(e.aircraft),
    );
    const teaser = challenges.active
      ? (FLEET.find((e) => e.id === challenges.active) ?? null)
      : null;
    return teaser ? [...owned, teaser] : owned;
  })();

  const play = () => {
    if (mode === "tvt") {
      onNavigate?.("lobby");
      return;
    }
    const playMode =
      mode === "free"
        ? PlayMode.FREE_FLIGHT
        : mode === "cp"
          ? PlayMode.CHECKPOINT
          : mode === "ad"
            ? PlayMode.ANTI_DRONE
            : mode === "aa"
              ? PlayMode.TARGET_PRACTICE
              : PlayMode.ATTACK;
    onLaunch({
      playMode,
      level: safeLevel,
      aircraft: progress.aircraft,
      callsign: progress.callsign || "DASHI-1",
      mapId: resolveMap(mapId, playMode),
      ...(route ? { route } : {}),
    });
  };

  const pickMode = (id: ModeId) => {
    setMode(id);
    setLevel(1);
    if (id === "atk") setMapId(MapId.PACIFIC);
  };

  const selectedMap = mapById(mapId);

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="MULTI"
        title="Pré-partida"
        dashiCoins={dashiCoins}
        callsign={progress.callsign}
        rank={rank}
        level={pilotLevel}
        xp={pilotXp}
        avatarId={progress.avatarId}
        showPilot
        onBack={onBack}
        {...(onNavigate ? { onNavigate } : {})}
      />

      <main className="pre-shell">
        <section className="pre-playlist" aria-label="Modos">
          <p className="pre-col__label glitch-el">1 · Escolha o modo</p>
          <div className="playlist" role="listbox" aria-label="Playlist">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`playlist__item glitch-el${mode === m.id ? " is-on" : ""}`}
                role="option"
                aria-selected={mode === m.id}
                data-sfx="select"
                onClick={() => pickMode(m.id)}
              >
                <span className="playlist__bar" aria-hidden="true" />
                <span className="playlist__body">
                  <span className="playlist__name">{m.name}</span>
                  <span className="playlist__meta">{m.meta}</span>
                </span>
                <span className="playlist__reward">{m.reward}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="pre-detail glitch-el" aria-label="Briefing">
          <p className="pre-col__label">3 · Briefing</p>
          <div className={`pre-detail__panel pre-detail__panel--${mode}`}>
            <div className="header-bar header-bar--fill">
              <span>{modeMeta.name.toUpperCase()}</span>
            </div>

            {modeMeta.kind === "light" ? (
              <div className="brief brief--light">
                <p className="brief__kind">
                  LEVE · {modeMeta.name}
                </p>
                <p className="brief__line">
                  {routeDef
                    ? `${routeDef.name} · ${routeDef.gates} portais · ${routeDef.timeLimit} s`
                    : mode === "aa" && def
                    ? `${(def as ReturnType<typeof targetPracticeDef>).name} · ${(def as ReturnType<typeof targetPracticeDef>).targets.length} alvos · lock ${(def as ReturnType<typeof targetPracticeDef>).lockPolicy.replace("_", " ")}`
                    : modeMeta.line}
                </p>
                <p className="brief__meta">
                  {mode === "free"
                    ? `${acLabel} · ${selectedMap.name}`
                    : routeDef
                    ? `Percurso · ${acLabel} · ranking próprio`
                    : `Lv ${safeLevel} · ${acLabel} · ${modeMeta.reward}`}
                </p>
                {selectedMap.id === MapId.SAO_PAULO ? (
                  <p className="brief__meta brief__credit">Dados © OpenStreetMap contributors · Copernicus DEM</p>
                ) : null}
              </div>
            ) : (
              <div className="brief brief--mid">
                <p className="brief__kind">MÉDIO · {modeMeta.name}</p>
                <ul className="brief__goals">
                  <li>
                    <strong>Primário</strong> —{" "}
                    {mode === "tvt"
                      ? "Lobby stub 4v4"
                      : mode === "atk" && def
                        ? `Destruir ${(def as ReturnType<typeof attackDef>).targetCount} ${(def as ReturnType<typeof attackDef>).targetCount === 1 ? "alvo" : "alvos"}`
                        : modeMeta.line}
                  </li>
                  <li>
                    <strong>Secundário</strong> — Sem colisão com solo
                  </li>
                </ul>
                <p className="brief__meta">
                  Cenário: {selectedMap.name}
                  {mode === "tvt" ? "" : ` · ${selectedMap.blurb}`}
                </p>
                {selectedMap.id === MapId.SAO_PAULO ? (
                  <p className="brief__meta brief__credit">Dados © OpenStreetMap contributors · Copernicus DEM</p>
                ) : null}
              </div>
            )}

            <p className="map-pick__label">Cenário</p>
            <div className="map-pick" role="listbox" aria-label="Cenário">
              {MAPS.map((m) => {
                const playMode =
                  mode === "free"
                    ? PlayMode.FREE_FLIGHT
                    : mode === "cp"
                      ? PlayMode.CHECKPOINT
                      : mode === "ad"
                        ? PlayMode.ANTI_DRONE
                        : mode === "aa"
                          ? PlayMode.TARGET_PRACTICE
                          : mode === "atk"
                            ? PlayMode.ATTACK
                            : PlayMode.FREE_FLIGHT;
                const allowed = mode === "tvt" || mapAllows(m.id, playMode);
                const on = mapId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`map-pick__item glitch-el${on ? " is-on" : ""}`}
                    role="option"
                    aria-selected={on}
                    disabled={!allowed}
                    data-sfx={allowed ? "select" : "deny"}
                    title={allowed ? m.blurb : "Este mapa não tem esse modo"}
                    onClick={() => allowed && setMapId(m.id)}
                  >
                    {MAP_CARD[m.id] ? (
                      <img
                        className="map-pick__img"
                        src={MAP_CARD[m.id]!.img}
                        style={{ objectPosition: MAP_CARD[m.id]!.pos }}
                        alt=""
                        draggable={false}
                      />
                    ) : null}
                    <span className="map-pick__tag">
                      {allowed ? (MAP_CARD[m.id]?.tag ?? "") : m.id === MapId.SAO_PAULO ? "Voo livre · CheckPoint" : "Indisponível"}
                    </span>
                    <span className="map-pick__name">{MAP_CARD[m.id]?.title ?? m.name}</span>
                    <span className="map-pick__blurb">{MAP_CARD[m.id]?.line ?? m.blurb}</span>
                  </button>
                );
              })}
            </div>

            {mapRoutes.length ? (
              <>
                <p className="map-pick__label">Percurso</p>
                <div className="map-pick map-pick--route" role="listbox" aria-label="Percurso">
                  {[...(checkpointRoutesOnly(mapId) ? [] : [null]), ...mapRoutes].map((id) => {
                    const on = route === id;
                    const r = id ? CHECKPOINT_ROUTES[id] : null;
                    return (
                      <button
                        key={id ?? "levels"}
                        type="button"
                        className={`map-pick__item map-pick__item--route glitch-el${on ? " is-on" : ""}`}
                        role="option"
                        aria-selected={on}
                        data-sfx="select"
                        title={r ? r.line : "Os 30 níveis em sequência"}
                        onClick={() => setRoutePick(id)}
                      >
                        <span className="map-pick__tag">{r ? `${r.gates} · ${r.timeLimit}s` : `Lv ${safeLevel}`}</span>
                        <span className="map-pick__name">{r ? r.name : "Níveis"}</span>
                        <span className="map-pick__blurb">{r ? r.line : "Campanha de 30 níveis"}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}

            <div className="pre-detail__stats">
              <div className="pre-stat">
                <span>Recompensa</span>
                <strong>
                  {modeMeta.reward}
                </strong>
              </div>
              <div className="pre-stat">
                <span>Peso</span>
                <strong>{modeMeta.weight}</strong>
              </div>
              <div className="pre-stat">
                <span>Cenário</span>
                <strong>{selectedMap.name}</strong>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="pdock" aria-label="Aeronave e decolagem">
        <div className="pdock__fleet">
          <p className="pdock__label">2 · Aeronave</p>
          <div
            className={`pdock__jets${dockFleet.length > 3 ? " is-overflow" : ""}`}
            role="listbox"
            aria-label="Aeronave"
          >
            {dockFleet.map((entry) => {
              const owned = progress.ownedAircraft.includes(entry.aircraft);
              const active = progress.aircraft === entry.aircraft;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`pdock-jet${active ? " is-on" : ""}${owned ? "" : " is-locked"}`}
                  disabled={!owned}
                  data-sfx={owned ? "select" : "deny"}
                  title={
                    owned
                      ? entry.tierLabel
                      : `Desafio: ${challenges.byId.get(entry.id)?.title ?? "voe para liberar"}`
                  }
                  onClick={() =>
                    owned &&
                    onProgress({ ...progress, aircraft: entry.aircraft })
                  }
                >
                  <JetGlyph />
                  <span className="pdock-jet__body">
                    <span className="pdock-jet__name">{entry.label}</span>
                    <span className="pdock-jet__state">
                      {owned ? (
                        <>
                          <span className="pdock-jet__dot" aria-hidden="true" />
                          {active ? "Equipada" : "Pronta"}
                        </>
                      ) : (
                        <>
                          <LockGlyph />
                          Desafio {challenges.byId.get(entry.id)?.progress ?? 0}/
                          {challenges.byId.get(entry.id)?.target ?? 0}
                        </>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pdock__sortie" title={sortiePerf.limitations}>
          <p className="pdock__headline">
            <span className="pdock__mode">{modeMeta.name}</span>
            <span className="pdock__jet">{acLabel}</span>
            <span className="pdock__role">{sortiePerf.roleLabel}</span>
          </p>
          <ul className="pdock__kit" aria-label="Armamento">
            <li title={sortiePerf.aa ? `Ar-ar · ${sortiePerf.aa.category.toUpperCase()}` : "Sem míssil ar-ar"}>
              <KitGlyph kind="aa" />
              {sortiePerf.aa ? (
                <>
                  {sortiePerf.aa.shortLabel}
                  <small>{sortiePerf.aa.category.toUpperCase()}</small>
                </>
              ) : (
                <span className="pdock__none">—</span>
              )}
            </li>
            <li title={sortiePerf.ag ? "Ar-solo" : "Sem armamento ar-solo"}>
              <KitGlyph kind="ag" />
              {sortiePerf.ag ? (
                <>
                  {sortiePerf.ag.shortLabel}
                  <small>AG</small>
                </>
              ) : (
                <span className="pdock__none">—</span>
              )}
            </li>
            <li title={sortieGunLine}>
              <KitGlyph kind="gun" />
              {sortieGun && sortieGunMount ? (
                <>
                  {sortieGun.label}
                  <small>{sortieGunMount.rounds}</small>
                </>
              ) : (
                <span className="pdock__none">Sem canhão</span>
              )}
            </li>
            <li className="pdock__load" title={`Carga externa: ${Math.round(sortiePerf.loadFraction * 100)}%`}>
              <span className="pdock__load-label">Carga</span>
              <span className="pdock__load-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(Math.min(1, sortiePerf.loadFraction) * 100)}%` }} />
              </span>
              <small>{Math.round(sortiePerf.loadFraction * 100)}%</small>
            </li>
          </ul>
        </div>

        <button
          type="button"
          className="pdock__play"
          data-sfx="confirm"
          onClick={play}
        >
          <span className="pdock__play-label">Play</span>
          <span className="pdock__play-chev" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      </footer>
    </>
  );
}

/** Top-view jet silhouette for the aircraft cards. */
function JetGlyph() {
  return (
    <svg className="pdock-jet__glyph" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 1.5c.9 0 1.6 2.2 1.8 5.2l.2 6.3 11 7.4v2.7l-11-3.3-.4 5.9 3.6 2.8V31L16 29.6 10.8 31v-2.5l3.6-2.8-.4-5.9-11 3.3v-2.7L14 13l.2-6.3c.2-3 .9-5.2 1.8-5.2z" />
    </svg>
  );
}

function LockGlyph() {
  return (
    <svg className="pdock-jet__lock" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.8c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7H3.7a.7.7 0 0 1-.7-.7V7.7c0-.4.3-.7.7-.7zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0z" />
    </svg>
  );
}

/** Loadout slot icons: air-to-air missile, ground bomb, cannon. */
function KitGlyph({ kind }: { kind: "aa" | "ag" | "gun" }) {
  return (
    <svg className={`pdock__glyph pdock__glyph--${kind}`} viewBox="0 0 24 12" aria-hidden="true">
      {kind === "aa" ? (
        <path d="M2 5h15l5 1-5 1H2zM2 5 0 2h3l2 3zM2 7 0 10h3l2-3zM12 5l1.5-2h2L14.5 5zM12 7l1.5 2h2l-1-2z" />
      ) : kind === "ag" ? (
        <path d="M5 3.2h11c3 0 6 1.3 6 2.8s-3 2.8-6 2.8H5zM5 3.2 1.5 1H0v10h1.5L5 8.8z" />
      ) : (
        <path d="M0 3h6l1.4 1.4v3.2L6 9H0zM7.5 3.7h11v1.2h-11zM7.5 5.4h12v1.2h-12zM7.5 7.1h11v1.2h-11zM20.5 5h3.5v2h-3.5z" />
      )}
    </svg>
  );
}
