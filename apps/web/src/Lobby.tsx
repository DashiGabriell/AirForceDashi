import { useEffect, useMemo, useRef, useState } from "react";
import {
  aircraftLabel,
  avatarPublicPath,
  currentLoadout,
  MapId,
  type LocalProgress,
  type PlayerSettings,
} from "@afd/game-core";
import { xpProgress } from "@afd/economy";
import type { BotSkill, MatchResult, MatchReward, RoomState, TeamId } from "@afd/net-protocol";
import type { Aircraft } from "@afd/shared-types";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";
import { DEFAULT_SERVER_URL, NetClient } from "./net/NetClient";
import {
  closeLobbySession,
  lobbySession,
  setLobbySession,
} from "./net/lobbySession";
import { FreeFlight } from "./FreeFlight";
import { PTT_PROX_LABEL, PTT_TEAM_LABEL, VoiceChat, useVoice } from "./net/VoiceChat";
import { VoiceHud } from "./net/VoiceHud";
import { MatchResultModal } from "./net/MatchResultModal";
import { MedalWatch } from "./medals/medalFeed";
import { useHideSiteBanner } from "./banner/siteBanner";
import { FramedAvatar } from "./FramedAvatar";
import { frameLook, myNetDecals, useFrames, useMyDecalLoadout, useMyFrameId } from "./api/publishedCosmetics";

const BOT_SKILL_LABEL: Record<BotSkill, string> = {
  easy: "FÁCIL",
  normal: "NORMAL",
  hard: "DIFÍCIL",
};

interface Props {
  apiToken: string | null;
  callsign: string;
  progress: LocalProgress;
  credits?: number;
  dashiCoins?: number;
  onCredits: (credits: number) => void;
  onNavigate: (hub: HubId) => void;
  onBack?: () => void;
  /** Pause-menu settings changed during a match (saved like in free flight). */
  onSettingsChange: (partial: Partial<PlayerSettings>) => void;
}

export function Lobby({
  apiToken,
  callsign,
  progress,
  credits = 0,
  onCredits,
  onNavigate,
  onBack,
  onSettingsChange,
}: Props) {
  // Handlers live as long as the client; they must call the latest callback.
  /** Medalhas de antes da partida TvT, para mostrar as que ela render. */
  const medalWatchRef = useRef<MedalWatch | null>(null);
  const apiTokenRef = useRef(apiToken);
  apiTokenRef.current = apiToken;
  const onCreditsRef = useRef(onCredits);
  onCreditsRef.current = onCredits;
  const [client, setClient] = useState<NetClient | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [flying, setFlying] = useState(false);
  // A partida roda dentro da tela do lobby: a faixa dos menus sai de cena.
  useHideSiteBanner(flying);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [reward, setReward] = useState<MatchReward | null>(null);
  /** Match id the server said will pay nothing (stop the "calculating" spinner). */
  const [noRewardFor, setNoRewardFor] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [botSkill, setBotSkill] = useState<BotSkill>("normal");
  const [openRoom, setOpenRoom] = useState(false);
  /** Waiting for the answer to "Partida rápida" (an old server does not know it). */
  const quickPendingRef = useRef(false);
  /** Room and phase last shown: a quick room sends its clock every second. */
  const shownRef = useRef("");

  const loadout = currentLoadout(progress);
  // Voice lives as long as the connection (a hangar trip keeps it).
  const voice = useMemo(() => (client ? VoiceChat.for(client) : null), [client]);
  const voiceState = useVoice(voice);
  // Result screen portraits: ours from the profile, others from the room roster.
  const avatarOf = (id: string) =>
    avatarPublicPath(
      id === client?.selfId
        ? progress.avatarId
        : (room?.players.find((p) => p.id === id)?.avatarId ?? 0),
    );
  // Molduras: a nossa do inventário, a dos outros pelo que a sala informa.
  const myFrameId = useMyFrameId();
  useFrames();
  const frameOf = (id: string) =>
    frameLook(id === client?.selfId ? myFrameId : room?.players.find((p) => p.id === id)?.frameId);
  const closeResult = useMemo(() => () => setResult(null), []);
  const isTalking = (id: string) =>
    id === client?.selfId
      ? voiceState.transmitting || voiceState.transmittingProx
      : voiceState.talking.includes(id);

  // rttMs lives on the client (not React state): refresh the ping readout.
  const [, setPingTick] = useState(0);
  useEffect(() => {
    if (!client) return;
    const id = setInterval(() => setPingTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [client]);

  // Back from the hangar: same connection, same room, new loadout.
  useMyDecalLoadout();
  const netLoadout = {
    aircraft: progress.aircraft,
    skinId: progress.skinId,
    aaWeaponId: loadout.aaWeaponId,
    agWeaponId: loadout.agWeaponId,
    gunAmmoId: loadout.gunAmmoId ?? "",
    avatarId: progress.avatarId,
    // Só ids publicados (frm_…): o protocolo descarta o resto.
    frameId: myFrameId && myFrameId.startsWith("frm_") ? myFrameId : "",
    decals: myNetDecals(progress.aircraft),
    level: xpProgress(progress.xp).level,
  };
  const netLoadoutRef = useRef(netLoadout);
  netLoadoutRef.current = netLoadout;
  useEffect(() => {
    const c = lobbySession();
    if (!c) return;
    setClient(c);
    setRoom(c.room ? { ...c.room } : null);
    if (c.room?.phase === "lobby") c.setLoadout(netLoadoutRef.current);
  }, []);

  // Server events for as long as this screen shows the client.
  useEffect(() => {
    if (!client) return;
    const offs = [
      client.on("room", (r) => {
        setRoom({ ...r });
        setCreating(false);
        setJoining(false);
        // The room answered the create/join: the dock buttons are free again.
        setBusy(false);
        quickPendingRef.current = false;
        // Only a new room or phase clears the message (not each tick of the clock).
        const shown = `${r.code}:${r.phase}`;
        if (shown !== shownRef.current) setMsg(null);
        shownRef.current = shown;
        // After match ends, server puts everyone back in lobby
        if (r.phase === "lobby") setFlying(false);
      }),
      client.on("start", () => {
        medalWatchRef.current = new MedalWatch(apiTokenRef.current);
        setResult(null);
        setReward(null);
        setNoRewardFor(null);
        setFlying(true);
        setMsg(null);
      }),
      client.on("end", (r) => {
        setResult(r);
      }),
      // The game server reports the match to the economy and tells us what it paid.
      client.on("reward", (r) => {
        setReward(r);
        // A partida já está gravada: confere se saiu medalha.
        void medalWatchRef.current?.refresh([200, 2000]);
        onCreditsRef.current(r.balance);
        if (r.penalty > 0) {
          setMsg(`Partida abandonada: −${r.penalty} CR`);
        }
      }),
      client.on("rewardNone", (matchId) => setNoRewardFor(matchId)),
      client.on("reconnecting", (on) => setReconnecting(on)),
      client.on("resumed", (inRoom) => {
        if (inRoom) return;
        setRoom(null);
        setFlying(false);
        setResult(null);
        setMsg("A conexão caiu e a vaga na partida expirou.");
      }),
      client.on("error", (code, m) => {
        const errorMessages: Record<string, string> = {
          version: "Versão desatualizada. Recarregue a página.",
          auth: "Falha na autenticação.",
          room_not_found: "Sala não encontrada.",
          room_full: "Sala cheia.",
          loadout: "Jato ou armas inválidos. Verifique seu hangar.",
          not_in_room: "Você não está em uma sala.",
          bad_message: "Erro de comunicação com o servidor.",
          draining: "O servidor vai reiniciar em instantes. Tente de novo daqui a pouco.",
          not_host: "Só o dono da sala pode adicionar ou remover bots.",
        };
        setMsg(
          code === "bad_message" && quickPendingRef.current
            ? "Este servidor ainda não tem partida rápida. Crie uma sala ou entre com um código."
            : errorMessages[code] || `Erro: ${code}${m ? ` (${m})` : ""}`,
        );
        quickPendingRef.current = false;
        setBusy(false);
        setCreating(false);
        setJoining(false);
      }),
      client.on("close", (code, reason) => {
        if (code !== 1000) {
          setMsg(`Conexão perdida (${code}${reason ? `: ${reason}` : ""})`);
        }
        setLobbySession(null);
        setClient(null);
        setRoom(null);
        setFlying(false);
        setReconnecting(false);
        setBusy(false);
        setCreating(false);
        setJoining(false);
      }),
    ];
    // Messages that came before these handlers (a reconnection right after
    // welcome sends the room and the running match at once).
    if (client.room) setRoom({ ...client.room });
    if (client.match && (client.room?.phase === "countdown" || client.room?.phase === "playing")) {
      setFlying(true);
    }
    setReconnecting(client.reconnecting);
    // Back from the hangar: the quick room's clock may run again.
    if (client.room?.quick && client.room.phase === "lobby") client.setAway(false);
    return () => {
      for (const off of offs) off();
      // Leaving for the hangar (or anywhere): never sit "ready" while away.
      const me = client.room?.players.find((p) => p.id === client.selfId);
      if (client.room?.phase === "lobby" && me?.ready) client.setReady(false);
      if (client.room?.phase === "lobby" && client.room.quick) client.setAway(true);
    };
  }, [client]);

  // Connect to server
  const connect = async () => {
    setMsg("Conectando ao servidor...");
    setBusy(true);
    try {
      const c = await NetClient.connect(DEFAULT_SERVER_URL, {
        token: apiToken,
        callsign: callsign || progress.callsign,
        ...netLoadout,
      });
      setLobbySession(c);
      setClient(c);
      setMsg("Conectado! Jogue uma partida rápida, crie ou entre em uma sala.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Falha ao conectar");
    } finally {
      setBusy(false);
    }
  };

  // Create room
  const handleCreate = (teamSize: 2 | 4) => {
    if (!client || busy) return;
    setCreating(true);
    setBusy(true);
    setMsg("Criando sala...");
    client.create(teamSize, openRoom);
  };

  // Quick match: any open room, or a new one
  const handleQuick = () => {
    if (!client || busy) return;
    quickPendingRef.current = true;
    setBusy(true);
    setMsg("Procurando partida...");
    client.quick();
  };

  // Join room
  const handleJoin = () => {
    if (!client || !joinCode.trim() || busy) return;
    setJoining(true);
    setBusy(true);
    setMsg(`Entrando na sala ${joinCode}...`);
    client.join(joinCode.trim().toUpperCase());
  };

  // Toggle ready
  const handleReady = () => {
    if (!client || !room) return;
    const me = room.players.find((p) => p.id === client.selfId);
    if (!me) return;
    client.setReady(!me.ready);
  };

  // Change team
  const handleChangeTeam = (team: TeamId) => {
    if (!client || !room) return;
    client.setTeam(team);
  };

  // Bots (room host, lobby only)
  const handleAddBot = (team: TeamId) => {
    if (!client || !room) return;
    client.addBot(team, botSkill);
  };
  const handleRemoveBot = (id: string) => {
    if (!client || !room) return;
    client.removeBot(id);
  };

  // Leave room
  const handleLeave = () => {
    if (!client) return;
    client.leave();
    setRoom(null);
    setResult(null);
    setMsg("Sala deixada.");
  };

  // Render flight scene
  if (flying && client && room) {
    return (
      <>
        <FreeFlight
          settings={progress.settings}
          onSettingsChange={onSettingsChange}
          aircraft={progress.aircraft}
          callsign={progress.callsign}
          skinId={progress.skinId}
          aaWeaponId={loadout.aaWeaponId}
          agWeaponId={loadout.agWeaponId}
          gunAmmoId={loadout.gunAmmoId ?? ""}
          mapId={MapId.ARENA}
          net={client}
          netLabel={() =>
            `${room.code} · ${room.phase} · ${Math.round(client.rttMs)} ms`
          }
          onExitMenu={() => {
            // Abandoning counts as leaving the room (the team forfeits if it was alone).
            client.leave();
            setRoom(null);
            setResult(null);
            setFlying(false);
            setMsg("Você abandonou a partida.");
          }}
        />
        <VoiceHud voice={voice} state={voiceState} players={room.players} />
        {reconnecting && !result ? (
          <div className="match-hud__down net-reconnect" role="status">
            <p className="match-hud__down-title">CONEXÃO PERDIDA</p>
            <p>Reconectando… seu jato segue no último comando.</p>
          </div>
        ) : null}
        {result ? (
          <MatchResultModal
            result={result}
            selfId={client.selfId}
            reward={reward}
            noReward={noRewardFor === result.matchId}
            avatarOf={avatarOf}
            frameOf={frameOf}
            mode="flight"
          />
        ) : null}
      </>
    );
  }

  const me = room?.players.find((p) => p.id === client?.selfId);
  const teams = [0, 1].map(
    (tid) => room?.players.filter((p) => p.team === tid) ?? [],
  );
  const readyCount = room?.players.filter((p) => p.ready).length ?? 0;
  const totalSlots = room ? room.teamSize * 2 : 8;
  const quick = !!room?.quick;
  const canEditBots =
    !!room && !!client && !quick && room.hostId === client.selfId && room.phase === "lobby";
  const bothSides = teams.every((t) => t.some((p) => !p.bot));
  const quickStatus =
    room?.startsIn === undefined
      ? "Aguardando pilotos"
      : bothSides
        ? `Começa em ${room.startsIn}s`
        : `Procurando pilotos · bots em ${room.startsIn}s`;

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="TEAM VS TEAM"
        title="Lobby"
        roomChip={
          room
            ? `SALA · ${room.code}`
            : client
              ? "SALA · —"
              : "SALA · DESCONECTADO"
        }
        backLabel="← Pré"
        onBack={onBack ?? (() => onNavigate("menu"))}
        onNavigate={onNavigate}
      />

      <main className="lobby-stage">
        {!client ? (
          <section className="lobby-match glitch-el">
            <p className="lobby-match__mode">CONECTAR AO SERVIDOR</p>
            <h2 className="lobby-match__map">Multiplayer TvT</h2>
            <p className="lobby-match__rules">Arena · 2v2 ou 4v4</p>
            <div className="lobby-match__status">
              <span className="lobby-match__pulse" aria-hidden="true" />
              <span>Aguardando conexão</span>
            </div>
            <p className="lobby-match__note">
              Avião pago não altera combate — só identidade.
            </p>
          </section>
        ) : !room ? (
          <section className="lobby-match glitch-el">
            <p className="lobby-match__mode">JOGAR AGORA</p>
            <h2 className="lobby-match__map">Escolha o modo</h2>
            <button
              type="button"
              className="btn btn--primary lobby-quick"
              onClick={handleQuick}
              disabled={busy}
              data-sfx="confirm"
            >
              Partida rápida
            </button>
            <p className="lobby-quick__hint">Entra numa sala aberta. Sem código.</p>
            <p className="lobby-quick__or">ou monte a sua sala</p>
            <div
              style={{
                display: "flex",
                gap: "1rem",
                justifyContent: "center",
              }}
            >
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => handleCreate(2)}
                disabled={busy}
                data-sfx="confirm"
              >
                Criar 2v2
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => handleCreate(4)}
                disabled={busy}
                data-sfx="confirm"
              >
                Criar 4v4
              </button>
            </div>
            <label className="lobby-quick__open">
              <input
                type="checkbox"
                checked={openRoom}
                onChange={(e) => setOpenRoom(e.target.checked)}
              />
              <span>Aberta ao público (outros pilotos entram sem código)</span>
            </label>
            <div
              style={{
                display: "flex",
                gap: "0.5rem",
                justifyContent: "center",
                marginTop: "1rem",
                alignItems: "center",
              }}
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="CÓDIGO"
                maxLength={5}
                style={{
                  padding: "0.5rem 1rem",
                  fontSize: "1rem",
                  textTransform: "uppercase",
                  textAlign: "center",
                  width: "8rem",
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && joinCode.trim()) {
                    handleJoin();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleJoin}
                disabled={!joinCode.trim() || busy}
                data-sfx="select"
              >
                Entrar
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="lobby-match glitch-el" aria-label="Partida">
              <p className="lobby-match__mode">
                {quick ? "PARTIDA RÁPIDA" : room.public ? "TEAM VS TEAM · SALA ABERTA" : "TEAM VS TEAM"}
              </p>
              <h2 className="lobby-match__map">Arena</h2>
              <p className="lobby-match__rules">
                {room.teamSize}v{room.teamSize} · código:{" "}
                <strong>{room.code}</strong>
              </p>
              <div className="lobby-match__vs" aria-hidden="true">
                VS
              </div>
              <div className="lobby-match__status">
                <span className="lobby-match__pulse" aria-hidden="true" />
                <span data-lobby-status>
                  {room.phase === "countdown"
                    ? "Iniciando..."
                    : room.phase === "playing"
                      ? "Em jogo"
                      : quick
                        ? quickStatus
                        : `Aguardando prontos · ${readyCount} / ${totalSlots}`}
                </span>
              </div>
              <p className={`lobby-match__note${quick ? " lobby-quick__note" : ""}`}>
                {quick
                  ? "“Começar já” não espera o relógio. Partidas com bots rendem menos XP."
                  : "Avião pago não altera combate — só identidade."}
              </p>
              {canEditBots ? (
                <div className="lobby-bots" role="group" aria-label="Dificuldade dos bots">
                  <span className="lobby-bots__label">BOTS</span>
                  {(["easy", "normal", "hard"] as const).map((sk) => (
                    <button
                      key={sk}
                      type="button"
                      className={`btn btn--ghost lobby-bots__skill${botSkill === sk ? " is-on" : ""}`}
                      aria-pressed={botSkill === sk}
                      onClick={() => setBotSkill(sk)}
                      data-sfx="toggle"
                    >
                      {BOT_SKILL_LABEL[sk]}
                    </button>
                  ))}
                  <span className="lobby-bots__hint">
                    Partidas com bots rendem menos XP.
                  </span>
                </div>
              ) : null}
            </section>

            <div className="lobby-teams">
              {[0, 1].map((tid) => {
                const teamPlayers = teams[tid] ?? [];
                const teamName = tid === 0 ? "BLUE" : "RED";
                const canSwitch =
                  me && me.team !== tid && room.phase === "lobby";

                return (
                  <section
                    key={tid}
                    className={`lobby-team lobby-team--${tid === 0 ? "blue" : "red"} glitch-el`}
                    aria-label={`Time ${teamName}`}
                  >
                    <header className="lobby-team__head">
                      <h3 className="lobby-team__name">
                        {teamName}
                        {canSwitch ? (
                          <button
                            type="button"
                            className="btn btn--ghost"
                            style={{
                              marginLeft: "0.5rem",
                              fontSize: "0.75rem",
                              padding: "0.25rem 0.5rem",
                            }}
                            onClick={() => handleChangeTeam(tid as TeamId)}
                            data-sfx="select"
                          >
                            trocar
                          </button>
                        ) : null}
                      </h3>
                      <span className="lobby-team__count">
                        {teamPlayers.length} / {room.teamSize}
                      </span>
                    </header>
                    <ul className="lobby-slots">
                      {teamPlayers.map((p) => {
                        const isMe = p.id === client.selfId;
                        const pAvatar = avatarPublicPath(
                          isMe ? progress.avatarId : (p.avatarId ?? 0),
                        );
                        return (
                          <li
                            key={p.id}
                            className={`lobby-slot${isMe ? " is-you" : ""}${p.ready ? " is-ready" : ""}${isTalking(p.id) ? " is-talking" : ""}${p.bot && canEditBots ? " is-bot-editable" : ""}`}
                          >
                            <FramedAvatar className="lobby-slot__avatar" src={pAvatar} frame={frameOf(p.id)} />
                            <div className="lobby-slot__info">
                              <span className="lobby-slot__name">
                                {p.callsign.toUpperCase()}
                                {!quick && p.id === room.hostId ? " ★" : ""}
                                {isMe ? (
                                  <span className="lobby-slot__you"> VOCÊ</span>
                                ) : null}
                              </span>
                              <span className="lobby-slot__ac">
                                {aircraftLabel(p.aircraft as Aircraft)}
                              </span>
                            </div>
                            {p.bot ? (
                              <span className="lobby-slot__ready tag tag--bot">
                                BOT · {BOT_SKILL_LABEL[p.bot]}
                              </span>
                            ) : (
                              <span
                                className={`lobby-slot__ready tag ${
                                  p.ready ? "tag--ok" : "tag--warn"
                                }`}
                              >
                                {p.ready ? "READY" : "WAIT"}
                              </span>
                            )}
                            {p.bot && canEditBots ? (
                              <button
                                type="button"
                                className="btn btn--ghost lobby-slot__remove"
                                onClick={() => handleRemoveBot(p.id)}
                                aria-label={`Remover ${p.callsign}`}
                                title="Remover bot"
                                data-sfx="select"
                              >
                                ×
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                      {Array.from({
                        length: room.teamSize - teamPlayers.length,
                      }).map((_, i) => (
                        <li key={`empty-${i}`} className="lobby-slot is-open">
                          <div
                            className="lobby-slot__avatar lobby-slot__avatar--empty"
                            aria-hidden="true"
                          >
                            +
                          </div>
                          <div className="lobby-slot__info">
                            <span className="lobby-slot__name">OPEN SLOT</span>
                            <span className="lobby-slot__ac">
                              Aguardando piloto
                            </span>
                          </div>
                          {canEditBots ? (
                            <button
                              type="button"
                              className="btn btn--ghost lobby-slot__addbot"
                              onClick={() => handleAddBot(tid as TeamId)}
                              data-sfx="select"
                            >
                              + BOT
                            </button>
                          ) : (
                            <span className="lobby-slot__ready tag tag--dim">
                              —
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </>
        )}

        {result && client && !flying ? (
          <MatchResultModal
            result={result}
            selfId={client.selfId}
            reward={reward}
            noReward={noRewardFor === result.matchId}
            avatarOf={avatarOf}
            frameOf={frameOf}
            mode="lobby"
            onClose={closeResult}
          />
        ) : null}

        {msg ? (
          <p className="lobby-msg" role="status">
            {msg}
          </p>
        ) : null}
      </main>

      <footer className="lobby-dock">
        <div className="lobby-dock__meta">
          {client ? (
            <>
              <span className="tag">Ping {Math.round(client.rttMs)} ms</span>
              <button
                type="button"
                className={`btn btn--ghost lobby-voice${voiceState.teamOn ? " is-on" : ""}${voiceState.transmitting ? " is-tx" : ""}`}
                data-sfx="toggle"
                aria-pressed={voiceState.teamOn}
                onClick={() => void voice?.setTeamEnabled(!voiceState.teamOn)}
                title="Rádio com o seu time (push-to-talk)"
              >
                Rádio do time: {voiceState.teamOn ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                className={`btn btn--ghost lobby-voice${voiceState.proxOn ? " is-on" : ""}${voiceState.transmittingProx ? " is-tx" : ""}`}
                data-sfx="toggle"
                aria-pressed={voiceState.proxOn}
                onClick={() => void voice?.setProxEnabled(!voiceState.proxOn)}
                title="Falar com inimigos próximos em voo (push-to-talk)"
              >
                Voz de proximidade: {voiceState.proxOn ? "ON" : "OFF"}
              </button>
              {voiceState.teamOn || voiceState.proxOn ? (
                <span className="meta">
                  {[
                    voiceState.teamOn ? `${PTT_TEAM_LABEL} = time` : "",
                    voiceState.proxOn ? `${PTT_PROX_LABEL} = inimigos perto` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
              {voiceState.micError ? (
                <span className="tag tag--warn">{voiceState.micError}</span>
              ) : null}
              <span className="meta">{DEFAULT_SERVER_URL}</span>
            </>
          ) : (
            <span className="meta">Desconectado</span>
          )}
        </div>
        <div className="lobby-dock__cta">
          {!client ? (
            <>
              <button
                type="button"
                className="btn btn--ghost"
                data-sfx="select"
                onClick={onBack ?? (() => onNavigate("menu"))}
              >
                Voltar
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                data-sfx="confirm"
                onClick={connect}
              >
                Conectar
              </button>
            </>
          ) : !room ? (
            <button
              type="button"
              className="btn btn--ghost"
              data-sfx="select"
              onClick={() => {
                closeLobbySession();
                setClient(null);
              }}
            >
              Desconectar
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn--ghost"
                data-sfx="select"
                onClick={handleLeave}
              >
                Sair
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                data-sfx="select"
                disabled={room.phase !== "lobby"}
                title="Trocar jato ou armas sem sair da sala"
                onClick={() => onNavigate("hangar")}
              >
                Loadout
              </button>
              <button
                type="button"
                className={`btn btn--primary lobby-dock__ready${
                  me?.ready ? " is-ready" : ""
                }`}
                aria-pressed={me?.ready}
                disabled={busy || room.phase !== "lobby"}
                data-sfx="confirm"
                onClick={handleReady}
              >
                {quick ? "Começar já" : "Pronto"}
              </button>
            </>
          )}
        </div>
      </footer>
    </>
  );
}
