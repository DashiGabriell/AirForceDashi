import { useEffect, useRef, useState } from "react";
import {
  KeyboardFlightInput,
  MapId,
  aircraftIdOf,
  createFreeFlightSession,
  type JetTelemetry,
  type MapId as MapIdValue,
  type PlaceOfInterest,
  type PlayerSettings,
  type RadarPoly,
  type RwrLevel,
} from "@afd/game-core";
import { Aircraft, Cam, PlayMode, type PerfSnapshot } from "@afd/shared-types";
import {
  PerfMonitor,
  createFlightScene,
  type AimHudState,
  type WeaponHudState,
  type FlightNetLink,
  type NetCombatHud,
  type FlightSceneHandle,
  type JetPose,
  type RadarHudContact,
  type TargetMarker,
} from "@afd/game-render";
import { recordFreeFlight } from "./api/economyClient";
import { myDecalLooks } from "./api/publishedCosmetics";
import { gameAudio, hearFromJet } from "./audio/GameAudio";
import { BriefingCard } from "./BriefingCard";
import { briefFor } from "./briefing";
import { FlightBoot } from "./FlightBoot";
import { FlightHud } from "./FlightHud";
import { PauseMenu } from "./PauseMenu";
import { PerfHud } from "./PerfHud";
import { RecorderPanel, useMatchRecorder } from "./record/RecorderPanel";
import { MatchHud } from "./net/MatchHud";

interface Props {
  onExitMenu: () => void;
  settings: PlayerSettings;
  onSettingsChange: (partial: Partial<PlayerSettings>) => void;
  aircraft: Aircraft;
  callsign?: string;
  avatarId?: number;
  skinId?: string;
  aaWeaponId?: string;
  agWeaponId?: string;
  gunAmmoId?: string;
  mapId?: MapIdValue;
  /** Conta logada: ao sair, o tempo no ar entra no perfil. */
  apiToken?: string | null;
  /** Multiplayer link (net test screen). */
  net?: FlightNetLink;
  /** Overlay text drawn top-right while flying online. */
  netLabel?: () => string;
}

export function FreeFlight({
  onExitMenu,
  settings,
  onSettingsChange,
  aircraft,
  callsign = "DASHI-1",
  avatarId = 0,
  skinId = "factory",
  aaWeaponId = "aim-9-sidewinder",
  agWeaponId = "jdam",
  gunAmmoId = "",
  mapId = MapId.PACIFIC,
  apiToken = null,
  net,
  netLabel,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rec = useMatchRecorder(canvasRef);
  const sceneRef = useRef<FlightSceneHandle | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [telemetry, setTelemetry] = useState<JetTelemetry | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(0);
  const [view, setView] = useState(Cam.CHASE);
  const [inspecting, setInspecting] = useState(false);
  const [paused, setPaused] = useState(false);
  /**
   * Card de instruções. Offline segura o voo (pausado) até decolar; online não
   * segura nada: fecha sozinho quando o servidor libera a partida.
   */
  const [briefOpen, setBriefOpen] = useState(true);
  const briefOpenRef = useRef(true);
  const [netLive, setNetLive] = useState(false);
  const [perf, setPerf] = useState<PerfSnapshot | null>(null);
  const [place, setPlace] = useState<PlaceOfInterest | null>(null);
  const [jetPose, setJetPose] = useState<JetPose | null>(null);
  /** Mapa que a cena carregou de fato (o pedido pode cair no Pacific). */
  const [liveMapId, setLiveMapId] = useState<MapIdValue | null>(null);
  const [aimHud, setAimHud] = useState<AimHudState | null>(null);
  const [weapon, setWeapon] = useState<WeaponHudState | null>(null);
  const [radarContacts, setRadarContacts] = useState<RadarHudContact[]>([]);
  const [targets, setTargets] = useState<TargetMarker[] | null>(null);
  const [radarCoast, setRadarCoast] = useState<RadarPoly[] | null>(null);
  const [missilesReady, setMissilesReady] = useState(4);
  const [missilesMax, setMissilesMax] = useState(4);
  const [missileRearm, setMissileRearm] = useState(1);
  const [flaresReady, setFlaresReady] = useState(0);
  const [flaresMax, setFlaresMax] = useState(0);
  const [rwrLevel, setRwrLevel] = useState<RwrLevel>("none");
  const [clockHour, setClockHour] = useState(7.5);
  const [clockPhase, setClockPhase] = useState<
    import("@afd/game-core").DayPhase
  >("morning");
  const [netInfo, setNetInfo] = useState("");
  const [matchHud, setMatchHud] = useState<NetCombatHud | null>(null);
  const netLabelRef = useRef(netLabel);
  netLabelRef.current = netLabel;
  const tokenRef = useRef(apiToken);
  tokenRef.current = apiToken;
  const sortieRef = useRef({ missiles: 0, flightSec: 0, mapId: mapId as string });
  const [navWaypoint, setNavWaypoint] = useState<{ x: number; z: number } | null>(
    null,
  );
  const navWaypointRef = useRef(navWaypoint);
  navWaypointRef.current = navWaypoint;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const s0 = settingsRef.current;
    gameAudio.bindUnlockGestures();
    gameAudio.applyPlayerSettings(s0);
    // FlightBoot: silêncio até a cena hidratar (evita menu+fight juntos).
    gameAudio.setMode("loading");
    void gameAudio.unlock();

    const session = createFreeFlightSession({ aircraft, mapId });
    const monitor = new PerfMonitor();
    let raf = 0;
    let alive = true;
    let detach = () => {};
    let removeResize = () => {};
    let scene: FlightSceneHandle | null = null;

    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || e.repeat) return;
      const s = settingsRef.current;
      if (gameAudio.isMuted) {
        gameAudio.setMuted(false);
        gameAudio.applyPlayerSettings({
          ...s,
          masterVolume: Math.max(s.masterVolume, 0.8),
        });
      } else {
        gameAudio.setMuted(true);
      }
    };
    window.addEventListener("keydown", onKey);

    // Mantém tick no loading para amortecer leftovers (sem ligar themes).
    let lastBoot = performance.now();
    const bootTick = (now: number) => {
      if (!alive || scene) return;
      const dt = Math.min(0.05, (now - lastBoot) / 1000);
      lastBoot = now;
      gameAudio.tick(dt, null);
      raf = requestAnimationFrame(bootTick);
    };
    raf = requestAnimationFrame(bootTick);

    void (async () => {
      const created = await createFlightScene(canvas, session, {
        quality: s0.quality,
        mouseSens: s0.mouseSens,
        flareMode: s0.flareMode,
        groundAim: s0.groundAim,
        mouseAim: s0.mouseAim,
        killcam: s0.killcam,
        skinId,
        decals: myDecalLooks(aircraft),
        aaWeaponId,
        agWeaponId,
        gunAmmoId,
        onBootProgress: (p) => setBootProgress(p),
        ...(net ? { net } : {}),
      });
      if (!alive) {
        created.dispose();
        return;
      }
      cancelAnimationFrame(raf);
      scene = created;
      sceneRef.current = scene;
      if (briefOpenRef.current && !net) scene.setPaused(true);
      let liveSeen = false;
      scene.setNavWaypoint(navWaypointRef.current);
      const input = new KeyboardFlightInput();
      detach = input.attach(window);

      const resize = () => {
        scene!.resize(canvas.clientWidth, canvas.clientHeight);
      };
      resize();
      window.addEventListener("resize", resize);
      removeResize = () => window.removeEventListener("resize", resize);

      gameAudio.setMode("flight");
      let bootOpen = true;
      const loop = () => {
        if (!alive || !scene) return;
        const dt = monitor.beginFrame();
        scene.renderer.info.reset();
        const frame = scene.tick(dt, input.sample());
        sortieRef.current = {
          missiles: frame.sortie.missiles,
          flightSec: frame.sortie.flightSec,
          mapId: frame.mapId,
        };
        if (bootOpen) {
          bootOpen = false;
          setBooting(false);
        }
        const isPaused = frame.session.paused;
        setPaused(isPaused);
        setLiveMapId(frame.mapId);
        if (net && !liveSeen && net.live()) {
          liveSeen = true;
          setNetLive(true);
        }
        // While paused, skip React state spam — PauseMenu must not re-render at 60fps.
        if (!isPaused) {
          setTelemetry(frame.telemetry);
          setView(frame.view);
          setInspecting(frame.inspecting);
          setPlace(frame.place);
          setJetPose(frame.jet);
          setAimHud(frame.aimHud);
          setWeapon(frame.weapon);
          setRadarContacts(frame.radarContacts);
          setTargets(frame.targets);
          setRadarCoast((prev) => (prev === frame.radarCoast ? prev : frame.radarCoast));
          setMissilesReady(frame.missilesReady);
          setMissilesMax(frame.missilesMax);
          // Passo de 2%: anel suave sem re-render por mudança imperceptível.
          setMissileRearm(Math.round(frame.missileRearm * 50) / 50);
          setFlaresReady(frame.flaresReady);
          setFlaresMax(frame.flaresMax);
          setRwrLevel(frame.rwr.level);
          setClockHour(frame.hour);
          setClockPhase(frame.phase);
          if (net) {
            setMatchHud(frame.net);
            const ns = scene.netStats();
            const head = netLabelRef.current?.() ?? "";
            setNetInfo(
              `${head} · pend ${ns.pendingInputs} · corr ${ns.corrections} · err ${ns.lastError.toFixed(2)} m`,
            );
          }
          {
            const base = monitor.snapshot(scene.renderer);
            const vfx = scene.vfxStats();
            setPerf({
              ...base,
              adaptiveScale: scene.adaptiveScale(),
              vfxParticles: vfx.particles,
              vfxBooms: vfx.booms,
              vfxDropped: vfx.dropped,
            });
          }
        }
        gameAudio.setMode(isPaused ? "paused" : "flight");
        const hear = hearFromJet(frame.view, frame.jet);
        gameAudio.playEvents(frame.sfx, hear);
        rec.recorder.note({
          sfx: frame.sfx,
          view: frame.view,
          ...(frame.net ? { feed: frame.net.feed, killcam: !!frame.net.killcam } : {}),
        });
        gameAudio.setGunFiring(!isPaused && frame.weapon.firing, frame.weapon.sound);
        gameAudio.tick(dt, frame.telemetry, {
          lock: frame.aimHud
            ? {
                phase: frame.aimHud.lock.phase,
                range: frame.aimHud.lock.range,
                inDlz: frame.aimHud.inDlz,
              }
            : null,
          rwrLevel: frame.rwr.level,
          hear,
        });
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      alive = false;
      const token = tokenRef.current;
      const flown = sortieRef.current;
      if (token && !net && flown.flightSec >= 15) {
        const matchId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `ff-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        void recordFreeFlight(token, {
          matchId,
          durationSec: flown.flightSec,
          missiles: flown.missiles,
          mapId: flown.mapId,
          aircraftId: aircraftIdOf(aircraft),
        }).catch(() => undefined);
      }
      gameAudio.setGunFiring(false, "");
      cancelAnimationFrame(raf);
      removeResize();
      window.removeEventListener("keydown", onKey);
      detach();
      sceneRef.current = null;
      scene?.dispose();
      gameAudio.setMode("menu");
    };
  }, [aircraft, skinId, aaWeaponId, agWeaponId, gunAmmoId, settings.quality, mapId, net]);

  useEffect(() => {
    gameAudio.applyPlayerSettings(settings);
  }, [
    settings.masterVolume,
    settings.sfxVolume,
    settings.musicVolume,
    settings.fightMusicEnabled,
    settings.fightMusicVolume,
  ]);

  useEffect(() => {
    sceneRef.current?.setMouseSens(settings.mouseSens);
  }, [settings.mouseSens]);

  useEffect(() => {
    sceneRef.current?.setFlareMode(settings.flareMode);
  }, [settings.flareMode]);

  useEffect(() => {
    sceneRef.current?.setGroundAim(settings.groundAim);
  }, [settings.groundAim]);

  useEffect(() => {
    sceneRef.current?.setMouseAim(settings.mouseAim);
  }, [settings.mouseAim]);

  useEffect(() => {
    sceneRef.current?.setKillcam(settings.killcam);
  }, [settings.killcam]);

  useEffect(() => {
    sceneRef.current?.setNavWaypoint(navWaypoint);
  }, [navWaypoint]);

  const closeBrief = () => {
    if (!briefOpenRef.current) return;
    briefOpenRef.current = false;
    setBriefOpen(false);
    if (!net) sceneRef.current?.setPaused(false);
  };

  // Online: a partida começou e a cena está pronta → o card sai da frente.
  useEffect(() => {
    if (net && netLive && !booting) closeBrief();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net, netLive, booting]);

  return (
    <div className="shell">
      <canvas ref={canvasRef} className="boot-canvas flight-canvas" />
      {booting && <FlightBoot progress={bootProgress} />}
      {briefOpen ? (
        <BriefingCard
          brief={briefFor({
            mode: PlayMode.FREE_FLIGHT,
            mapId: liveMapId ?? mapId,
            versus: !!net,
          })}
          ready={!booting}
          progress={bootProgress}
          onStart={closeBrief}
          versus={!!net}
        />
      ) : null}
      <RecorderPanel rec={rec} menuOpen={briefOpen || paused} online={!!net} />
      {/* Diagnóstico de rede junto do FPS (F3), fora do HUD do jogador. */}
      <PerfHud snap={perf} extra={net ? netInfo : null} />
      {net && matchHud ? <MatchHud hud={matchHud} onSkipKillcam={() => sceneRef.current?.skipKillcam()} /> : null}
      {/* Killcam: the replay owns the screen; the live flight HUD steps aside. */}
      <div className={`fhud-wrap${matchHud?.killcam ? " is-killcam" : ""}`}>
        <FlightHud
          telemetry={telemetry}
          view={view}
          paused={paused}
          inspecting={inspecting}
          place={place}
          jet={jetPose}
          callsign={callsign}
          aircraft={aircraft}
          avatarId={avatarId}
          soundOn={settings.masterVolume > 0.01}
          hudOpacity={settings.hudOpacity}
          versus={!!net}
          missilesReady={missilesReady}
          missilesMax={missilesMax}
          missileRearm={missileRearm}
          flaresReady={flaresReady}
          flaresMax={flaresMax}
          rwrLevel={rwrLevel}
          aimHud={aimHud}
          weapon={weapon}
          radarContacts={radarContacts}
          targets={targets}
          radarCoast={radarCoast}
          navWaypoint={navWaypoint}
          clockHour={clockHour}
          clockPhase={clockPhase}
        />
      </div>
      {paused && !briefOpen ? (
        <PauseMenu
          mapId={liveMapId ?? mapId}
          modeLabel={net ? "TVT" : "VOO LIVRE"}
          live={!!net}
          jet={
            jetPose && telemetry
              ? {
                  x: jetPose.x,
                  z: jetPose.z,
                  headingDeg: telemetry.headingDeg,
                }
              : jetPose
                ? { x: jetPose.x, z: jetPose.z, headingDeg: 0 }
                : null
          }
          settings={settings}
          onSettingsChange={onSettingsChange}
          navWaypoint={navWaypoint}
          onNavWaypointChange={setNavWaypoint}
          onResume={() => sceneRef.current?.setPaused(false)}
          onMenu={onExitMenu}
        />
      ) : null}
    </div>
  );
}
