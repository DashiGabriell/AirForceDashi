import { useCallback, useEffect, useState } from "react";
import { opsApi, opsErrorText, type AdminOverview, type AdminState, type AuditEntry } from "./api";
import { Empty, PageHead, Panel, compact, fmt, relTime } from "./ui";

/** Nomes legíveis dos motivos de movimentação de carteira. */
export const REASON_LABEL: Record<string, string> = {
  match: "Partidas",
  match_reward: "Partidas",
  server_match: "Partidas (servidor)",
  first_win: "1ª vitória do dia",
  daily_login: "Prêmio de login",
  operation: "Missões",
  operation_claim: "Missões",
  event_mission: "Missões de evento",
  mail: "Correio",
  shop_purchase: "Loja (cosméticos)",
  credits_to_xp: "Créditos convertidos em XP",
  shop_rotation: "Ofertas do dia",
  premium_purchase: "Loja premium",
  aircraft_unlock: "Aeronaves",
  battle_pass: "Passe (recompensas)",
  battle_pass_dc: "Passe (compra)",
  stub_dc_purchase: "Compra de DC",
  tvt_abandon: "Abandono TvT",
  starter_pack: "Pacote inicial",
};

const RANGES = [7, 14, 30] as const;

interface Bar {
  key: string;
  label: string;
  value: number;
}

/** Colunas de uma série só (o título do painel diz o que é). */
function Columns({ bars, unit }: { bars: Bar[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 190;
  const padL = 44;
  const padB = 24;
  const padT = 10;
  const max = Math.max(1, ...bars.map((b) => b.value));
  // Topo "redondo" para os ticks.
  const mag = 10 ** Math.floor(Math.log10(max));
  const rounded = Math.ceil(max / mag) * mag;
  // Ticks inteiros em escalas pequenas (0 · 2 · 4 em vez de 0 · 1,5 · 3).
  const top = rounded < 10 && rounded % 2 ? rounded + 1 : rounded;
  const ticks = [0, top / 2, top];
  const plotW = W - padL;
  const plotH = H - padB - padT;
  const slot = plotW / Math.max(1, bars.length);
  const bw = Math.min(24, slot * 0.62);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const every = Math.ceil(bars.length / 8);

  return (
    <div className="ops-chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gráfico: ${unit} por dia`}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="ops-chart__grid" x1={padL} x2={W} y1={y(t)} y2={y(t)} />
            <text className="ops-chart__axis" x={padL - 8} y={y(t) + 3} textAnchor="end">
              {compact(t)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const cx = padL + slot * i + slot / 2;
          const h = Math.max(0, y(0) - y(b.value));
          const r = Math.min(4, h, bw / 2);
          const x0 = cx - bw / 2;
          const y0 = y(0) - h;
          // Ponta arredondada (4px), base reta.
          const d =
            h <= 0
              ? ""
              : `M${x0},${y(0)} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${y(0)} Z`;
          return (
            <g key={b.key} className={`ops-chart__col${hover === i ? " is-on" : ""}`}>
              <rect
                className="ops-chart__hit"
                x={padL + slot * i}
                y={padT}
                width={slot}
                height={plotH + padB}
                onMouseEnter={() => setHover(i)}
              />
              {d ? <path className="ops-chart__bar" d={d} pointerEvents="none" /> : null}
              {i % every === 0 || i === bars.length - 1 ? (
                <text className="ops-chart__axis" x={cx} y={H - 6} textAnchor="middle">
                  {b.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hover !== null && bars[hover] ? (
        <div
          className="ops-chart__tip"
          style={{
            left: `${((padL + slot * hover + slot / 2) / W) * 100}%`,
            top: `${(y(bars[hover].value) / H) * 100}%`,
          }}
        >
          <span>{bars[hover].key}</span>
          <b>
            {fmt(bars[hover].value)} {unit}
          </b>
        </div>
      ) : null}
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  icon,
  delay,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  icon?: string;
  delay: number;
}) {
  return (
    <div className="ops-kpi" style={{ animationDelay: `${delay}ms` }}>
      <span className="ops-kpi__label">{label}</span>
      <div className="ops-kpi__value">
        {icon ? <img src={icon} alt="" /> : null}
        {value}
      </div>
      {hint ? <div className="ops-kpi__hint">{hint}</div> : null}
    </div>
  );
}

const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export function Overview({ state, onGo }: { state: AdminState; onGo: (page: "audit") => void }) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(14);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const [o, a] = await Promise.all([opsApi.overview(days), opsApi.audit(6)]);
      setData(o);
      setAudit(a.entries);
    } catch (e) {
      setErr(opsErrorText(e));
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const live = {
    events: state.rows.events.filter(
      (e) => e.active !== false && Date.parse(String(e.starts_at)) <= Date.now() && Date.now() < Date.parse(String(e.ends_at)),
    ).length,
    offers: state.rows.shop_offers.filter(
      (o) => o.active !== false && Date.parse(String(o.starts_at)) <= Date.now() && Date.now() < Date.parse(String(o.ends_at)),
    ).length,
    missions: state.rows.mission_pool.filter((m) => m.active !== false).length,
  };
  const itemName = (id: string) =>
    state.rewardItems.find((i) => i.id === id)?.name ??
    (id === "emb_pioneer" ? "Emblema Pioneiro" : id.startsWith("seal_") ? `Selo da semana ${id.slice(5)}` : id);

  return (
    <>
      <PageHead
        kicker="Operações · visão geral"
        title="Telemetria"
        sub="Jogadores, economia e o que está no ar agora. Números do banco de produção."
        actions={
          <div className="ops-tabs" style={{ margin: 0, borderBottom: 0 }}>
            {RANGES.map((r) => (
              <button key={r} type="button" className={`ops-tab${days === r ? " is-on" : ""}`} onClick={() => setDays(r)}>
                {r} dias
              </button>
            ))}
          </div>
        }
      />

      {state.rejected.length ? (
        <p className="ops-note ops-note--warn">
          {state.rejected.length} linha(s) no banco estão inválidas e o jogo está ignorando:{" "}
          {state.rejected.slice(0, 6).join(", ")}
          {state.rejected.length > 6 ? "…" : ""}
        </p>
      ) : null}
      {err ? <p className="ops-note ops-note--warn">{err}</p> : null}

      {!data ? (
        <Panel>
          <div className="ops-spin" aria-label="Carregando" />
        </Panel>
      ) : (
        <div className="ops-grid">
          <div className="ops-grid ops-grid--kpi">
            <Kpi label="Jogadores" value={fmt(data.players.total)} hint={<><b>{fmt(data.players.registered)}</b> com conta registrada</>} delay={0} />
            <Kpi label="Ativos 24h" value={fmt(data.players.active24h)} hint={<><b>{fmt(data.players.active7d)}</b> nos últimos 7 dias</>} delay={40} />
            <Kpi label="Novos 24h" value={fmt(data.players.new24h)} hint={<><b>{fmt(data.players.new7d)}</b> nos últimos 7 dias</>} delay={80} />
            <Kpi label="Dashi Coins em carteiras" value={compact(data.economy.dashiCoins)} icon="/ui/currency/icon_dc.png" delay={120} />
            <Kpi
              label="DC gastas no período"
              value={compact(data.series.reduce((s, d) => s + d.dcSpent, 0))}
              icon="/ui/currency/icon_dc.png"
              hint={<>últimos <b>{data.days}</b> dias</>}
              delay={160}
            />
            <Kpi
              label="No ar agora"
              value={`${live.events} · ${live.offers}`}
              hint={<>eventos · ofertas agendadas · <b>{live.missions}</b> missões no sorteio</>}
              delay={200}
            />
          </div>

          <div className="ops-grid ops-grid--2">
            <Panel title="Jogadores ativos por dia" meta="com movimentação na carteira" delay={80}>
              <Columns bars={data.series.map((d) => ({ key: d.day, label: dayLabel(d.day), value: d.activePlayers }))} unit="ativos" />
            </Panel>
            <Panel title="Novos jogadores por dia" meta="contas criadas" delay={120}>
              <Columns bars={data.series.map((d) => ({ key: d.day, label: dayLabel(d.day), value: d.newPlayers }))} unit="novos" />
            </Panel>
            <Panel title="Dashi Coins gastas por dia" meta="loja, ofertas e passe" delay={160}>
              <Columns bars={data.series.map((d) => ({ key: d.day, label: dayLabel(d.day), value: d.dcSpent }))} unit="DC" />
            </Panel>
            <Panel title="Movimentações por dia" meta="partidas, missões, compras e prêmios" delay={200}>
              <Columns bars={data.series.map((d) => ({ key: d.day, label: dayLabel(d.day), value: d.transactions }))} unit="mov." />
            </Panel>
          </div>

          <div className="ops-grid ops-grid--2">
            <Panel title="Para onde vai a economia" meta={`últimos ${data.days} dias`} delay={120}>
              {data.reasons.length === 0 ? (
                <Empty title="Sem movimentação">Nenhuma transação no período.</Empty>
              ) : (
                <div className="ops-table-wrap">
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Origem</th>
                        <th className="num">Vezes</th>
                        <th className="num">DC entrou</th>
                        <th className="num">DC saiu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.reasons.slice(0, 12).map((r) => (
                        <tr key={r.reason}>
                          <td>
                            <span className="ops-cell-title">{REASON_LABEL[r.reason] ?? r.reason}</span>
                            <span className="ops-cell-id">{r.reason}</span>
                          </td>
                          <td className="num">{fmt(r.count)}</td>
                          <td className="num">{r.dcIn ? fmt(r.dcIn) : "—"}</td>
                          <td className="num">{r.dcOut ? fmt(r.dcOut) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <div className="ops-grid">
              <Panel title="Itens mais obtidos" meta={`últimos ${data.days} dias`} delay={160}>
                {data.topItems.length === 0 ? (
                  <Empty title="Nenhum item">Ninguém obteve cosméticos no período.</Empty>
                ) : (
                  <table className="ops-table">
                    <tbody>
                      {data.topItems.map((i, n) => (
                        <tr key={i.itemId}>
                          <td style={{ width: 28, color: "var(--c-grey-dim)" }}>{n + 1}</td>
                          <td>
                            <span className="ops-cell-title">{itemName(i.itemId)}</span>
                          </td>
                          <td className="num">{fmt(i.count)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
              <Panel
                title="Últimas alterações"
                meta={
                  <button type="button" className="ops-link" onClick={() => onGo("audit")}>
                    Ver tudo ›
                  </button>
                }
                delay={200}
              >
                {!audit || audit.length === 0 ? (
                  <Empty title="Nada ainda">As alterações feitas aqui aparecem nesta lista.</Empty>
                ) : (
                  <ul className="ops-feed">
                    {audit.map((a) => (
                      <li key={a.id}>
                        <span className={`ops-feed__dot ops-feed__dot--${a.action}`} aria-hidden />
                        <span className="ops-feed__text">
                          {a.summary}
                          <span className="ops-feed__by">{a.adminCallsign || a.adminId}</span>
                        </span>
                        <span className="ops-feed__when">{relTime(a.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
