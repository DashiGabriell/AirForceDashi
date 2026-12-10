import { useEffect, useRef, useState } from "react";
import {
  CP_LEVEL_COUNT,
  TP_LEVEL_COUNT,
  KeyboardFlightInput,
  MapId,
  aircraftIdOf,
  applyMissionReward,
  createSession,
  currentLoadout,
  previewReward,
  unlockAntidrone,
  unlockAttack,
  unlockCheckpoint,
  unlockTargetPractice,
  type AntiDroneState,
  type AttackState,
  type CheckpointState,
  type GameSession,
  type JetTelemetry,
  type LocalProgress,
  type PlaceOfInterest,
  type RwrLevel,
  type TargetPracticeState,
  updateSettings,
  resolveCheckpointRoute,
} from "@afd/game-core";
import {
  Aircraft,
  Cam,
  CHECKPOINT_ROUTES,
  PlayMode,
  type MissionRewardDto,
  type PerfSnapshot,
} from "@afd/shared-types";
import {
  PerfMonitor,
  createFlightScene,
  type AimHudState,
  type WeaponHudState,
  type FlightSceneHandle,
  type JetPose,
} from "@afd/game-render";
import type { ChallengeMatchResult } from "@afd/economy";
import { grantMatchReward } from "./api/economyClient";
import { myDecalLooks } from "./api/publishedCosmetics";
import { applyLocalChallenge, withServerChallenge } from "./aircraftChallenges";
import { gameAudio, hearFromJet } from "./audio/GameAudio";
import { BriefingCard } from "./BriefingCard";
import { briefFor } from "./briefing";
import { FlightBoot } from "./FlightBoot";
import { FlightHud } from "./FlightHud";
import { MedalWatch } from "./medals/medalFeed";
import { PauseMenu } from "./PauseMenu";
import { PerfHud } from "./PerfHud";
import { RecorderPanel, useMatchRecorder } from "./record/RecorderPanel";
import { ResultOverlay } from "./ResultOverlay";
import { TouchControls } from "./TouchControls";

/** Nome do modo exibido na pausa. */
const PAUSE_MODE_LABEL: Record<PlayMode, string> = {
  [PlayMode.NONE]: "MISSÃO",
  [PlayMode.FREE_FLIGHT]: "VOO LIVRE",
  [PlayMode.CHECKPOINT]: "CHECKPOINT",
  [PlayMode.ANTI_DRONE]: "ANTI-DRONE",
  [PlayMode.ATTACK]: "ATAQUE",
  [PlayMode.TARGET_PRACTICE]: "TIRO AO ALVO",
};

interface Props {
  sessionSeed: Partial<GameSession>;
  progress: LocalProgress;
  onProgress: (p: LocalProgress) => void;
  apiToken: string | null;
  onExitMenu: () => void;
  onRetry: () => void;
  /** Launch the following checkpoint level after a clear. */
  onNextLevel?: (level: number) => void;
}

export function Gameplay({
  sessionSeed,
  progress,
  onProgress,
  apiToken,
  onExitMenu,
  onRetry,
  onNextLevel,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rec = useMatchRecorder(canvasRef);
  const sceneRef = useRef<FlightSceneHandle | null>(null);
  const inputRef = useRef<KeyboardFlightInput | null>(null);
  const [touchInput, setTouchInput] = useState<KeyboardFlightInput | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(0);
  const [telemetry, setTelemetry] = useState<JetTelemetry | null>(null);
  const [view, setView] = useState(Cam.CHASE);
  const [inspecting, setInspecting] = useState(false);
  const [paused, setPaused] = useState(false);
  /** Card de instruções: segura a partida (pausada) até o jogador decolar. */
  const [briefOpen, setBriefOpen] = useState(true);
  const briefOpenRef = useRef(true);
  const [perf, setPerf] = useState<PerfSnapshot | null>(null);
  const [place, setPlace] = useState<PlaceOfInterest | null>(null);
  const [missilesReady, setMissilesReady] = useState(4);
  const [missilesMax, setMissilesMax] = useState(4);
  const [missileRearm, setMissileRearm] = useState(1);
  const [flaresReady, setFlaresReady] = useState(0);
  const [flaresMax, setFlaresMax] = useState(0);
  const [rwrLevel, setRwrLevel] = useState<RwrLevel>("none");
  const [jetPose, setJetPose] = useState<JetPose | null>(null);
  /** Mapa que a cena carregou de fato (o pedido pode cair no Pacific). */
  const [liveMapId, setLiveMapId] = useState<MapId | null>(null);
  const [aimHud, setAimHud] = useState<AimHudState | null>(null);
  const [weapon, setWeapon] = useState<WeaponHudState | null>(null);
  const [navWaypoint, setNavWaypoint] = useState<{ x: number; z: number } | null>(
    null,
  );
  const navWaypointRef = useRef(navWaypoint);
  navWaypointRef.current = navWaypoint;
  const [checkpoint, setCheckpoint] = useState<CheckpointState | null>(null);
  const [antidrone, setAntidrone] = useState<AntiDroneState | null>(null);
  const [attack, setAttack] = useState<AttackState | null>(null);
  const [targetPractice, setTargetPractice] =
    useState<TargetPracticeState | null>(null);
  const [edgeWarn, setEdgeWarn] = useState(0);
  const [obstacle, setObstacle] = useState<"none" | "caution" | "warning">("none");
  const [clockHour, setClockHour] = useState(7.5);
  const [clockPhase, setClockPhase] = useState<
    import("@afd/game-core").DayPhase
  >("morning");
  const [reward, setReward] = useState<MissionRewardDto | null>(null);
  /** Desafio de aeronave que andou na partida (null = nada andou ainda). */
  const [challenge, setChallenge] = useState<ChallengeMatchResult | null>(null);
  /** XP que o servidor pagou (logado): partida + 1ª vitória do dia. */
  const [xpGain, setXpGain] = useState<{ xp: number; firstWin: number } | null>(null);
  const endedRef = useRef(false);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const apiTokenRef = useRef(apiToken);
  apiTokenRef.current = apiToken;
  /** Metropolitan's authored course does not unlock Pacific levels. */
  const metroCheckpoint =
    sessionSeed.mapId === MapId.METROPOLITAN &&
    sessionSeed.playMode === PlayMode.CHECKPOINT;
  /** Percurso autoral (Pacific ou São Paulo): ranking próprio, não destrava níveis. */
  const cpRoute =
    sessionSeed.playMode === PlayMode.CHECKPOINT
      ? resolveCheckpointRoute(sessionSeed.mapId ?? MapId.PACIFIC, sessionSeed.checkpointRoute)
      : null;
  /** Corrida fora da sequência de níveis (Metropolitan ou percurso). */
  const fixedCourse = metroCheckpoint || cpRoute != null;
  const courseLabel = metroCheckpoint
    ? "METROPOLITAN"
    : cpRoute
      ? CHECKPOINT_ROUTES[cpRoute].name.toUpperCase()
      : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    endedRef.current = false;
    setReward(null);
    setChallenge(null);
    setXpGain(null);

    gameAudio.bindUnlockGestures();
    gameAudio.applyPlayerSettings(progressRef.current.settings);
    // FlightBoot: silêncio até a cena hidratar (evita menu+fight juntos).
    gameAudio.setMode("loading");
    void gameAudio.unlock();

    const session = createSession({
      ...sessionSeed,
      playerName: sessionSeed.playerName || progressRef.current.callsign,
    });
    const equipped = currentLoadout({
      ...progressRef.current,
      aircraft: session.aircraft ?? progressRef.current.aircraft,
    });
    const monitor = new PerfMonitor();
    const medals = new MedalWatch(apiTokenRef.current);
    let raf = 0;
    let alive = true;
    let detach = () => {};
    let removeResize = () => {};
    let scene: FlightSceneHandle | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || e.repeat) return;
      if (gameAudio.isMuted) {
        gameAudio.setMuted(false);
        const s = progressRef.current.settings;
        gameAudio.applyPlayerSettings({
          ...s,
          masterVolume: Math.max(s.masterVolume, 0.8),
        });
      } else {
        gameAudio.setMuted(true);
      }
    };
    window.addEventListener("keydown", onKey);

    const settleReward = async (
      rewardDto: MissionRewardDto,
      opts: {
        mode: "checkpoint" | "antidrone" | "attack" | "targetpractice";
        won: boolean;
        /** Level played: the server checks a CheckPoint time against its course. */
        level?: number;
        timeLeftSec?: number;
        kills?: number;
        missiles?: number;
        durationSec?: number;
        worldId?: string;
        unlockCp?: number;
        unlockAd?: number;
        unlockAt?: number;
        unlockTp?: number;
      },
    ) => {
      let next = progressRef.current;
      if (opts.won && opts.unlockCp != null) {
        next = unlockCheckpoint(next, opts.unlockCp);
      }
      if (opts.won && opts.unlockAd != null) {
        next = unlockAntidrone(next, opts.unlockAd);
      }
      if (opts.won && opts.unlockAt != null) {
        next = unlockAttack(next, opts.unlockAt);
      }
      if (opts.won && opts.unlockTp != null) {
        next = unlockTargetPractice(next, opts.unlockTp);
      }

      const token = apiTokenRef.current;
      if (token) {
        try {
          const matchId =
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `match-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const aircraftId = aircraftIdOf(session.aircraft);
          const res = await grantMatchReward(token, {
            matchId,
            mode: opts.mode,
            won: opts.won,
            aircraftId,
            ...(metroCheckpoint ? { mapId: "metropolitan" } : cpRoute ? { mapId: cpRoute } : {}),
            ...(opts.level != null ? { level: opts.level } : {}),
            ...(opts.timeLeftSec != null ? { timeLeftSec: opts.timeLeftSec } : {}),
            ...(opts.kills != null ? { kills: opts.kills } : {}),
            ...(opts.missiles != null ? { missiles: opts.missiles } : {}),
            ...(opts.durationSec != null ? { durationSec: opts.durationSec } : {}),
            ...(opts.worldId ? { worldId: opts.worldId } : {}),
          });
          next = withServerChallenge(
            {
              ...next,
              credits: res.wallet.credits,
              // XP da partida + bônus da 1ª vitória do dia.
              xp: next.xp + res.xp + (res.firstWin?.xp ?? 0),
              // Logado, o servidor decide os níveis do CheckPoint.
              ...(res.unlocks ? { cpUnlocked: res.unlocks.checkpoint } : {}),
            },
            res.idempotent ? undefined : res.challenge,
          );
          if (res.medalsUnlocked) medals.award(res.medalsUnlocked);
          if (res.challenge && !res.idempotent) setChallenge(res.challenge);
          if (!res.idempotent) setXpGain({ xp: res.xp, firstWin: res.firstWin?.xp ?? 0 });
          onProgressRef.current(next);
          return;
        } catch {
          /* fall through to local */
        }
      }

      next = applyMissionReward(
        next,
        rewardDto.creditsPreview,
        rewardDto.xpPreview,
      );
      // Offline: a mesma regra de desafio roda no aparelho.
      const local = applyLocalChallenge(next, {
        mode: opts.mode,
        ...(opts.kills != null ? { kills: opts.kills } : {}),
      });
      next = local.progress;
      if (local.result) setChallenge(local.result);
      onProgressRef.current(next);
    };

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
        quality: progressRef.current.settings.quality,
        mouseSens: progressRef.current.settings.mouseSens,
        flareMode: progressRef.current.settings.flareMode,
        groundAim: progressRef.current.settings.groundAim,
        mouseAim: progressRef.current.settings.mouseAim,
        skinId: progressRef.current.skinId,
        decals: myDecalLooks(progressRef.current.aircraft),
        aaWeaponId: equipped.aaWeaponId || "aim-9-sidewinder",
        agWeaponId: equipped.agWeaponId || "jdam",
        gunAmmoId: equipped.gunAmmoId ?? "",
        onBootProgress: (p) => setBootProgress(p),
      });
      if (!alive) {
        created.dispose();
        return;
      }
      cancelAnimationFrame(raf);
      scene = created;
      sceneRef.current = scene;
      if (briefOpenRef.current) scene.setPaused(true);
      scene.setNavWaypoint(navWaypointRef.current);
      const input = new KeyboardFlightInput();
      inputRef.current = input;
      setTouchInput(input);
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
      if (bootOpen) {
        bootOpen = false;
        setBooting(false);
      }
      const isPaused = frame.session.paused;
      setPaused(isPaused);
      // While paused, skip React state spam — PauseMenu must not re-render at 60fps.
      if (!isPaused) {
        setTelemetry(frame.telemetry);
        setView(frame.view);
        setInspecting(frame.inspecting);
        setPlace(frame.place);
      setMissilesReady(frame.missilesReady);
      setMissilesMax(frame.missilesMax);
      // Passo de 2%: anel suave sem re-render por mudança imperceptível.
      setMissileRearm(Math.round(frame.missileRearm * 50) / 50);
      setFlaresReady(frame.flaresReady);
      setFlaresMax(frame.flaresMax);
      setRwrLevel(frame.rwr.level);
      setJetPose(frame.jet);
      setLiveMapId(frame.mapId);
        setAimHud(frame.aimHud);
        setWeapon(frame.weapon);
        setCheckpoint(frame.checkpoint);
        setAntidrone(frame.antidrone);
        setAttack(frame.attack);
        setTargetPractice(frame.targetPractice);
        setEdgeWarn(frame.edgeWarn);
        setObstacle(frame.obstacle.level);
        setClockHour(frame.hour);
        setClockPhase(frame.phase);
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

      gameAudio.setMode(
        isPaused || endedRef.current ? "paused" : "flight",
      );
      const hear = hearFromJet(frame.view, frame.jet);
      gameAudio.playEvents(frame.sfx, hear);
      const score = frame.antidrone?.kills ?? frame.attack?.destroyed ?? frame.targetPractice?.kills;
      rec.recorder.note({ sfx: frame.sfx, view: frame.view, ...(score != null ? { score } : {}) });
      if (!endedRef.current && frame.session.playMode !== PlayMode.FREE_FLIGHT) {
        medals.live(score ?? 0, frame.sortie.missiles);
      }
      gameAudio.setGunFiring(
        !isPaused && !endedRef.current && frame.weapon.firing,
        frame.weapon.sound,
      );
      gameAudio.tick(dt, frame.telemetry, {
        lock: frame.aimHud
          ? {
              phase: frame.aimHud.lock.phase,
              range: frame.aimHud.lock.range,
              inDlz: frame.aimHud.inDlz,
            }
          : null,
        rwrLevel: frame.rwr.level,
        obstacle: isPaused || endedRef.current ? "none" : frame.obstacle.level,
        hear,
      });

      if (!endedRef.current) {
        if (frame.checkpoint?.status === "WIN" || frame.checkpoint?.status === "FAIL") {
          endedRef.current = true;
          const won = frame.checkpoint.status === "WIN";
          const rewardDto = previewReward({
            mode: "checkpoint",
            level: frame.checkpoint.level,
            won,
            timeLeftSec: frame.checkpoint.timeLeft,
            callsign: session.playerName,
            aircraft: session.aircraft,
          });
          void settleReward(rewardDto, {
            mode: "checkpoint",
            won,
            level: frame.checkpoint.level,
            timeLeftSec: frame.checkpoint.timeLeft,
            missiles: frame.sortie.missiles,
            durationSec: frame.sortie.flightSec,
            worldId: frame.mapId,
            ...(fixedCourse ? {} : { unlockCp: frame.checkpoint.level + 1 }),
          });
          setReward(rewardDto);
        }
        if (frame.antidrone?.status === "WIN" || frame.antidrone?.status === "FAIL") {
          endedRef.current = true;
          const won = frame.antidrone.status === "WIN";
          const rewardDto = previewReward({
            mode: "antidrone",
            level: frame.antidrone.level,
            won,
            kills: frame.antidrone.kills,
            callsign: session.playerName,
            aircraft: session.aircraft,
          });
          void settleReward(rewardDto, {
            mode: "antidrone",
            won,
            level: frame.antidrone.level,
            kills: frame.antidrone.kills,
            missiles: frame.sortie.missiles,
            durationSec: frame.sortie.flightSec,
            worldId: frame.mapId,
            unlockAd: frame.antidrone.level + 1,
          });
          setReward(rewardDto);
        }
        if (frame.attack?.status === "WIN" || frame.attack?.status === "FAIL") {
          endedRef.current = true;
          const won = frame.attack.status === "WIN";
          const rewardDto = previewReward({
            mode: "attack",
            level: frame.attack.level,
            won,
            timeLeftSec: frame.attack.timeLeft,
            kills: frame.attack.destroyed,
            callsign: session.playerName,
            aircraft: session.aircraft,
          });
          void settleReward(rewardDto, {
            mode: "attack",
            won,
            timeLeftSec: frame.attack.timeLeft,
            kills: frame.attack.destroyed,
            missiles: frame.sortie.missiles,
            durationSec: frame.sortie.flightSec,
            worldId: frame.mapId,
            unlockAt: frame.attack.level + 1,
          });
          setReward(rewardDto);
        }
        if (
          frame.targetPractice?.status === "WIN" ||
          frame.targetPractice?.status === "FAIL"
        ) {
          endedRef.current = true;
          const won = frame.targetPractice.status === "WIN";
          const rewardDto = previewReward({
            mode: "targetpractice",
            level: frame.targetPractice.level,
            won,
            timeLeftSec:
              frame.targetPractice.timeLimit > 0
                ? frame.targetPractice.timeLeft
                : null,
            kills: frame.targetPractice.kills,
            callsign: session.playerName,
            aircraft: session.aircraft,
          });
          void settleReward(rewardDto, {
            mode: "targetpractice",
            won,
            ...(frame.targetPractice.timeLimit > 0
              ? { timeLeftSec: frame.targetPractice.timeLeft }
              : {}),
            kills: frame.targetPractice.kills,
            missiles: frame.sortie.missiles,
            durationSec: frame.sortie.flightSec,
            worldId: frame.mapId,
            unlockTp: frame.targetPractice.level + 1,
          });
          setReward(rewardDto);
        }
      }

      raf = requestAnimationFrame(loop);
    };
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      alive = false;
      gameAudio.setGunFiring(false, "");
      cancelAnimationFrame(raf);
      removeResize();
      window.removeEventListener("keydown", onKey);
      detach();
      inputRef.current = null;
      setTouchInput(null);
      sceneRef.current = null;
      scene?.dispose();
      gameAudio.setMode("menu");
    };
    // remount via parent key=runId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setNavWaypoint(navWaypoint);
  }, [navWaypoint]);

  const startFlight = () => {
    if (!briefOpenRef.current) return;
    briefOpenRef.current = false;
    setBriefOpen(false);
    sceneRef.current?.setPaused(false);
  };

  return (
    <div className="shell shell--play tela--game">
      <canvas ref={canvasRef} className="boot-canvas flight-canvas" />
      {booting && <FlightBoot progress={bootProgress} />}
      {briefOpen ? (
        <BriefingCard
          brief={briefFor({
            mode: sessionSeed.playMode ?? PlayMode.NONE,
            level: sessionSeed.missionLevel,
            mapId: liveMapId ?? sessionSeed.mapId,
            route: cpRoute,
          })}
          ready={!booting}
          progress={bootProgress}
          onStart={startFlight}
        />
      ) : null}
      <PerfHud snap={perf} />
      <RecorderPanel rec={rec} menuOpen={briefOpen || (paused && !reward)} />
      <FlightHud
        telemetry={telemetry}
        view={view}
        paused={paused || !!reward}
        inspecting={inspecting}
        place={place}
        jet={jetPose}
        callsign={sessionSeed.playerName || progress.callsign || "DASHI-1"}
        aircraft={sessionSeed.aircraft ?? progress.aircraft}
        avatarId={progress.avatarId}
        soundOn={progress.settings.masterVolume > 0.01}
        hudOpacity={progress.settings.hudOpacity}
        missilesReady={missilesReady}
        missilesMax={missilesMax}
        missileRearm={missileRearm}
        flaresReady={flaresReady}
        flaresMax={flaresMax}
        rwrLevel={rwrLevel}
        aimHud={aimHud}
        weapon={weapon}
        navWaypoint={navWaypoint}
        checkpoint={
          sessionSeed.playMode === PlayMode.CHECKPOINT ? checkpoint : null
        }
        checkpointCourse={courseLabel}
        antidrone={
          sessionSeed.playMode === PlayMode.ANTI_DRONE ? antidrone : null
        }
        attack={sessionSeed.playMode === PlayMode.ATTACK ? attack : null}
        targetPractice={
          sessionSeed.playMode === PlayMode.TARGET_PRACTICE
            ? targetPractice
            : null
        }
        clockHour={clockHour}
        clockPhase={clockPhase}
        edgeWarn={edgeWarn}
        obstacle={obstacle}
      />
      {paused && !reward && !briefOpen ? (
        <PauseMenu
          mapId={liveMapId ?? sessionSeed.mapId}
          strikeTargets={
            attack
              ? attack.targets
                  .filter((t) => !t.destroyed)
                  .map((t) => ({ x: t.aabb.cx, z: t.aabb.cz, kind: t.kind ?? "building" }))
              : null
          }
          modeLabel={PAUSE_MODE_LABEL[sessionSeed.playMode ?? PlayMode.NONE]}
          level={
            sessionSeed.playMode === PlayMode.FREE_FLIGHT || fixedCourse
              ? null
              : (sessionSeed.missionLevel ?? 1)
          }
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
          settings={progress.settings}
          onSettingsChange={(partial) => {
            const next = updateSettings(progressRef.current, partial);
            onProgress(next);
            if (partial.mouseSens != null) {
              sceneRef.current?.setMouseSens(next.settings.mouseSens);
            }
            if (partial.flareMode != null) {
              sceneRef.current?.setFlareMode(next.settings.flareMode);
            }
            if (partial.groundAim != null) {
              sceneRef.current?.setGroundAim(next.settings.groundAim);
            }
            if (partial.mouseAim != null) {
              sceneRef.current?.setMouseAim(next.settings.mouseAim);
            }
          }}
          navWaypoint={navWaypoint}
          onNavWaypointChange={setNavWaypoint}
          onResume={() => sceneRef.current?.setPaused(false)}
          onMenu={onExitMenu}
        />
      ) : null}
      {reward ? (
        <ResultOverlay
          reward={reward}
          courseLabel={courseLabel}
          challenge={challenge}
          xpGain={xpGain}
          credits={progress.credits}
          nextLevel={
            reward.won &&
            !fixedCourse &&
            ((reward.mode === "checkpoint" &&
              reward.level < CP_LEVEL_COUNT) ||
              (reward.mode === "targetpractice" &&
                reward.level < TP_LEVEL_COUNT))
              ? reward.level + 1
              : null
          }
          {...(reward.won &&
          !fixedCourse &&
          ((reward.mode === "checkpoint" &&
            reward.level < CP_LEVEL_COUNT) ||
            (reward.mode === "targetpractice" &&
              reward.level < TP_LEVEL_COUNT)) &&
          onNextLevel
            ? { onNextLevel: () => onNextLevel(reward.level + 1) }
            : {})}
          onRetry={onRetry}
          onMenu={onExitMenu}
          onModes={onExitMenu}
          onHangar={onExitMenu}
        />
      ) : null}
      <TouchControls input={touchInput} visible={!paused && !reward && !briefOpen} />
    </div>
  );
}
