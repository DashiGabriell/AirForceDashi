import { useEffect, useRef, useState } from "react";
import { MapId, type PlayerSettings } from "@afd/game-core";
import type { RoomState } from "@afd/net-protocol";
import type { Aircraft } from "@afd/shared-types";
import { FreeFlight } from "./FreeFlight";
import { DEFAULT_SERVER_URL, NetClient } from "./net/NetClient";

/**
 * Bare multiplayer test bench, opened with `?mp` in the URL (Fase 2).
 * The real lobby replaces this in Fase 4 (docs/multiplayer-tvt-v1.md).
 */
interface Props {
  apiToken: string | null;
  callsign: string;
  aircraft: Aircraft;
  skinId: string;
  aaWeaponId: string;
  agWeaponId: string;
  settings: PlayerSettings;
  onSettingsChange: (partial: Partial<PlayerSettings>) => void;
  onExit: () => void;
}

export function NetTest(props: Props) {
  const params = new URLSearchParams(location.search);
  const [url, setUrl] = useState(params.get("mp") || DEFAULT_SERVER_URL);
  const [code, setCode] = useState(params.get("room") ?? "");
  const [client, setClient] = useState<NetClient | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [flying, setFlying] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const clientRef = useRef<NetClient | null>(null);

  useEffect(() => () => clientRef.current?.close(), []);

  const connect = async () => {
    setMsg("Conectando…");
    try {
      const c = await NetClient.connect(url, {
        token: props.apiToken,
        callsign: props.callsign,
        aircraft: props.aircraft,
        skinId: props.skinId,
        aaWeaponId: props.aaWeaponId,
        agWeaponId: props.agWeaponId,
      });
      clientRef.current = c;
      c.on("room", (r) => setRoom({ ...r }));
      c.on("start", () => setFlying(true));
      c.on("error", (code, m) => setMsg(`Erro: ${code}${m ? ` (${m})` : ""}`));
      c.on("close", (code) => {
        setMsg(`Desconectado (${code})`);
        setClient(null);
        setRoom(null);
        setFlying(false);
      });
      setClient(c);
      setMsg(`Conectado como ${c.selfId}`);
      if (code) c.join(code);
    } catch (e) {
      setMsg(String(e instanceof Error ? e.message : e));
    }
  };

  if (flying && client) {
    return (
      <FreeFlight
        settings={props.settings}
        onSettingsChange={props.onSettingsChange}
        aircraft={props.aircraft}
        callsign={props.callsign}
        skinId={props.skinId}
        aaWeaponId={props.aaWeaponId}
        agWeaponId={props.agWeaponId}
        mapId={MapId.ARENA}
        net={client}
        netLabel={() =>
          `${client.room?.code ?? "?"} · ${client.room?.phase ?? "?"} · rtt ${Math.round(client.rttMs)} ms`
        }
        onExitMenu={() => {
          client.leave();
          setFlying(false);
        }}
      />
    );
  }

  const me = room?.players.find((p) => p.id === client?.selfId);
  return (
    <div className="net-test">
      <h1>Multiplayer · teste</h1>
      {!client ? (
        <div className="net-test__row">
          <input value={url} onChange={(e) => setUrl(e.target.value)} size={36} />
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="código (opcional)"
            size={10}
          />
          <button type="button" onClick={connect}>
            Conectar
          </button>
        </div>
      ) : !room ? (
        <div className="net-test__row">
          <button type="button" onClick={() => client.create(2)}>
            Criar sala 2v2
          </button>
          <button type="button" onClick={() => client.create(4)}>
            Criar sala 4v4
          </button>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="código"
            size={10}
          />
          <button type="button" onClick={() => client.join(code)} disabled={!code}>
            Entrar
          </button>
        </div>
      ) : (
        <div>
          <p>
            Sala <b className="net-test__code">{room.code}</b> · {room.teamSize}v{room.teamSize} ·{" "}
            {room.phase}
          </p>
          <div className="net-test__teams">
            {[0, 1].map((team) => (
              <ul key={team}>
                <li>
                  <b>Time {team === 0 ? "A" : "B"}</b>{" "}
                  {me && me.team !== team ? (
                    <button type="button" onClick={() => client.setTeam(team as 0 | 1)}>
                      trocar
                    </button>
                  ) : null}
                </li>
                {room.players
                  .filter((p) => p.team === team)
                  .map((p) => (
                    <li key={p.id}>
                      {p.callsign} {p.id === room.hostId ? "★" : ""} {p.ready ? "✔ pronto" : "…"}
                    </li>
                  ))}
              </ul>
            ))}
          </div>
          <div className="net-test__row">
            <button type="button" onClick={() => client.setReady(!me?.ready)}>
              {me?.ready ? "Cancelar pronto" : "Pronto"}
            </button>
            <button type="button" onClick={() => client.leave()}>
              Sair da sala
            </button>
          </div>
        </div>
      )}
      {msg ? <p className="net-test__msg">{msg}</p> : null}
      <p className="net-test__msg">
        <button type="button" onClick={props.onExit}>
          Voltar ao jogo
        </button>
      </p>
    </div>
  );
}
