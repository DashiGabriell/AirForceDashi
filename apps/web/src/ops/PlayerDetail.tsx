import { AIRCRAFT_CATALOG, ITEM_CATALOG } from "@afd/economy";
import { useEffect, useState, type ReactNode } from "react";
import { opsApi, opsErrorText, type AdminPlayerDetail } from "./api";
import { Empty, METRIC_LABEL, MODE_LABEL, PageHead, Panel, fmt, fmtDate, fmtDateTime, relTime } from "./ui";

const AIRCRAFT_NAME = Object.fromEntries(AIRCRAFT_CATALOG.map((a) => [a.id, a.name]));
const ITEM_NAME = Object.fromEntries(ITEM_CATALOG.map((i) => [i.id, i.name]));

function aircraftName(id: string): string {
  return AIRCRAFT_NAME[id] ?? id.toUpperCase();
}

function itemName(id: string): string {
  return ITEM_NAME[id] ?? id;
}

function Kv({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ops-kv">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function BoolPill({ on, yes = "Sim", no = "Não" }: { on: boolean; yes?: string; no?: string }) {
  return <span className={`ops-pill ops-pill--${on ? "live" : "off"}`}>{on ? yes : no}</span>;
}

function SettingValue({ v }: { v: string | number | boolean }) {
  if (typeof v === "boolean") return <BoolPill on={v} />;
  return <>{String(v)}</>;
}

export function PlayerDetail({
  playerId,
  onBack,
  onMail,
}: {
  playerId: string;
  onBack: () => void;
  onMail: (p: { playerId: string; callsign: string }) => void;
}) {
  const [data, setData] = useState<AdminPlayerDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recErr, setRecErr] = useState<string | null>(null);

  const toggleRecorder = () => {
    if (!data) return;
    setSaving(true);
    setRecErr(null);
    opsApi
      .setRecorder(playerId, !data.account.canRecord)
      .then(({ allowed }) => setData((d) => (d ? { ...d, account: { ...d.account, canRecord: allowed } } : d)))
      .catch((e) => setRecErr(opsErrorText(e)))
      .finally(() => setSaving(false));
  };

  useEffect(() => {
    let cancel = false;
    setData(null);
    setErr(null);
    opsApi
      .player(playerId)
      .then((d) => {
        if (!cancel) setData(d);
      })
      .catch((e) => {
        if (!cancel) setErr(opsErrorText(e));
      });
    return () => {
      cancel = true;
    };
  }, [playerId]);

  if (err) {
    return (
      <>
        <PageHead
          kicker="Suporte · jogador"
          title="Piloto"
          sub={err}
          actions={
            <button type="button" className="ops-btn ops-btn--ghost" onClick={onBack}>
              ← Voltar à lista
            </button>
          }
        />
        <Empty title="Não foi possível abrir">{err}</Empty>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <PageHead kicker="Suporte · jogador" title="Carregando…" sub="Buscando a ficha do piloto." />
        <div className="ops-spin" aria-label="Carregando" />
      </>
    );
  }

  const { account, wallet, progression, aircraft, inventory, mastery, medals, operations, season, mail, unlocks, daily, challenges, settings, transactions } =
    data;
  const unlockedMedals = medals.filter((m) => m.unlocked);
  const equipped = inventory.filter((i) => i.equipped);
  const settingEntries = Object.entries(settings).sort(([a], [b]) => a.localeCompare(b));
  const challengeList = challenges.challenges;
  const activeChallenge = challenges.active;

  return (
    <>
      <PageHead
        kicker="Suporte · jogador"
        title={account.callsign.toUpperCase()}
        sub={`${account.registered ? "Conta registrada" : "Convidado"} · desde ${fmtDate(account.createdAt)} · nível ${progression.level}`}
        actions={
          <>
            <button type="button" className="ops-btn ops-btn--ghost" onClick={onBack}>
              ← Voltar
            </button>
            <button
              type="button"
              className="ops-btn ops-btn--ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(account.playerId).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                });
              }}
            >
              {copied ? "Id copiado ✓" : "Copiar id"}
            </button>
            <button type="button" className="ops-btn ops-btn--hot" onClick={() => onMail({ playerId: account.playerId, callsign: account.callsign })}>
              Enviar carta
            </button>
          </>
        }
      />

      <div className="ops-grid ops-grid--kpi" style={{ marginBottom: 16 }}>
        <div className="ops-kpi" style={{ animationDelay: "0ms" }}>
          <div className="ops-kpi__label">Nível</div>
          <div className="ops-kpi__value">{progression.level}</div>
          <div className="ops-kpi__hint">
            <b>{progression.rank}</b> · {fmt(progression.into)} / {fmt(progression.need)} XP
          </div>
        </div>
        <div className="ops-kpi" style={{ animationDelay: "40ms" }}>
          <div className="ops-kpi__label">Créditos</div>
          <div className="ops-kpi__value">{fmt(wallet.credits)}</div>
          <div className="ops-kpi__hint">atualizado {relTime(wallet.updatedAt)}</div>
        </div>
        <div className="ops-kpi" style={{ animationDelay: "80ms" }}>
          <div className="ops-kpi__label">Dashi Coin</div>
          <div className="ops-kpi__value">{fmt(wallet.dashiCoins)}</div>
          <div className="ops-kpi__hint">{fmt(progression.xp)} XP total</div>
        </div>
        <div className="ops-kpi" style={{ animationDelay: "120ms" }}>
          <div className="ops-kpi__label">Hangar</div>
          <div className="ops-kpi__value">{aircraft.length}</div>
          <div className="ops-kpi__hint">
            <b>{inventory.length}</b> itens · <b>{unlockedMedals.length}</b> medalhas
          </div>
        </div>
      </div>

      <div className="ops-grid ops-grid--2">
        <Panel title="Conta" meta={account.isAdmin ? "operador" : account.registered ? "registrada" : "convidado"}>
          <dl className="ops-kv-list">
            <Kv label="Indicativo">{account.callsign.toUpperCase()}</Kv>
            <Kv label="Id">
              <span className="ops-tag">{account.playerId}</span>
            </Kv>
            <Kv label="E-mail">{account.email ?? "—"}</Kv>
            <Kv label="Tipo">
              {account.registered ? <span className="ops-pill ops-pill--live">Registrada</span> : <span className="ops-pill ops-pill--off">Convidado</span>}
              {account.isAdmin ? (
                <>
                  {" "}
                  <span className="ops-pill ops-pill--soon">Admin</span>
                </>
              ) : null}
            </Kv>
            <Kv label="Avatar">{account.avatarId}</Kv>
            <Kv label="Criada em">{fmtDateTime(account.createdAt)}</Kv>
            <Kv label="CheckPoint liberado">nível {unlocks.checkpoint}</Kv>
            <Kv label="Gravação de partida">
              <button
                type="button"
                role="switch"
                aria-checked={account.canRecord}
                aria-label="Gravação de partida"
                className={`ops-chip${account.canRecord ? " is-on" : ""}`}
                disabled={saving}
                onClick={toggleRecorder}
              >
                {account.canRecord ? "● Liberada" : "Bloqueada"}
              </button>
              {recErr ? <p className="ops-note ops-note--warn">{recErr}</p> : null}
            </Kv>
          </dl>
        </Panel>

        <Panel title="Temporada" meta={season ? season.seasonName : "nenhuma"}>
          {!season ? (
            <Empty title="Sem temporada">Este piloto ainda não entrou numa temporada ativa.</Empty>
          ) : (
            <dl className="ops-kv-list">
              <Kv label="Temporada">
                {season.seasonName} <span className="ops-tag">{season.seasonId}</span>
              </Kv>
              <Kv label="Nível">
                {season.level} / {season.maxLevel}
              </Kv>
              <Kv label="XP">{fmt(season.xp)}</Kv>
              <Kv label="Passe">
                <BoolPill on={season.hasPremium} yes="Premium" no="Gratuito" />
              </Kv>
              <Kv label="Pack inicial">
                <BoolPill on={season.starterPackOwned} yes="Comprado" no="Não" />
              </Kv>
              <Kv label="Resgates free">{season.claimedFree.length ? season.claimedFree.join(", ") : "—"}</Kv>
              <Kv label="Resgates premium">{season.claimedPremium.length ? season.claimedPremium.join(", ") : "—"}</Kv>
              <Kv label="Janela">
                {fmtDate(season.startsAt)} → {fmtDate(season.endsAt)}
              </Kv>
            </dl>
          )}
        </Panel>

        <Panel title="Retorno diário" meta={daily.login.claimable ? "login disponível" : "login já resgatado"}>
          <dl className="ops-kv-list">
            <Kv label="Casa do ciclo">dia {daily.login.day + 1} / {daily.login.calendar.length}</Kv>
            <Kv label="Login de hoje">
              <BoolPill on={daily.login.claimedToday} yes="Resgatado" no="Pendente" />
            </Kv>
            <Kv label="1ª vitória">
              <BoolPill on={!daily.firstWin.available} yes="Já recebida" no="Disponível" />
            </Kv>
            <Kv label="Bônus 1ª vitória">
              {fmt(daily.firstWin.credits)} cr · {fmt(daily.firstWin.xp)} XP
            </Kv>
            <Kv label="Trocas de missão">{daily.swapsLeft} restantes hoje</Kv>
            <Kv label="Reseta em">{fmtDateTime(daily.resetsAt)}</Kv>
          </dl>
        </Panel>

        <Panel title="Correio" meta={`${mail.unread} não lidas · ${mail.claimable} resgatáveis`}>
          {mail.mail.length === 0 ? (
            <Empty title="Caixa vazia">Nenhuma carta na caixa deste piloto.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Carta</th>
                    <th>Estado</th>
                    <th>Quando</th>
                  </tr>
                </thead>
                <tbody>
                  {mail.mail.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <span className="ops-cell-title">{m.title}</span>
                        <span className="ops-cell-id">
                          {m.kind}
                          {m.rewards.length ? ` · ${m.rewards.map((r) => r.label ?? r.kind).join(", ")}` : ""}
                        </span>
                      </td>
                      <td>
                        {m.claimed ? (
                          <span className="ops-pill ops-pill--off">Resgatada</span>
                        ) : m.claimable ? (
                          <span className="ops-pill ops-pill--live">Resgatável</span>
                        ) : m.read ? (
                          <span className="ops-pill ops-pill--soon">Lida</span>
                        ) : (
                          <span className="ops-pill ops-pill--live">Nova</span>
                        )}
                      </td>
                      <td>{m.startsAt ? fmtDateTime(m.startsAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="ops-grid" style={{ marginTop: 16 }}>
        <Panel title="Hangar" meta={`${aircraft.length} aeronaves`}>
          {aircraft.length === 0 ? (
            <Empty title="Hangar vazio">Nenhuma aeronave desbloqueada.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Aeronave</th>
                    <th>Desde</th>
                  </tr>
                </thead>
                <tbody>
                  {aircraft.map((a) => (
                    <tr key={a.aircraftId}>
                      <td>
                        <span className="ops-cell-title">{aircraftName(a.aircraftId)}</span>
                        <span className="ops-cell-id">{a.aircraftId}</span>
                      </td>
                      <td>{fmtDateTime(a.unlockedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Maestria" meta={`${mastery.length} caças com XP`}>
          {mastery.length === 0 ? (
            <Empty title="Sem maestria">Ainda sem progresso de maestria.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Aeronave</th>
                    <th className="num">Nível</th>
                    <th className="num">XP</th>
                    <th>Próximo</th>
                  </tr>
                </thead>
                <tbody>
                  {mastery.map((m) => (
                    <tr key={m.aircraftId}>
                      <td>
                        <span className="ops-cell-title">{aircraftName(m.aircraftId)}</span>
                      </td>
                      <td className="num">{m.level}</td>
                      <td className="num">{fmt(m.xp)}</td>
                      <td>{m.nextReward ? m.nextReward.label : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Inventário" meta={equipped.length ? `${equipped.length} equipados` : `${inventory.length} itens`}>
          {inventory.length === 0 ? (
            <Empty title="Inventário vazio">Nenhum cosmético ou item.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Estado</th>
                    <th>Desde</th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.map((i) => (
                    <tr key={`${i.itemId}-${i.acquiredAt}`}>
                      <td>
                        <span className="ops-cell-title">{itemName(i.itemId)}</span>
                        <span className="ops-cell-id">{i.itemId}</span>
                      </td>
                      <td>{i.equipped ? <span className="ops-pill ops-pill--live">Equipado</span> : <span className="ops-pill ops-pill--off">Guardado</span>}</td>
                      <td>{fmtDateTime(i.acquiredAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Medalhas" meta={`${unlockedMedals.length} / ${medals.length}`}>
          {unlockedMedals.length === 0 ? (
            <Empty title="Nenhuma medalha">Ainda sem medalhas desbloqueadas.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Medalha</th>
                    <th>Quando</th>
                  </tr>
                </thead>
                <tbody>
                  {unlockedMedals.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <span className="ops-cell-title">{m.name}</span>
                        <span className="ops-cell-id">{m.id}</span>
                      </td>
                      <td>{m.unlockedAt ? fmtDateTime(m.unlockedAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Missões" meta={`${operations.filter((o) => o.claimable).length} resgatáveis`}>
          {operations.length === 0 ? (
            <Empty title="Sem missões">Nenhuma missão no quadro atual.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Missão</th>
                    <th>Progresso</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {operations.map((o) => (
                    <tr key={`${o.id}-${o.periodKey}`}>
                      <td>
                        <span className="ops-cell-title">{o.title}</span>
                        <span className="ops-cell-id">
                          {o.kind} · {METRIC_LABEL[o.metric] ?? o.metric}
                          {o.modes?.length ? ` · ${o.modes.map((m) => MODE_LABEL[m] ?? m).join(", ")}` : ""}
                        </span>
                      </td>
                      <td>
                        {o.progress}/{o.target}
                      </td>
                      <td>
                        {o.claimed ? (
                          <span className="ops-pill ops-pill--off">Resgatada</span>
                        ) : o.claimable ? (
                          <span className="ops-pill ops-pill--live">Pronta</span>
                        ) : o.complete ? (
                          <span className="ops-pill ops-pill--soon">Completa</span>
                        ) : (
                          <span className="ops-pill ops-pill--off">Em andamento</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          title="Desafios de aeronave"
          meta={
            activeChallenge
              ? `ativo: ${aircraftName(activeChallenge)} · troca inicial ${challenges.starterSwappable ? "ok" : "bloqueada"}`
              : `nenhum ativo · troca inicial ${challenges.starterSwappable ? "ok" : "bloqueada"}`
          }
        >
          {challengeList.length === 0 ? (
            <Empty title="Sem desafios">Nenhum desafio de aeronave neste perfil.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Desafio</th>
                    <th className="num">Progresso</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {challengeList.map((c) => (
                    <tr key={c.aircraftId}>
                      <td>
                        <span className="ops-cell-title">{c.title}</span>
                        <span className="ops-cell-id">
                          {aircraftName(c.aircraftId)} · {c.unit}
                        </span>
                      </td>
                      <td className="num">
                        {fmt(c.progress)}/{fmt(c.target)}
                      </td>
                      <td>
                        {c.owned ? (
                          <span className="ops-pill ops-pill--live">Desbloqueado</span>
                        ) : c.active ? (
                          <span className="ops-pill ops-pill--soon">Ativo</span>
                        ) : (
                          <span className="ops-pill ops-pill--off">Pausado</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Configurações" meta={`${settingEntries.length} chaves`}>
          {settingEntries.length === 0 ? (
            <Empty title="Padrão">Nenhuma configuração personalizada salva.</Empty>
          ) : (
            <dl className="ops-kv-list">
              {settingEntries.map(([k, v]) => (
                <Kv key={k} label={k}>
                  <SettingValue v={v} />
                </Kv>
              ))}
            </dl>
          )}
        </Panel>

        <Panel title="Extrato da carteira" meta={transactions.length ? `${transactions.length} mais recentes` : "vazio"}>
          {transactions.length === 0 ? (
            <Empty title="Sem movimentações">Ainda não há lançamentos nesta conta.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Motivo</th>
                    <th className="num">Créditos</th>
                    <th className="num">DC</th>
                    <th className="num">Saldo</th>
                    <th>Quando</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <span className="ops-cell-title">{t.reason}</span>
                        <span className="ops-cell-id">{t.refId}</span>
                      </td>
                      <td className="num">{t.deltaCredits ? (t.deltaCredits > 0 ? `+${fmt(t.deltaCredits)}` : fmt(t.deltaCredits)) : "—"}</td>
                      <td className="num">{t.deltaDashiCoins ? (t.deltaDashiCoins > 0 ? `+${fmt(t.deltaDashiCoins)}` : fmt(t.deltaDashiCoins)) : "—"}</td>
                      <td className="num">{fmt(t.balanceAfter)}</td>
                      <td title={fmtDateTime(t.createdAt)}>{relTime(t.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
