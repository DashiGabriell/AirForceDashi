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
} from "@afd/game-core";
import { Aircraft, PlayMode } from "@afd/shared-types";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";

export interface MissionLaunch {
  playMode: PlayMode;
  level: number;
  aircraft: Aircraft;
  callsign: string;
  mapId: MapIdValue;
}

type ModeId = "cp" | "ad" | "aa" | "atk" | "tvt" | "free";

interface Props {
  progress: LocalProgress;
  onProgress: (p: LocalProgress) => void;
  credits?: number;
  dashiCoins?: number;
  rank?: string;
  pilotLevel?: number;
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
    reward: "+120–420",
    kind: "light",
    weight: "LEVE",
    line: "Passe pelos anéis antes do tempo zerar.",
  },
  {
    id: "ad",
    name: "Anti-Drone",
    meta: "Arcade · leve",
    reward: "+150–500",
    kind: "light",
    weight: "LEVE",
    line: "Derrube drones antes que vazem pela linha.",
  },
  {
    id: "aa",
    name: "Tiro ao alvo",
    meta: "Treino · leve",
    reward: "+140–450",
    kind: "light",
    weight: "LEVE",
    line: "Treine mira com e sem trava em alvos no céu.",
  },
  {
    id: "atk",
    name: "Ataque",
    meta: "Missão · médio",
    reward: "+220–650",
    kind: "mid",
    weight: "MÉDIO",
    line: "Destruir alvos no solo",
  },
  {
    id: "tvt",
    name: "Team vs Team",
    meta: "Lobby · expansão",
    reward: "servidor",
    kind: "mid",
    weight: "MÉDIO",
    line: "Lobby stub 4v4",
  },
  {
    id: "free",
    name: "Voo Livre",
    meta: "Sandbox · leve",
    reward: "—",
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
  onLaunch,
  onBack,
  onNavigate,
  initialMode = "cp",
}: Props) {
  const [mode, setMode] = useState<ModeId>(initialMode);
  const [level, setLevel] = useState(1);
  const [mapId, setMapId] = useState<MapIdValue>(MapId.PACIFIC);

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

  /** Dock compacto: owned + 1 teaser locked (ensaio tinha 2 cards, não a frota inteira). */
  const dockFleet = (() => {
    const owned = FLEET.filter((e) =>
      progress.ownedAircraft.includes(e.aircraft),
    );
    const teaser =
      FLEET.find(
        (e) =>
          !progress.ownedAircraft.includes(e.aircraft) && e.unlockCost > 0,
      ) ?? null;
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
        credits={credits ?? progress.credits}
        dashiCoins={dashiCoins}
        callsign={progress.callsign}
        rank={rank}
        level={pilotLevel}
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
                  {mode === "aa" && def
                    ? `${(def as ReturnType<typeof targetPracticeDef>).name} · ${(def as ReturnType<typeof targetPracticeDef>).targets.length} alvos · lock ${(def as ReturnType<typeof targetPracticeDef>).lockPolicy.replace("_", " ")}`
                    : modeMeta.line}
                </p>
                <p className="brief__meta">
                  {mode === "free"
                    ? `${acLabel} · ${selectedMap.name}`
                    : `Lv ${safeLevel} · ${acLabel} · ${modeMeta.reward} CR base`}
                </p>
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
                        ? `Destruir ${(def as ReturnType<typeof attackDef>).targetCount} alvos`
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
                    title={allowed ? m.blurb : "Ataque usa o terreno do Pacífico"}
                    onClick={() => allowed && setMapId(m.id)}
                  >
                    <span className="map-pick__name">{m.name}</span>
                    <span className="map-pick__blurb">{m.blurb}</span>
                  </button>
                );
              })}
            </div>

            <div className="pre-detail__stats">
              <div className="pre-stat">
                <span>Recompensa</span>
                <strong>
                  {modeMeta.reward === "—" || modeMeta.reward === "servidor"
                    ? modeMeta.reward
                    : `${modeMeta.reward} CR`}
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

      <footer className="pre-dock">
        <div className="pre-dock__ac">
          <p className="pre-col__label">2 · Aeronave</p>
          <div className="pre-ac-row" role="listbox" aria-label="Aeronave">
            {dockFleet.map((entry) => {
              const owned = progress.ownedAircraft.includes(entry.aircraft);
              const active = progress.aircraft === entry.aircraft;
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`hangar__card glitch-el${
                    active ? " hangar__card--on" : ""
                  }${owned ? "" : " hangar__card--locked"}`}
                  disabled={!owned}
                  data-sfx={owned ? "select" : "deny"}
                  onClick={() =>
                    owned &&
                    onProgress({ ...progress, aircraft: entry.aircraft })
                  }
                >
                  <span className="hangar__name">{entry.label}</span>
                  <span className="hangar__meta">
                    {owned
                      ? active
                        ? "Equipada"
                        : "Owned"
                      : `Meta · ${entry.unlockCost.toLocaleString("pt-BR")} CR`}
                  </span>
                  <span className={`tag ${owned ? "tag--ok" : "tag--warn"}`}>
                    {owned ? "READY" : "LOCKED"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pre-dock__cta">
          <p className="pre-dock__summary">
            <span>{modeMeta.name.toUpperCase()}</span>
            {" · "}
            <span>{acLabel}</span>
            {" · "}
            <span>{sortiePerf.roleLabel}</span>
          </p>
          <p className="pre-dock__loadout meta" title={sortiePerf.limitations}>
            {sortiePerf.loadoutSummary}
          </p>
          <p className="pre-dock__loadout meta" title={sortieGunLine}>
            {sortieGunLine}
          </p>
          <button
            type="button"
            className="btn btn--primary pre-play glitch-el"
            data-sfx="confirm"
            onClick={play}
          >
            Play
          </button>
        </div>
      </footer>
    </>
  );
}
