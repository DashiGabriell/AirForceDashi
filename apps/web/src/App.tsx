import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  currentLoadout,
  DEFAULT_PROGRESS,
  loadProgress,
  MapId,
  PlayMode,
  saveProgress,
  updateSettings,
  type LocalProgress,
  type MapId as MapIdValue,
  type PlayerSettings,
  settingsKey,
} from "@afd/game-core";
import {
  clearApiToken,
  confirmCheckout,
  fetchDaily,
  fetchEvents,
  fetchMail,
  onMedalNews,
  type DailyView,
  type LiveEventChip,
  fetchOperations,
  loadApiToken,
  loadErrorMessage,
  restoreLocalProgress,
  readCheckoutReturn,
  restoreSession,
  stripCheckoutReturn,
  hasServerSettings,
  saveSettingsApi,
  snapshotToProgress,
  startGuestSession,
  stashLocalProgress,
  type OperationRow,
  type Remote,
  type Session,
} from "./api/economyClient";
import { gameAudio } from "./audio/GameAudio";
import {
  frameIdFromInventory,
  setMyDecalLoadout,
  setMyFrameId,
  type ClientDecalLoadout,
} from "./api/publishedCosmetics";
import { Career } from "./Career";
import { FreeFlight } from "./FreeFlight";
import { Gameplay } from "./Gameplay";
import { Hangar } from "./Hangar";
import type { HubId } from "./HubNav";
import { Lobby } from "./Lobby";
import { Login } from "./Login";
import { DailyLoginPanel } from "./DailyLoginPanel";
import { EventsPanel } from "./EventsPanel";
import { MailPanel } from "./MailPanel";
import { MainMenu } from "./MainMenu";
import { PreMission, type MissionLaunch } from "./PreMission";
import { Profile } from "./Profile";
import { Settings } from "./Settings";
import { Shop } from "./Shop";
import type { NoticeData } from "./Notice";
import { HubFx } from "./HubFx";
import { TitleBgCycle } from "./TitleBgCycle";
import { closeLobbySession } from "./net/lobbySession";
import { BetaBanner } from "./banner/BetaBanner";
import { LegalGate } from "./legal/LegalGate";

type Screen =
  | "menu"
  | "pre"
  | "free"
  | "mission"
  | "hangar"
  | "career"
  | "shop"
  | "profile"
  | "settings"
  | "lobby"
  /** Login/cadastro aberto de dentro do jogo (Config → Conta). */
  | "login";

/** checking = validando o token salvo · login = sem sessão · ready = no jogo. */
type AuthStage = "checking" | "login" | "ready";

export function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [authStage, setAuthStage] = useState<AuthStage>("checking");
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [guestBusy, setGuestBusy] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  /** null = convidado (ou offline). */
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [needsLegal, setNeedsLegal] = useState(false);
  const [careerTab, setCareerTab] = useState<"ops" | "season" | "rank" | "board">(
    "ops",
  );
  const [progress, setProgress] = useState<LocalProgress>(() => loadProgress());
  const [dashiCoins, setDashiCoins] = useState(0);
  const [apiToken, setApiToken] = useState<string | null>(() => loadApiToken());
  const [apiOnline, setApiOnline] = useState(false);
  const [rank, setRank] = useState("Cadete");
  const [level, setLevel] = useState(1);
  const [opsReady, setOpsReady] = useState(0);
  const [mailUnread, setMailUnread] = useState(0);
  const [mailOpen, setMailOpen] = useState(false);
  const [liveEvents, setLiveEvents] = useState<LiveEventChip[]>([]);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [daily, setDaily] = useState<DailyView | null>(null);
  const [dailyOpen, setDailyOpen] = useState(false);
  /** Fechou o prêmio sem resgatar: não reabre sozinho nesta sessão. */
  const [dailyDismissed, setDailyDismissed] = useState(false);
  /** Operações diárias da conta para o cartão do menu. */
  const [dailyOps, setDailyOps] = useState<Remote<OperationRow[]>>(() =>
    loadApiToken() ? { status: "loading" } : { status: "signedout" },
  );
  const [launch, setLaunch] = useState<MissionLaunch | null>(null);
  const [runId, setRunId] = useState(0);
  const [freeMap, setFreeMap] = useState<MapIdValue>(MapId.PACIFIC);
  const [payNotice, setPayNotice] = useState<NoticeData | null>(null);
  const checkoutStarted = useRef(false);
  const consumePayNotice = useCallback(() => setPayNotice(null), []);

  const updateProgress = useCallback((p: LocalProgress) => {
    saveProgress(p);
    setProgress(p);
    gameAudio.applyPlayerSettings(p.settings);
  }, []);

  useEffect(() => {
    gameAudio.bindUnlockGestures();
    gameAudio.applyPlayerSettings(progress.settings);
    // free/mission ownership: Gameplay/FreeFlight (loading → flight). Não forçar menu.
    const flightScreen = screen === "free" || screen === "mission";
    if (!flightScreen) {
      gameAudio.setMode("menu");
    }
    let raf = 0;
    let alive = true;
    let last = performance.now();
    const loop = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!flightScreen) {
        gameAudio.setMode("menu");
        gameAudio.tick(dt, null);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  // A multiplayer room survives a trip to the hangar (Loadout); anywhere else drops it.
  useEffect(() => {
    if (screen !== "lobby" && screen !== "hangar") closeLobbySession();
  }, [screen]);

  /** Última versão das configurações confirmada no perfil (null = enviar). */
  const syncedSettings = useRef<string | null>(null);

  // Configurações → perfil do jogador (Supabase). O aparelho salva na hora
  // (updateProgress); o perfil recebe depois de uma pausa, para um slider
  // arrastado virar uma chamada só.
  useEffect(() => {
    if (!apiToken || !apiOnline) return;
    const key = settingsKey(progress.settings);
    if (key === syncedSettings.current) return;
    const settings = progress.settings;
    const timer = setTimeout(() => {
      saveSettingsApi(apiToken, settings)
        .then(() => {
          syncedSettings.current = key;
        })
        .catch((e) => {
          console.warn("[afd] configurações não salvas no perfil", e);
        });
    }, 700);
    return () => clearTimeout(timer);
  }, [apiToken, apiOnline, progress.settings]);

  const refreshOpsBadge = useCallback(async (token: string | null) => {
    if (!token) {
      setOpsReady(0);
      setDailyOps({ status: "signedout" });
      return;
    }
    setDailyOps((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    try {
      const ops = await fetchOperations(token);
      setOpsReady(ops.claimable);
      setDailyOps({ status: "ready", data: ops.operations.filter((o) => o.kind === "daily") });
    } catch (e) {
      setOpsReady(0);
      setDailyOps({ status: "error", message: loadErrorMessage(e) });
    }
  }, []);

  const refreshMailBadge = useCallback(async (token: string | null) => {
    if (!token) {
      setMailUnread(0);
      return;
    }
    try {
      setMailUnread((await fetchMail(token)).unread);
    } catch {
      // Sem correio (API antiga / offline): só não mostra o contador.
    }
  }, []);

  // Medalha nova = carta nova: atualiza o contador do correio.
  useEffect(() => onMedalNews((token) => void refreshMailBadge(token)), [refreshMailBadge]);

  const refreshDaily = useCallback(async (token: string | null) => {
    if (!token) {
      setDaily(null);
      return;
    }
    try {
      setDaily(await fetchDaily(token));
    } catch {
      // API antiga / offline: sem prêmio diário nem linha da 1ª vitória.
    }
  }, []);

  // Prêmio de login: abre sozinho no menu uma vez por sessão, se houver.
  useEffect(() => {
    if (screen !== "menu" || !apiToken || !apiOnline) return;
    if (daily?.login.claimable && !dailyDismissed) setDailyOpen(true);
  }, [screen, apiToken, apiOnline, daily, dailyDismissed]);

  const refreshEvents = useCallback(async (token: string | null) => {
    if (!token) {
      setLiveEvents([]);
      return;
    }
    try {
      setLiveEvents((await fetchEvents(token)).live);
    } catch {
      // API antiga / offline: sem chip de evento.
    }
  }, []);

  /** Aplica a sessão da API (login, cadastro, convidado ou token restaurado). */
  const applySession = useCallback(
    (session: Session, base: LocalProgress) => {
      const { token, snapshot } = session;
      setApiToken(token);
      setPlayerId(snapshot.playerId);
      setAccountEmail(snapshot.email ?? null);
      setNeedsLegal(snapshot.legalAccepted === false);
      setApiOnline(true);
      setRank(snapshot.progression.rank);
      setLevel(snapshot.progression.level);
      setDashiCoins(snapshot.wallet.dashiCoins);
      setMailUnread(snapshot.mail?.unread ?? 0);
      setLiveEvents(snapshot.events ?? []);
      setDaily(snapshot.daily ?? null);
      // Moldura do retrato e decalques por aeronave: vêm do servidor.
      setMyFrameId(frameIdFromInventory(snapshot.inventory));
      setMyDecalLoadout((snapshot.decalLoadout ?? {}) as ClientDecalLoadout);
      const next = snapshotToProgress(snapshot, base);
      // Perfil já tem configurações: estão em dia. Senão, a sincronização abaixo
      // envia as do aparelho para o perfil.
      syncedSettings.current = hasServerSettings(snapshot) ? settingsKey(next.settings) : null;
      updateProgress(next);
      void refreshOpsBadge(token);
    },
    [updateProgress, refreshOpsBadge],
  );

  // Boot: token salvo válido → direto ao menu; sem token/expirado → tela de login.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await Promise.race([
          restoreSession(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("boot_timeout")), 6000),
          ),
        ]);
        if (cancelled) return;
        if (session) {
          applySession(session, loadProgress());
          setAuthStage("ready");
        } else {
          setAuthStage("login");
        }
      } catch {
        // API fora do ar: segue offline com o progresso local.
        if (cancelled) return;
        setApiOnline(false);
        setDailyOps({ status: "error", message: "Sem conexão com o servidor." });
        setAuthStage("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applySession]);

  // Volta do checkout InfinitePay: order_nsu, slug e transaction_nsu na URL.
  useEffect(() => {
    if (checkoutStarted.current) return;
    if (authStage !== "ready" || !apiToken || !apiOnline) return;
    const ret = readCheckoutReturn();
    if (!ret) return;
    checkoutStarted.current = true;
    void (async () => {
      try {
        const res = await confirmCheckout(apiToken, ret);
        if (res.status === "paid") stripCheckoutReturn();
        setDashiCoins(res.wallet.dashiCoins);
        setProgress((prev) => {
          const next = { ...prev, credits: res.wallet.credits };
          saveProgress(next);
          return next;
        });
        const paid = res.status === "paid";
        setPayNotice({
          tone: "ok",
          kicker: paid ? "Pagamento confirmado" : "Pagamento em análise",
          title: !paid
            ? "Ainda não confirmado"
            : res.kind === "pass"
              ? "Passe Premium liberado"
              : `+${res.creditedDc.toLocaleString("pt-BR")} Dashi Coins`,
          detail: paid
            ? "O pagamento entrou na sua conta."
            : "Se o Pix já foi pago, espere alguns segundos e atualize a página.",
          action:
            paid && res.kind === "pass"
              ? {
                  label: "Ver o passe",
                  onClick: () => {
                    setCareerTab("season");
                    setScreen("career");
                    setPayNotice(null);
                  },
                }
              : undefined,
        });
        setScreen("shop");
      } catch {
        setPayNotice({
          tone: "err",
          kicker: "Pagamento",
          title: "Não foi possível confirmar",
          detail: "Atualize a página. Se o valor foi debitado, a entrega entra quando a confirmação chegar.",
        });
        setScreen("shop");
      }
    })();
  }, [authStage, apiToken, apiOnline]);

  const freshProgress = (): LocalProgress => ({
    ...(JSON.parse(JSON.stringify(DEFAULT_PROGRESS)) as LocalProgress),
    settings: progress.settings,
  });

  const handleAuthenticated = (session: Session) => {
    const target = session.snapshot.playerId;
    const switching = playerId !== null && target !== playerId;
    let base: LocalProgress;
    if (playerId === null || switching) {
      // Cada conta enxerga o próprio progresso local (desbloqueios, cosméticos…).
      if (playerId) stashLocalProgress(playerId);
      const restored = restoreLocalProgress(target);
      base = restored ? loadProgress() : switching ? freshProgress() : loadProgress();
    } else {
      base = progress; // cadastro de guest → mesma conta, mantém tudo
    }
    applySession(session, base);
    setAuthStage("ready");
    setScreen("menu");
  };

  const handleGuest = async () => {
    setGuestBusy(true);
    try {
      applySession(await startGuestSession(progress.callsign), loadProgress());
    } catch {
      setApiOnline(false); // sem API: joga offline com o progresso local
      setDailyOps({ status: "error", message: "Sem conexão com o servidor." });
    }
    setGuestBusy(false);
    setAuthStage("ready");
    setScreen("menu");
  };

  const handleLogout = () => {
    if (playerId) stashLocalProgress(playerId);
    clearApiToken();
    setMyFrameId(null);
    setMyDecalLoadout({});
    const fresh = freshProgress();
    saveProgress(fresh);
    setProgress(fresh);
    setApiToken(null);
    setPlayerId(null);
    setAccountEmail(null);
    setNeedsLegal(false);
    setApiOnline(false);
    setRank("Cadete");
    setLevel(1);
    setDashiCoins(0);
    setOpsReady(0);
    setMailUnread(0);
    setMailOpen(false);
    setLiveEvents([]);
    setEventsOpen(false);
    setDaily(null);
    setDailyOpen(false);
    setDailyDismissed(false);
    setDailyOps({ status: "signedout" });
    setScreen("menu");
    setAuthStage("login");
  };

  const goHub = (hub: HubId) => {
    if (hub === "menu") {
      void refreshOpsBadge(apiToken);
      void refreshMailBadge(apiToken);
      void refreshEvents(apiToken);
      void refreshDaily(apiToken);
    }
    if (hub === "career") setCareerTab("ops");
    setScreen(hub === "menu" ? "menu" : hub);
  };

  const hubShell = (
    body: ReactNode,
    opts?: { veil?: string; mod?: string },
  ) => (
    <div className={`shell shell--ui tela ${opts?.mod ?? ""}`.trim()}>
      <div className="tela__bg" aria-hidden>
        <TitleBgCycle />
        <div className={`tela__bg-veil ${opts?.veil ?? "tela__bg-veil--hub"}`} />
        <div className="tela__bg-grain" />
      </div>
      <BetaBanner />
      <HubFx screenKey={screen}>{body}</HubFx>
      {needsLegal && apiToken && authStage === "ready" ? (
        <LegalGate
          token={apiToken}
          guest={!accountEmail}
          onAccepted={() => setNeedsLegal(false)}
          onDecline={handleLogout}
        />
      ) : null}
    </div>
  );

  if (authStage === "checking") {
    return (
      <div className="shell shell--ui tela tela--auth" aria-busy="true">
        <div className="tela__bg" aria-hidden>
          <div className="tela__bg-veil tela__bg-veil--menu" />
        </div>
        <p className="auth-boot">Conectando…</p>
      </div>
    );
  }

  if (authStage === "login" || screen === "login") {
    const inGame = authStage === "ready";
    return hubShell(
      <Login
        key={inGame ? `in-${authTab}` : "boot"}
        guestToken={inGame && !accountEmail ? apiToken : null}
        defaultCallsign={progress.callsign}
        initialTab={inGame ? authTab : "login"}
        inSession={inGame}
        onAuthenticated={handleAuthenticated}
        {...(inGame
          ? { onBack: () => setScreen("settings") }
          : { onGuest: () => void handleGuest(), guestBusy })}
      />,
      { veil: "tela__bg-veil--menu", mod: "tela--auth" },
    );
  }

  if (screen === "free") {
    return (
      <FreeFlight
        settings={progress.settings}
        onSettingsChange={(partial: Partial<PlayerSettings>) => {
          setProgress((prev) => {
            const next = updateSettings(prev, partial);
            saveProgress(next);
            gameAudio.applyPlayerSettings(next.settings);
            return next;
          });
        }}
        aircraft={progress.aircraft}
        callsign={progress.callsign}
        avatarId={progress.avatarId}
        skinId={progress.skinId}
        aaWeaponId={currentLoadout(progress).aaWeaponId}
        agWeaponId={currentLoadout(progress).agWeaponId}
        gunAmmoId={currentLoadout(progress).gunAmmoId ?? ""}
        mapId={freeMap}
        apiToken={apiToken}
        onExitMenu={() => setScreen("menu")}
      />
    );
  }

  if (screen === "mission" && launch) {
    return (
      <Gameplay
        key={runId}
        sessionSeed={{
          playMode: launch.playMode,
          missionLevel: launch.level,
          aircraft: launch.aircraft,
          playerName: launch.callsign,
          mapId: launch.mapId,
          checkpointRoute: launch.route ?? null,
        }}
        progress={progress}
        onProgress={updateProgress}
        apiToken={apiToken}
        onExitMenu={() => setScreen("menu")}
        onRetry={() => setRunId((n) => n + 1)}
        onNextLevel={(level) => {
          setLaunch((prev) => (prev ? { ...prev, level } : prev));
          setRunId((n) => n + 1);
        }}
      />
    );
  }

  if (screen === "pre") {
    return hubShell(
      <PreMission
        progress={progress}
        onProgress={updateProgress}
        credits={progress.credits}
        dashiCoins={dashiCoins}
        rank={rank}
        pilotLevel={level}
        pilotXp={apiToken ? progress.xp : undefined}
        onBack={() => setScreen("menu")}
        onNavigate={goHub}
        onLaunch={(m) => {
          if (m.playMode === PlayMode.FREE_FLIGHT) {
            setFreeMap(m.mapId);
            setScreen("free");
            return;
          }
          setLaunch(m);
          setRunId((n) => n + 1);
          setScreen("mission");
        }}
      />,
      { veil: "tela__bg-veil--pre", mod: "tela--pre" },
    );
  }

  if (screen === "hangar") {
    return hubShell(
      <Hangar
        progress={progress}
        onProgress={updateProgress}
        apiToken={apiToken}
        dashiCoins={dashiCoins}
        onNavigate={goHub}
      />,
      { mod: "tela--hub tela--hangar" },
    );
  }

  if (screen === "career") {
    return hubShell(
      <Career
        progress={progress}
        rank={rank}
        dashiCoins={dashiCoins}
        apiToken={apiToken}
        playerId={playerId}
        initialTab={careerTab}
        onProgress={updateProgress}
        onDashiCoins={setDashiCoins}
        onNavigate={goHub}
      />,
      { mod: "tela--hub tela--career" },
    );
  }

  if (screen === "shop") {
    return hubShell(
      <Shop
        progress={progress}
        dashiCoins={dashiCoins}
        onProgress={updateProgress}
        onDashiCoins={setDashiCoins}
        apiToken={apiToken}
        accountEmail={accountEmail}
        onNavigate={goHub}
        payNotice={payNotice}
        onPayNoticeConsumed={consumePayNotice}
        onOpenSeason={() => {
          setCareerTab("season");
          setScreen("career");
        }}
      />,
      { mod: "tela--hub tela--shop" },
    );
  }

  if (screen === "lobby") {
    return hubShell(
      <Lobby
        apiToken={apiToken}
        callsign={progress.callsign}
        progress={progress}
        credits={progress.credits}
        dashiCoins={dashiCoins}
        onCredits={(credits) => updateProgress({ ...progress, credits })}
        onNavigate={goHub}
        onBack={() => setScreen("pre")}
        onSettingsChange={(partial: Partial<PlayerSettings>) => {
          setProgress((prev) => {
            const next = updateSettings(prev, partial);
            saveProgress(next);
            gameAudio.applyPlayerSettings(next.settings);
            return next;
          });
        }}
      />,
      { veil: "tela__bg-veil--lobby", mod: "tela--hub tela--lobby" },
    );
  }

  if (screen === "profile") {
    return hubShell(
      <Profile
        progress={progress}
        rank={rank}
        apiOnline={apiOnline}
        apiToken={apiToken}
        dashiCoins={dashiCoins}
        onProgress={updateProgress}
        onNavigate={goHub}
      />,
      { veil: "tela__bg-veil--profile", mod: "tela--hub tela--profile" },
    );
  }

  if (screen === "settings") {
    return hubShell(
      <Settings
        progress={progress}
        onProgress={updateProgress}
        onNavigate={goHub}
        account={{ email: accountEmail, online: apiOnline && apiToken !== null }}
        onOpenAuth={(tab) => {
          setAuthTab(tab);
          setScreen("login");
        }}
        onLogout={handleLogout}
      />,
      { veil: "tela__bg-veil--config", mod: "tela--hub tela--config" },
    );
  }

  return hubShell(
    <>
      <MainMenu
        credits={progress.credits}
        dashiCoins={dashiCoins}
        opsReady={opsReady}
        dailyOps={dailyOps}
        onRetryOps={() => void refreshOpsBadge(apiToken)}
        callsign={progress.callsign}
        rank={rank}
        level={level}
        xp={apiToken ? progress.xp : undefined}
        avatarId={progress.avatarId}
        onPlay={() => setScreen("pre")}
        onNavigate={goHub}
        mailUnread={mailUnread}
        onMail={apiToken && apiOnline ? () => setMailOpen(true) : undefined}
        liveEvents={liveEvents}
        onEvents={apiToken && apiOnline ? () => setEventsOpen(true) : undefined}
        firstWin={apiToken && daily ? daily.firstWin : undefined}
        onDailyLogin={
          apiToken && apiOnline && daily?.login.claimable ? () => setDailyOpen(true) : undefined
        }
      />
      {dailyOpen && apiToken && daily ? (
        <DailyLoginPanel
          token={apiToken}
          daily={daily}
          onDaily={setDaily}
          onClose={() => {
            setDailyOpen(false);
            setDailyDismissed(true);
          }}
          onWallet={(w, xp) => {
            updateProgress({ ...progress, credits: w.credits, xp: progress.xp + xp });
            setDashiCoins(w.dashiCoins);
          }}
        />
      ) : null}
      {eventsOpen && apiToken ? (
        <EventsPanel
          token={apiToken}
          onClose={() => setEventsOpen(false)}
          onEvents={(v) => setLiveEvents(v.live)}
          onMailSent={() => void refreshMailBadge(apiToken)}
          onWallet={(w) => {
            updateProgress({ ...progress, credits: w.credits });
            setDashiCoins(w.dashiCoins);
          }}
        />
      ) : null}
      {mailOpen && apiToken ? (
        <MailPanel
          token={apiToken}
          onClose={() => setMailOpen(false)}
          onUnread={setMailUnread}
          onWallet={(w) => {
            updateProgress({ ...progress, credits: w.credits });
            setDashiCoins(w.dashiCoins);
          }}
        />
      ) : null}
    </>,
    { veil: "tela__bg-veil--menu", mod: "tela--menu" },
  );
}
