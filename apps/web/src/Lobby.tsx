import { useEffect, useMemo, useRef, useState } from "react";
import {
  aircraftLabel,
  avatarPublicPath,
  currentLoadout,
  MapId,
  type LocalProgress,
  type PlayerSettings,
} from "@afd/game-core";
import type { MatchResult, MatchReward, RoomState, TeamId } from "@afd/net-protocol";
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
  const onCreditsRef = useRef(onCredits);
  onCreditsRef.current = onCredits;
  const [client, setClient] = useState<NetClient | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [flying, setFlying] = useState(false);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [reward, setReward] = useState<MatchReward | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinCode, setJoinCode] = useState("");

  const loadout = currentLoadout(progress);
  // Voice lives as long as the connection (a hangar trip keeps it).
  const voice = useMemo(() => (client ? VoiceChat.for(client) : null), [client]);
  const voiceState = useVoice(voice);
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
  const netLoadout = {
    aircraft: progress.aircraft,
    skinId: progress.skinId,
    aaWeaponId: loadout.aaWeaponId,
    agWeaponId: loadout.agWeaponId,
    gunAmmoId: loadout.gunAmmoId ?? "",
    avatarId: progress.avatarId,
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
        setMsg(null);
        // After match ends, server puts everyone back in lobby
        if (r.phase === "lobby") setFlying(false);
      }),
      client.on("start", () => {
        setResult(null);
        setReward(null);
        setFlying(true);
        setMsg(null);
      }),
      client.on("end", (r) => {
        setResult(r);
      }),
      // The game server reports the match to the economy and tells us what it paid.
      client.on("reward", (r) => {
        setReward(r);
        onCreditsRef.current(r.balance);
        if (r.penalty > 0) {
          setMsg(`Partida abandonada: −${r.penalty} CR`);
        }
      }),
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
        };
        setMsg(errorMessages[code] || `Erro: ${code}${m ? ` (${m})` : ""}`);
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
    return () => {
      for (const off of offs) off();
      // Leaving for the hangar (or anywhere): never sit "ready" while away.
      const me = client.room?.players.find((p) => p.id === client.selfId);
      if (client.room?.phase === "lobby" && me?.ready) client.setReady(false);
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
      setMsg("Conectado! Crie ou entre em uma sala.");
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
    client.create(teamSize);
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
          <div
            className="match-hud__down"
            style={{ background: "rgba(4,10,18,0.95)", padding: "2rem" }}
          >
            <MatchResultView result={result} selfId={client.selfId} reward={reward} />
          </div>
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
        credits={credits}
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
            <p className="lobby-match__mode">CRIAR OU ENTRAR</p>
            <h2 className="lobby-match__map">Escolha o modo</h2>
            <div
              style={{
                display: "flex",
                gap: "1rem",
                justifyContent: "center",
                marginTop: "2rem",
              }}
            >
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => handleCreate(2)}
                disabled={busy}
                data-sfx="confirm"
              >
                Criar 2v2
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => handleCreate(4)}
                disabled={busy}
                data-sfx="confirm"
              >
                Criar 4v4
              </button>
            </div>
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
              <p className="lobby-match__mode">TEAM VS TEAM</p>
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
                      : `Aguardando prontos · ${readyCount} / ${totalSlots}`}
                </span>
              </div>
              <p className="lobby-match__note">
                Avião pago não altera combate — só identidade.
              </p>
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
                            className={`lobby-slot${isMe ? " is-you" : ""}${p.ready ? " is-ready" : ""}${isTalking(p.id) ? " is-talking" : ""}`}
                          >
                            <img
                              className="lobby-slot__avatar"
                              src={pAvatar}
                              alt=""
                            />
                            <div className="lobby-slot__info">
                              <span className="lobby-slot__name">
                                {p.callsign.toUpperCase()}
                                {p.id === room.hostId ? " ★" : ""}
                                {isMe ? (
                                  <span className="lobby-slot__you"> VOCÊ</span>
                                ) : null}
                              </span>
                              <span className="lobby-slot__ac">
                                {aircraftLabel(p.aircraft as Aircraft)}
                              </span>
                            </div>
                            <span
                              className={`lobby-slot__ready tag ${
                                p.ready ? "tag--ok" : "tag--warn"
                              }`}
                            >
                              {p.ready ? "READY" : "WAIT"}
                            </span>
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
                          <span className="lobby-slot__ready tag tag--dim">
                            —
                          </span>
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
          <section
            className="match-result match-result--lobby"
            role="dialog"
            aria-label="Resultado"
          >
            <MatchResultView result={result} selfId={client.selfId} reward={reward} lobby />
            <p style={{ textAlign: "center", marginTop: "1rem" }}>
              <button
                type="button"
                className="btn btn--ghost"
                data-sfx="select"
                onClick={() => setResult(null)}
              >
                Fechar
              </button>
            </p>
          </section>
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
                Pronto
              </button>
            </>
          )}
        </div>
      </footer>
    </>
  );
}

const REASON: Record<MatchResult["reason"], string> = {
  kills: "limite de abates",
  time: "tempo esgotado",
  forfeit: "time adversário saiu",
};

function MatchResultView({
  result,
  selfId,
  reward,
  lobby = false,
}: {
  result: MatchResult;
  selfId: string;
  /** What the economy paid; shown once it arrives for this match. */
  reward: MatchReward | null;
  /** Shown back in the lobby (last match), not over the frozen flight. */
  lobby?: boolean;
}) {
  const myTeam = result.players.find((p) => p.id === selfId)?.team;
  const title =
    result.winner === null
      ? "EMPATE"
      : result.winner === myTeam
        ? "VITÓRIA"
        : "DERROTA";

  const teamName = (t: number) => (t === 0 ? "BLUE" : "RED");

  return (
    <div style={{ textAlign: "center" }}>
      <h2 style={{ fontSize: "3rem", margin: "0 0 1rem 0" }}>{title}</h2>
      <p style={{ fontSize: "1.5rem", marginBottom: "2rem" }}>
        {teamName(0)} {result.score[0]} × {result.score[1]} {teamName(1)}
      </p>
      {reward && reward.matchId === result.matchId ? (
        <p className="match-result__reward" data-match-reward>
          {reward.penalty > 0
            ? `Abandono: −${reward.penalty} CR`
            : `+${reward.credits} CR · +${reward.xp} XP`}
        </p>
      ) : null}
      <p style={{ opacity: 0.7, marginBottom: "2rem" }}>
        {REASON[result.reason]} · {Math.floor(result.durationSec / 60)}:
        {String(result.durationSec % 60).padStart(2, "0")}
      </p>
      <table
        style={{
          margin: "0 auto",
          borderCollapse: "collapse",
          minWidth: "400px",
        }}
      >
        <thead>
          <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.2)" }}>
            <th style={{ padding: "0.5rem", textAlign: "left" }}>Piloto</th>
            <th style={{ padding: "0.5rem" }}>Time</th>
            <th style={{ padding: "0.5rem" }}>K</th>
            <th style={{ padding: "0.5rem" }}>D</th>
          </tr>
        </thead>
        <tbody>
          {[...result.players]
            .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
            .map((p) => (
              <tr
                key={p.id}
                style={{
                  opacity: p.id === selfId ? 1 : 0.8,
                  fontWeight: p.id === selfId ? "bold" : "normal",
                }}
              >
                <td style={{ padding: "0.5rem", textAlign: "left" }}>
                  {p.callsign}
                  {p.abandoned ? " (saiu)" : ""}
                </td>
                <td
                  style={{
                    padding: "0.5rem",
                    color: p.team === 0 ? "#4fc3f7" : "#f44336",
                  }}
                >
                  {teamName(p.team)}
                </td>
                <td style={{ padding: "0.5rem" }}>{p.kills}</td>
                <td style={{ padding: "0.5rem" }}>{p.deaths}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {lobby ? null : (
        <p style={{ marginTop: "2rem", opacity: 0.6 }}>
          Retornando ao lobby em instantes...
        </p>
      )}
    </div>
  );
}
