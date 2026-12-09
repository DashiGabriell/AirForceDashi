import { SEASON_LEVELS, SEASON_XP_PER_LEVEL, discountedPrice, seasonScheduleNotes } from "@afd/economy";
import { useEffect, useMemo, useState } from "react";
import { fetchShopRotation, type ShopRotation } from "../api/economyClient";
import {
  invalidField,
  opsApi,
  opsErrorText,
  type AdminPlayerRow,
  type AdminState,
  type AuditEntry,
  type Row,
  type SavedResult,
  type ToggleEntity,
} from "./api";
import {
  DateIn,
  Drawer,
  Empty,
  Field,
  FieldGroup,
  METRIC_LABEL,
  MODE_LABEL,
  ModesPicker,
  NumIn,
  PageHead,
  Panel,
  PhasePill,
  RewardsEditor,
  Select,
  Switch,
  TextIn,
  CloseIcon,
  cleanRewards,
  fmt,
  fmtDate,
  fmtDateTime,
  phaseOf,
  relTime,
  rewardText,
  toDrafts,
  type RewardDraft,
} from "./ui";

/** O que toda seção recebe do shell. */
export interface Ctx {
  state: AdminState;
  setState: (s: AdminState) => void;
  toast: (text: string, bad?: boolean) => void;
}

/** Salvar com erro por campo + aviso. */
function useSave(ctx: Ctx, onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  const run = async (fn: () => Promise<SavedResult>, ok: string) => {
    setSaving(true);
    setError(null);
    setBadField(null);
    try {
      const res = await fn();
      ctx.setState(res.state);
      ctx.toast(ok);
      onDone();
    } catch (e) {
      setError(opsErrorText(e));
      setBadField(invalidField(e));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, badField, run };
}

async function toggle(ctx: Ctx, entity: ToggleEntity, row: Row, label: string) {
  const next = row.active === false;
  try {
    const res = await opsApi.toggle(entity, String(row.id), next);
    ctx.setState(res.state);
    ctx.toast(`${label} ${next ? "ligado(a)" : "desligado(a)"}.`);
  } catch (e) {
    ctx.toast(opsErrorText(e), true);
  }
}

const isoIn = (days: number, hour = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

const numOr = (v: unknown, fallback = 0) => (v === "" || v == null ? fallback : Number(v));

/* ================================================================== */
/* MISSÕES                                                            */
/* ================================================================== */

function MissionEditor({ ctx, row, kind, onClose }: { ctx: Ctx; row: Row | null; kind: string; onClose: () => void }) {
  const isNew = !row;
  const [d, setD] = useState<Row>(
    row ?? {
      id: "",
      kind,
      title: "",
      metric: "matches",
      target: 3,
      reward_credits: 0,
      reward_xp: 200,
      weight: 10,
      modes: null,
      is_bonus: false,
      starts_at: null,
      ends_at: null,
      active: true,
    },
  );
  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const { saving, error, badField, run } = useSave(ctx, onClose);
  const bad = (f: string) => badField === f;

  return (
    <Drawer
      kicker={isNew ? "Nova missão" : "Editar missão"}
      title={isNew ? "Missão" : String(d.title || d.id)}
      onClose={onClose}
      saving={saving}
      error={error}
      onSave={() => void run(() => opsApi.saveMission(d), isNew ? "Missão criada." : "Missão salva.")}
    >
      <div className="ops-form">
        <Field label="Identificador" hint="Minúsculas, números, _ ou - (não muda depois)" bad={bad("id")}>
          <TextIn value={d.id} disabled={!isNew} placeholder="daily_drones" maxLength={48} onChange={(v) => set({ id: v.toLowerCase() })} />
        </Field>
        <Field label="Tipo" bad={bad("kind")}>
          <Select value={String(d.kind)} onChange={(v) => set({ kind: v })} options={[["daily", "Diária"], ["weekly", "Semanal"]]} />
        </Field>
        <Field label="Título (o que o jogador lê)" full bad={bad("title")}>
          <TextIn value={d.title} maxLength={80} placeholder="Destrua 10 drones" onChange={(v) => set({ title: v })} />
        </Field>
        <Field label="Métrica" bad={bad("metric")}>
          <Select
            value={String(d.metric)}
            onChange={(v) => set({ metric: v })}
            options={ctx.state.metrics.map((m) => [m, METRIC_LABEL[m] ?? m] as [string, string])}
          />
        </Field>
        <Field label="Meta" bad={bad("target")}>
          <NumIn value={d.target} min={1} onChange={(v) => set({ target: v })} />
        </Field>
        <Field label="XP" hint="Missões pagam só XP" bad={bad("reward_xp")}>
          <NumIn value={d.reward_xp} min={0} onChange={(v) => set({ reward_xp: v })} />
        </Field>
        <Field label="Peso no sorteio" hint="Chance relativa; 0 = nunca sorteada" bad={bad("weight")}>
          <NumIn value={d.weight} min={0} max={1000} onChange={(v) => set({ weight: v })} />
        </Field>
        <Field label="Bônus do período" hint="Entra sempre e exige as outras" bad={bad("is_bonus")}>
          <Switch on={!!d.is_bonus} onChange={(v) => set({ is_bonus: v })} label={d.is_bonus ? "É o bônus" : "Missão normal"} />
        </Field>
        <FieldGroup label="Conta só nos modos" bad={bad("modes")}>
          <ModesPicker value={d.modes} modes={ctx.state.modes} onChange={(v) => set({ modes: v })} />
        </FieldGroup>
        <div className="ops-form__section">Janela (opcional)</div>
        <Field label="Pode ser sorteada a partir de" bad={bad("starts_at")}>
          <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
        </Field>
        <Field label="Até" bad={bad("ends_at")}>
          <DateIn value={d.ends_at} onChange={(v) => set({ ends_at: v })} />
        </Field>
        <Field label="Situação">
          <Switch on={d.active !== false} onChange={(v) => set({ active: v })} label={d.active !== false ? "Ligada" : "Desligada"} />
        </Field>
      </div>
    </Drawer>
  );
}

export function Missions({ ctx }: { ctx: Ctx }) {
  const [kind, setKind] = useState<"daily" | "weekly">("daily");
  const [edit, setEdit] = useState<Row | null | "new">(null);
  const rows = ctx.state.rows.mission_pool
    .filter((m) => m.kind === kind)
    .sort((a, b) => Number(!!a.is_bonus) - Number(!!b.is_bonus) || String(a.id).localeCompare(String(b.id)));
  const live = rows.filter((m) => m.active !== false && !m.is_bonus && phaseOf(m) !== "ended" && phaseOf(m) !== "soon");
  const totalWeight = live.reduce((s, m) => s + Number(m.weight), 0);
  const settings = ctx.state.rows.liveops_settings[0];
  const slots = Number(kind === "daily" ? settings?.daily_slots ?? 3 : settings?.weekly_slots ?? 3);

  return (
    <>
      <PageHead
        kicker="Conteúdo · missões"
        title="Missões"
        sub="O pool de onde saem as missões de cada período. O sorteio é o mesmo para todos os jogadores."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setEdit("new")}>
            + Nova missão
          </button>
        }
      />
      <div className="ops-tabs">
        <button type="button" className={`ops-tab${kind === "daily" ? " is-on" : ""}`} onClick={() => setKind("daily")}>
          Diárias
        </button>
        <button type="button" className={`ops-tab${kind === "weekly" ? " is-on" : ""}`} onClick={() => setKind("weekly")}>
          Semanais
        </button>
      </div>
      <p className="ops-note">
        Sorteio: {slots} {kind === "daily" ? "missões por dia" : "missões por semana"} entre {live.length} disponíveis
        {live.length < slots ? " — menos missões do que vagas!" : ""}. A quantidade é ajustada em Retorno diário.
      </p>
      <Panel>
        {rows.length === 0 ? (
          <Empty title="Nenhuma missão">Crie a primeira missão deste tipo.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Missão</th>
                  <th>Objetivo</th>
                  <th className="num">Prêmio</th>
                  <th className="num">Chance</th>
                  <th>Modos</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => {
                  const phase = phaseOf(m);
                  const chance =
                    m.is_bonus || !live.includes(m) || totalWeight <= 0
                      ? null
                      : Math.min(100, (Number(m.weight) / totalWeight) * 100 * slots);
                  return (
                    <tr key={String(m.id)} className={m.active === false ? "is-off" : ""}>
                      <td>
                        <span className="ops-cell-title">{String(m.title)}</span>
                        <span className="ops-cell-id">{String(m.id)}</span>
                      </td>
                      <td>
                        {METRIC_LABEL[String(m.metric)] ?? String(m.metric)} · {fmt(Number(m.target))}
                      </td>
                      <td className="num">
                        {fmt(Number(m.reward_xp))} XP
                      </td>
                      <td className="num">{m.is_bonus ? <span className="ops-pill ops-pill--hot">Bônus</span> : chance === null ? "—" : `~${Math.round(chance)}%`}</td>
                      <td>
                        {Array.isArray(m.modes) && m.modes.length
                          ? (m.modes as string[]).map((x) => (
                              <span key={x} className="ops-tag">
                                {MODE_LABEL[x] ?? x}
                              </span>
                            ))
                          : <span className="ops-tag">Todos</span>}
                      </td>
                      <td>
                        <PhasePill phase={phase} label={phase === "always" ? "No sorteio" : undefined} />
                      </td>
                      <td className="actions">
                        <button type="button" className="ops-link" onClick={() => setEdit(m)}>
                          Editar
                        </button>
                        <button type="button" className="ops-link ops-link--danger" onClick={() => void toggle(ctx, "mission_pool", m, "Missão")}>
                          {m.active === false ? "Ligar" : "Desligar"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {edit ? (
        <MissionEditor ctx={ctx} row={edit === "new" ? null : edit} kind={kind} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

/* ================================================================== */
/* TEMPORADAS                                                         */
/* ================================================================== */

interface PassDraft {
  level: number | "";
  track: string;
  kind: string;
  amount?: number | "";
  item_id?: string;
  label: string;
}

function scheduleWarning(seasons: { id: string; startsAt: string; endsAt: string }[]): string | null {
  const notes = seasonScheduleNotes(seasons);
  if (!notes.length) return null;
  const parts: string[] = [];
  if (notes.some((n) => n.kind === "overlap")) {
    parts.push("Há janelas que se cruzam. Enquanto as duas estiverem abertas, vale a que começou antes.");
  }
  if (notes.some((n) => n.kind === "gap")) {
    parts.push("Há um intervalo sem temporada. Nesse intervalo o passe não ganha XP.");
  }
  return parts.join(" ");
}

function SeasonEditor({ ctx, row, onClose }: { ctx: Ctx; row: Row | null; onClose: () => void }) {
  const isNew = !row;
  const [d, setD] = useState<Row>(
    row ?? {
      id: "",
      name: "",
      starts_at: isoIn(1),
      ends_at: isoIn(57),
      levels: SEASON_LEVELS,
      xp_per_level: SEASON_XP_PER_LEVEL,
    },
  );
  const [rewards, setRewards] = useState<PassDraft[]>(() =>
    row
      ? ctx.state.rows.season_rewards
          .filter((r) => r.season_id === row.id)
          .sort((a, b) => Number(a.level) - Number(b.level) || String(a.track).localeCompare(String(b.track)))
          .map((r) => ({
            level: Number(r.level),
            track: String(r.track),
            kind: String(r.kind),
            ...(r.amount != null ? { amount: Number(r.amount) } : {}),
            ...(r.item_id ? { item_id: String(r.item_id) } : {}),
            label: String(r.label),
          }))
      : [],
  );
  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const setR = (i: number, patch: Partial<PassDraft>) => setRewards((l) => l.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const { saving, error, badField, run } = useSave(ctx, onClose);
  const bad = (f: string) => badField === f;
  const items = ctx.state.rewardItems;
  const curveLocked = row != null && Date.parse(String(row.starts_at)) <= Date.now();
  const warning = scheduleWarning([
    ...ctx.state.rows.seasons
      .filter((s) => s.id !== d.id)
      .map((s) => ({ id: String(s.id), startsAt: String(s.starts_at ?? ""), endsAt: String(s.ends_at ?? "") })),
    { id: String(d.id || "nova"), startsAt: String(d.starts_at ?? ""), endsAt: String(d.ends_at ?? "") },
  ]);

  const save = () =>
    run(
      () =>
        opsApi.saveSeason({
          ...d,
          rewards: rewards.map((r) => ({
            level: r.level,
            track: r.track,
            kind: r.kind,
            ...(r.kind === "cosmetic" ? { item_id: r.item_id ?? "" } : { amount: numOr(r.amount) }),
            label: r.label,
          })),
        }),
      isNew ? "Temporada criada." : "Temporada salva.",
    );

  return (
    <Drawer
      kicker={isNew ? "Nova temporada" : "Editar temporada"}
      title={isNew ? "Temporada" : String(d.name)}
      onClose={onClose}
      saving={saving}
      error={error}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Identificador" hint="Ex.: s2_tempestade (não muda depois)" bad={bad("id")}>
          <TextIn value={d.id} disabled={!isNew} maxLength={48} onChange={(v) => set({ id: v.toLowerCase() })} />
        </Field>
        <Field label="Nome" bad={bad("name")}>
          <TextIn value={d.name} maxLength={60} placeholder="Temporada 2 — Tempestade" onChange={(v) => set({ name: v })} />
        </Field>
        <Field label="Início" bad={bad("starts_at")}>
          <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
        </Field>
        <Field label="Fim" bad={bad("ends_at")}>
          <DateIn value={d.ends_at} onChange={(v) => set({ ends_at: v })} />
        </Field>
        {warning ? <p className="ops-note ops-note--warn">{warning}</p> : null}
        <Field
          label="Níveis do passe"
          bad={bad("levels")}
          {...(curveLocked ? { hint: "A temporada já começou. Níveis e XP por nível ficam travados." } : {})}
        >
          <NumIn value={d.levels} min={1} max={100} disabled={curveLocked} onChange={(v) => set({ levels: v })} />
        </Field>
        <Field label="XP por nível" bad={bad("xp_per_level")}>
          <NumIn value={d.xp_per_level} min={100} step={50} disabled={curveLocked} onChange={(v) => set({ xp_per_level: v })} />
        </Field>
        <div className="ops-form__section">Trilha de recompensas</div>
        <FieldGroup
          label={rewards.length ? `${rewards.length} recompensa(s)` : "Trilha automática"}
          hint="Sem linhas, o jogo gera a trilha padrão. Cosmético dessa trilha que não está no catálogo não entra no inventário. Com linhas, só elas valem."
          bad={bad("rewards")}
        >
          <div className="ops-rewards">
            {rewards.map((r, i) => (
              <div key={i} className="ops-reward ops-reward--pass">
                <input
                  className="ops-input"
                  type="number"
                  min={1}
                  aria-label="Nível"
                  value={r.level}
                  onChange={(e) => setR(i, { level: e.target.value === "" ? "" : Number(e.target.value) })}
                />
                <select className="ops-input" value={r.track} onChange={(e) => setR(i, { track: e.target.value })}>
                  <option value="free">Grátis</option>
                  <option value="premium">Premium</option>
                </select>
                <select
                  className="ops-input"
                  value={r.kind}
                  onChange={(e) =>
                    setR(i, e.target.value === "cosmetic" ? { kind: "cosmetic", item_id: items[0]?.id ?? "" } : { kind: e.target.value, amount: r.amount ?? 100 })
                  }
                >
                  <option value="dc">Dashi Coins</option>
                  <option value="cosmetic">Cosmético</option>
                </select>
                {r.kind === "cosmetic" ? (
                  <select className="ops-input" value={r.item_id ?? ""} onChange={(e) => setR(i, { item_id: e.target.value })}>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="ops-input"
                    type="number"
                    min={1}
                    aria-label="Quantidade"
                    value={r.amount ?? ""}
                    onChange={(e) => setR(i, { amount: e.target.value === "" ? "" : Number(e.target.value) })}
                  />
                )}
                <input className="ops-input" placeholder="Texto" maxLength={60} value={r.label} onChange={(e) => setR(i, { label: e.target.value })} />
                <button type="button" className="ops-rm" aria-label="Remover" onClick={() => setRewards((l) => l.filter((_, j) => j !== i))}>
                  <CloseIcon />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ops-btn ops-btn--ghost ops-btn--sm ops-rewards__add"
              onClick={() => {
                const last = rewards[rewards.length - 1];
                const level = last ? Math.min(Number(d.levels) || 1, Number(last.level || 0) + 1) : 1;
                const item = items[0];
                setRewards((l) => [
                  ...l,
                  item
                    ? { level, track: "free", kind: "cosmetic", item_id: item.id, label: item.name }
                    : { level, track: "free", kind: "dc", amount: 50, label: "50 Dashi Coins" },
                ]);
              }}
            >
              + Recompensa
            </button>
          </div>
        </FieldGroup>
      </div>
    </Drawer>
  );
}

export function Seasons({ ctx }: { ctx: Ctx }) {
  const [edit, setEdit] = useState<Row | null | "new">(null);
  const rows = [...ctx.state.rows.seasons].sort((a, b) => Date.parse(String(b.starts_at)) - Date.parse(String(a.starts_at)));
  const count = (id: unknown) => ctx.state.rows.season_rewards.filter((r) => r.season_id === id).length;
  const warning = scheduleWarning(
    rows.map((s) => ({ id: String(s.id), startsAt: String(s.starts_at ?? ""), endsAt: String(s.ends_at ?? "") })),
  );
  return (
    <>
      <PageHead
        kicker="Conteúdo · passe de batalha"
        title="Temporadas"
        sub="Vale a temporada cujo período inclui hoje. Fora da janela o passe continua visível, mas não ganha XP."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setEdit("new")}>
            + Nova temporada
          </button>
        }
      />
      {warning ? <p className="ops-note ops-note--warn">{warning}</p> : null}
      <Panel>
        {rows.length === 0 ? (
          <Empty title="Nenhuma temporada">O jogo usa a temporada padrão do código.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Temporada</th>
                  <th>Período</th>
                  <th className="num">Níveis</th>
                  <th className="num">XP/nível</th>
                  <th>Trilha</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={String(s.id)}>
                    <td>
                      <span className="ops-cell-title">{String(s.name)}</span>
                      <span className="ops-cell-id">{String(s.id)}</span>
                    </td>
                    <td>
                      {fmtDate(s.starts_at)} → {fmtDate(s.ends_at)}
                    </td>
                    <td className="num">{fmt(Number(s.levels))}</td>
                    <td className="num">{fmt(Number(s.xp_per_level))}</td>
                    <td>{count(s.id) ? `${count(s.id)} recompensas` : <span className="ops-tag">Automática</span>}</td>
                    <td>
                      <PhasePill phase={phaseOf(s)} />
                    </td>
                    <td className="actions">
                      <button type="button" className="ops-link" onClick={() => setEdit(s)}>
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {edit ? (
        <SeasonEditor ctx={ctx} row={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

/* ================================================================== */
/* EVENTOS                                                            */
/* ================================================================== */

interface EventMissionDraft {
  id: string;
  title: string;
  metric: string;
  target: number | "";
  reward_credits: number | "";
  reward_xp: number | "";
}

function EventEditor({ ctx, row, onClose }: { ctx: Ctx; row: Row | null; onClose: () => void }) {
  const isNew = !row;
  const [d, setD] = useState<Row>(
    row ?? {
      id: "",
      name: "",
      description: "",
      starts_at: isoIn(1),
      ends_at: isoIn(4),
      credits_mult: 1,
      xp_mult: 2,
      season_xp_mult: 1,
      modes: null,
      final_title: "",
      active: true,
    },
  );
  const [missions, setMissions] = useState<EventMissionDraft[]>(() =>
    row
      ? ctx.state.rows.event_missions
          .filter((m) => m.event_id === row.id)
          .sort((a, b) => Number(a.sort) - Number(b.sort))
          .map((m) => ({
            id: String(m.id),
            title: String(m.title),
            metric: String(m.metric),
            target: Number(m.target),
            reward_credits: Number(m.reward_credits),
            reward_xp: Number(m.reward_xp),
          }))
      : [],
  );
  const [finals, setFinals] = useState<RewardDraft[]>(() => toDrafts(row?.final_rewards));
  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const setM = (i: number, patch: Partial<EventMissionDraft>) => setMissions((l) => l.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const { saving, error, badField, run } = useSave(ctx, onClose);
  const bad = (f: string) => badField === f;

  const save = () =>
    run(
      () =>
        opsApi.saveEvent({
          ...d,
          final_rewards: cleanRewards(finals),
          missions: missions.map((m) => ({
            ...m,
            target: numOr(m.target),
            reward_credits: numOr(m.reward_credits),
            reward_xp: numOr(m.reward_xp),
          })),
        }),
      isNew ? "Evento criado." : "Evento salvo.",
    );

  return (
    <Drawer
      kicker={isNew ? "Novo evento" : "Editar evento"}
      title={isNew ? "Evento" : String(d.name)}
      onClose={onClose}
      saving={saving}
      error={error}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Identificador" hint="Ex.: drone_wknd_01 (não muda depois)" bad={bad("id")}>
          <TextIn value={d.id} disabled={!isNew} maxLength={48} onChange={(v) => set({ id: v.toLowerCase() })} />
        </Field>
        <Field label="Nome" bad={bad("name")}>
          <TextIn value={d.name} maxLength={60} placeholder="Caça-Drone de Fim de Semana" onChange={(v) => set({ name: v })} />
        </Field>
        <Field label="Descrição" full bad={bad("description")}>
          <TextIn area value={d.description} maxLength={500} onChange={(v) => set({ description: v })} />
        </Field>
        <Field label="Início" bad={bad("starts_at")}>
          <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
        </Field>
        <Field label="Fim" bad={bad("ends_at")}>
          <DateIn value={d.ends_at} onChange={(v) => set({ ends_at: v })} />
        </Field>
        <div className="ops-form__section">Multiplicadores (1x a 3x)</div>
        <Field label="XP" hint="Carreira e passe." bad={bad("xp_mult")}>
          <NumIn value={d.xp_mult} min={1} max={3} step={0.25} onChange={(v) => set({ xp_mult: v })} />
        </Field>
        <Field label="XP de temporada" hint="Só o passe. A carreira usa o multiplicador de XP." bad={bad("season_xp_mult")}>
          <NumIn value={d.season_xp_mult} min={1} max={3} step={0.25} onChange={(v) => set({ season_xp_mult: v })} />
        </Field>
        <Field label="Situação">
          <Switch on={d.active !== false} onChange={(v) => set({ active: v })} label={d.active !== false ? "Ligado" : "Desligado"} />
        </Field>
        <FieldGroup label="Vale nos modos" bad={bad("modes")}>
          <ModesPicker value={d.modes} modes={ctx.state.modes} onChange={(v) => set({ modes: v })} />
        </FieldGroup>
        <div className="ops-form__section">Missões do evento</div>
        <FieldGroup label={`${missions.length} missão(ões)`} hint="Contam só durante o evento. Resgatar todas libera o prêmio final." bad={bad("missions")}>
          <div className="ops-rewards">
            {missions.map((m, i) => (
              <div key={i}>
                <div className="ops-reward ops-reward--mission">
                  <input className="ops-input" placeholder="id_da_missao" maxLength={48} value={m.id} onChange={(e) => setM(i, { id: e.target.value.toLowerCase() })} />
                  <input className="ops-input" placeholder="Título" maxLength={80} value={m.title} onChange={(e) => setM(i, { title: e.target.value })} />
                  <select className="ops-input" value={m.metric} onChange={(e) => setM(i, { metric: e.target.value })}>
                    {ctx.state.metrics.map((x) => (
                      <option key={x} value={x}>
                        {METRIC_LABEL[x] ?? x}
                      </option>
                    ))}
                  </select>
                  <input
                    className="ops-input"
                    type="number"
                    min={1}
                    aria-label="Meta"
                    value={m.target}
                    onChange={(e) => setM(i, { target: e.target.value === "" ? "" : Number(e.target.value) })}
                  />
                  <button type="button" className="ops-rm" aria-label="Remover" onClick={() => setMissions((l) => l.filter((_, j) => j !== i))}>
                    <CloseIcon />
                  </button>
                </div>
                <div className="ops-reward ops-reward--mission-2">
                  <input
                    className="ops-input"
                    type="number"
                    min={0}
                    aria-label="XP"
                    placeholder="XP"
                    value={m.reward_xp}
                    onChange={(e) => setM(i, { reward_xp: e.target.value === "" ? "" : Number(e.target.value) })}
                  />
                  <span className="ops-field__hint" style={{ alignSelf: "center" }}>
                    XP ao resgatar · visual vai no prêmio final
                  </span>
                </div>
              </div>
            ))}
            {missions.length < 12 ? (
              <button
                type="button"
                className="ops-btn ops-btn--ghost ops-btn--sm ops-rewards__add"
                onClick={() =>
                  setMissions((l) => [
                    ...l,
                    {
                      id: `${String(d.id || "evt")}_${l.length + 1}`,
                      title: "",
                      metric: "kills",
                      target: 20,
                      reward_credits: 0,
                      reward_xp: 200,
                    },
                  ])
                }
              >
                + Missão
              </button>
            ) : null}
          </div>
        </FieldGroup>
        <div className="ops-form__section">Prêmio final</div>
        <Field label="Título da carta do prêmio" full bad={bad("final_title")}>
          <TextIn value={d.final_title} maxLength={80} placeholder="Você completou o evento!" onChange={(v) => set({ final_title: v })} />
        </Field>
        <FieldGroup label="Recompensas" hint="Chegam pela caixa de correio ao resgatar todas as missões." bad={bad("final_rewards")}>
          <RewardsEditor value={finals} onChange={setFinals} items={ctx.state.rewardItems} />
        </FieldGroup>
      </div>
    </Drawer>
  );
}

export function Events({ ctx }: { ctx: Ctx }) {
  const [edit, setEdit] = useState<Row | null | "new">(null);
  const rows = [...ctx.state.rows.events].sort((a, b) => Date.parse(String(b.starts_at)) - Date.parse(String(a.starts_at)));
  const missionsOf = (id: unknown) => ctx.state.rows.event_missions.filter((m) => m.event_id === id).length;
  const mult = (e: Row) =>
    [
      Number(e.xp_mult) > 1 ? `${Number(e.xp_mult)}x XP` : null,
      Number(e.season_xp_mult) > 1 ? `${Number(e.season_xp_mult)}x Temp.` : null,
    ].filter(Boolean);
  return (
    <>
      <PageHead
        kicker="Conteúdo · eventos"
        title="Eventos"
        sub="Janelas com multiplicadores e missões próprias. Eventos simultâneos não somam: vale o maior de cada multiplicador."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setEdit("new")}>
            + Novo evento
          </button>
        }
      />
      <Panel>
        {rows.length === 0 ? (
          <Empty title="Nenhum evento">Crie um evento para movimentar um fim de semana.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Evento</th>
                  <th>Período</th>
                  <th>Bônus</th>
                  <th>Modos</th>
                  <th className="num">Missões</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={String(e.id)} className={e.active === false ? "is-off" : ""}>
                    <td>
                      <span className="ops-cell-title">{String(e.name)}</span>
                      <span className="ops-cell-id">{String(e.id)}</span>
                    </td>
                    <td>
                      {fmtDateTime(e.starts_at)} → {fmtDateTime(e.ends_at)}
                    </td>
                    <td>
                      {mult(e).length ? mult(e).map((m) => (
                        <span key={m} className="ops-tag">
                          {m}
                        </span>
                      )) : "—"}
                    </td>
                    <td>
                      {Array.isArray(e.modes) && e.modes.length
                        ? (e.modes as string[]).map((x) => (
                            <span key={x} className="ops-tag">
                              {MODE_LABEL[x] ?? x}
                            </span>
                          ))
                        : <span className="ops-tag">Todos</span>}
                    </td>
                    <td className="num">{missionsOf(e.id)}</td>
                    <td>
                      <PhasePill phase={phaseOf(e)} />
                    </td>
                    <td className="actions">
                      <button type="button" className="ops-link" onClick={() => setEdit(e)}>
                        Editar
                      </button>
                      <button type="button" className="ops-link ops-link--danger" onClick={() => void toggle(ctx, "events", e, "Evento")}>
                        {e.active === false ? "Ligar" : "Desligar"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {edit ? <EventEditor ctx={ctx} row={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

/* ================================================================== */
/* LOJA                                                               */
/* ================================================================== */

const COIN = { cr: "/ui/currency/icon_cr.png", dc: "/ui/currency/icon_dc.png" } as const;

function Price({ base, pct, currency }: { base: number; pct: number; currency: "cr" | "dc" }) {
  return (
    <span className="ops-coin">
      <img src={COIN[currency]} alt={currency === "cr" ? "CR" : "DC"} />
      {fmt(discountedPrice(base, currency, pct))}
      <span className="ops-strike">{fmt(base)}</span>
    </span>
  );
}

function OfferEditor({ ctx, row, onClose }: { ctx: Ctx; row: Row | null; onClose: () => void }) {
  const isNew = !row;
  const items = ctx.state.items;
  const [d, setD] = useState<Row>(
    row ?? {
      id: "",
      item_id: items[0]?.id ?? "",
      discount_pct: 30,
      starts_at: isoIn(0, new Date().getHours() + 1),
      ends_at: isoIn(3),
      featured: false,
      active: true,
    },
  );
  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const { saving, error, badField, run } = useSave(ctx, onClose);
  const bad = (f: string) => badField === f;
  const item = items.find((i) => i.id === d.item_id);
  const { minDiscount, maxDiscount } = ctx.state.limits;

  return (
    <Drawer
      kicker={isNew ? "Nova oferta" : "Editar oferta"}
      title={isNew ? "Oferta agendada" : item?.name ?? String(d.item_id)}
      onClose={onClose}
      saving={saving}
      error={error}
      onSave={() => void run(() => opsApi.saveShopOffer(d), isNew ? "Oferta agendada." : "Oferta salva.")}
    >
      <div className="ops-form">
        <Field label="Identificador" hint="Ex.: wknd_midnight (não muda depois)" bad={bad("id")}>
          <TextIn value={d.id} disabled={!isNew} maxLength={48} onChange={(v) => set({ id: v.toLowerCase() })} />
        </Field>
        <Field label="Item" bad={bad("item_id")}>
          <select className="ops-input" value={String(d.item_id)} onChange={(e) => set({ item_id: e.target.value })}>
            {/* A loja só vende em DC; o grupo de créditos só aparece se sobrar oferta antiga. */}
            {items.some((i) => i.currency === "cr") ? (
              <optgroup label="Créditos (legado)">
                {items.filter((i) => i.currency === "cr").map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {fmt(i.basePrice)} CR
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Dashi Coins">
              {items.filter((i) => i.currency === "dc").length ? (
                items.filter((i) => i.currency === "dc").map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {fmt(i.basePrice)} DC
                  </option>
                ))
              ) : (
                <option value="" disabled>
                  Nenhum item ativo no banco de dados
                </option>
              )}
            </optgroup>
          </select>
        </Field>
        <Field label={`Desconto (${minDiscount}% a ${maxDiscount}%)`} bad={bad("discount_pct")}>
          <NumIn value={d.discount_pct} min={minDiscount} max={maxDiscount} onChange={(v) => set({ discount_pct: v })} />
        </Field>
        <Field label="Preço na vitrine">
          <div className="ops-input" style={{ display: "flex", alignItems: "center" }}>
            {item ? <Price base={item.basePrice} pct={Number(d.discount_pct) || 0} currency={item.currency} /> : "—"}
          </div>
        </Field>
        <Field label="Início" bad={bad("starts_at")}>
          <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
        </Field>
        <Field label="Fim" bad={bad("ends_at")}>
          <DateIn value={d.ends_at} onChange={(v) => set({ ends_at: v })} />
        </Field>
        <Field label="Destaque" hint="Cartão grande no topo (uma por vez)">
          <Switch on={!!d.featured} onChange={(v) => set({ featured: v })} label={d.featured ? "Em destaque" : "Normal"} />
        </Field>
        <Field label="Situação">
          <Switch on={d.active !== false} onChange={(v) => set({ active: v })} label={d.active !== false ? "Ligada" : "Desligada"} />
        </Field>
      </div>
    </Drawer>
  );
}

export function Shop({ ctx }: { ctx: Ctx }) {
  const [edit, setEdit] = useState<Row | null | "new">(null);
  const [today, setToday] = useState<ShopRotation | null>(null);
  const items = ctx.state.items;
  const rows = [...ctx.state.rows.shop_offers].sort((a, b) => Date.parse(String(b.starts_at)) - Date.parse(String(a.starts_at)));

  useEffect(() => {
    fetchShopRotation(null)
      .then(setToday)
      .catch(() => setToday(null));
  }, [ctx.state]);

  return (
    <>
      <PageHead
        kicker="Monetização · loja rotativa"
        title="Ofertas do dia"
        sub={`A vitrine tem ${ctx.state.limits.rotationSlots} vagas. Ofertas agendadas ao vivo entram primeiro; as vagas que sobram são sorteadas todo dia (UTC).`}
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setEdit("new")}>
            + Agendar oferta
          </button>
        }
      />
      <div className="ops-grid">
        <Panel title="Vitrine de hoje" meta={today ? `troca em ${fmtDateTime(today.refreshesAt)}` : "carregando"}>
          {!today ? (
            <div className="ops-spin" aria-label="Carregando" />
          ) : (
            <table className="ops-table">
              <tbody>
                {today.offers.map((o) => (
                  <tr key={o.offerId}>
                    <td>
                      <span className="ops-cell-title">{o.name}</span>
                      <span className="ops-cell-id">{o.offerId.startsWith("rot_") ? "sorteada" : `agendada · ${o.offerId}`}</span>
                    </td>
                    <td>{o.featured ? <span className="ops-pill ops-pill--soon">Destaque</span> : null}</td>
                    <td className="num">
                      <span className="ops-off">-{o.discountPct}%</span>
                    </td>
                    <td className="num">
                      <Price base={o.basePrice} pct={o.discountPct} currency={o.currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Agendadas" meta={`${rows.length} no total`}>
          {rows.length === 0 ? (
            <Empty title="Nada agendado">Sem agendamento, a vitrine é 100% sorteada.</Empty>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Desconto</th>
                    <th className="num">Preço</th>
                    <th>Período</th>
                    <th>Situação</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => {
                    const it = items.find((i) => i.id === o.item_id);
                    return (
                      <tr key={String(o.id)} className={o.active === false ? "is-off" : ""}>
                        <td>
                          <span className="ops-cell-title">
                            {it?.name ?? String(o.item_id)} {o.featured ? <span className="ops-pill ops-pill--soon">Destaque</span> : null}
                          </span>
                          <span className="ops-cell-id">{String(o.id)}</span>
                        </td>
                        <td className="num">
                          <span className="ops-off">-{Number(o.discount_pct)}%</span>
                        </td>
                        <td className="num">{it ? <Price base={it.basePrice} pct={Number(o.discount_pct)} currency={it.currency} /> : "—"}</td>
                        <td>
                          {fmtDateTime(o.starts_at)} → {fmtDateTime(o.ends_at)}
                        </td>
                        <td>
                          <PhasePill phase={phaseOf(o)} />
                        </td>
                        <td className="actions">
                          <button type="button" className="ops-link" onClick={() => setEdit(o)}>
                            Editar
                          </button>
                          <button type="button" className="ops-link ops-link--danger" onClick={() => void toggle(ctx, "shop_offers", o, "Oferta")}>
                            {o.active === false ? "Ligar" : "Desligar"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
      {edit ? <OfferEditor ctx={ctx} row={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

/* ================================================================== */
/* CORREIO                                                            */
/* ================================================================== */

const MAIL_KIND_LABEL: Record<string, string> = {
  system: "Comunicado",
  compensation: "Compensação",
  event: "Evento",
  gift: "Presente",
};

function MailComposer({
  ctx,
  to,
  onClose,
}: {
  ctx: Ctx;
  to: { playerId: string; callsign: string } | null;
  onClose: () => void;
}) {
  const [d, setD] = useState<Row>({
    kind: to ? "gift" : "system",
    title: "",
    body: "",
    starts_at: null,
    expires_at: isoIn(14),
    include_new_players: false,
  });
  const [target, setTarget] = useState<"all" | "player">(to ? "player" : "all");
  const [playerId, setPlayerId] = useState(to?.playerId ?? "");
  const [rewards, setRewards] = useState<RewardDraft[]>([]);
  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const { saving, error, badField, run } = useSave(ctx, onClose);
  const bad = (f: string) => badField === f;

  const send = () =>
    run(
      () =>
        opsApi.sendMail({
          ...d,
          player_id: target === "player" ? playerId.trim() : null,
          rewards: cleanRewards(rewards),
        }),
      target === "player" ? "Carta enviada ao jogador." : "Carta enviada para todos.",
    );

  return (
    <Drawer kicker="Caixa de correio" title="Nova carta" onClose={onClose} saving={saving} error={error} onSave={() => void send()} saveLabel="Enviar carta">
      <div className="ops-form">
        <Field label="Tipo" bad={bad("kind")}>
          <Select
            value={String(d.kind)}
            onChange={(v) => set({ kind: v })}
            options={Object.entries(MAIL_KIND_LABEL) as [string, string][]}
          />
        </Field>
        <Field label="Para">
          <Select
            value={target}
            onChange={(v) => setTarget(v)}
            options={[
              ["all", "Todos os jogadores"],
              ["player", "Um jogador"],
            ]}
          />
        </Field>
        {target === "player" ? (
          <Field label="Id do jogador" full hint={to ? `Piloto ${to.callsign}` : "Procure em Jogadores para achar o id."} bad={bad("player_id")}>
            <TextIn value={playerId} maxLength={80} onChange={setPlayerId} />
          </Field>
        ) : (
          <Field label="Quem recebe" full>
            <Switch
              on={!!d.include_new_players}
              onChange={(v) => set({ include_new_players: v })}
              label={d.include_new_players ? "Todos, inclusive quem criar conta depois" : "Só quem já tinha conta no envio"}
            />
          </Field>
        )}
        <Field label="Título" full bad={bad("title")}>
          <TextIn value={d.title} maxLength={80} placeholder="Obrigado pela paciência, pilotos!" onChange={(v) => set({ title: v })} />
        </Field>
        <Field label="Mensagem" full bad={bad("body")}>
          <TextIn area value={d.body} maxLength={1000} onChange={(v) => set({ body: v })} />
        </Field>
        <FieldGroup label="Anexos" hint="Até 5. O jogador resgata pela caixa de correio." bad={bad("rewards")}>
          <RewardsEditor value={rewards} onChange={setRewards} items={ctx.state.rewardItems} />
        </FieldGroup>
        <Field label="Aparece a partir de" hint="Vazio = agora" bad={bad("starts_at")}>
          <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
        </Field>
        <Field label="Expira em" hint="Vazio = não expira" bad={bad("expires_at")}>
          <DateIn value={d.expires_at} onChange={(v) => set({ expires_at: v })} />
        </Field>
      </div>
    </Drawer>
  );
}

export function Mail({
  ctx,
  composeTo,
  onComposed,
}: {
  ctx: Ctx;
  composeTo: { playerId: string; callsign: string } | null;
  onComposed: () => void;
}) {
  const [compose, setCompose] = useState(false);
  const open = compose || composeTo !== null;
  const rows = [...ctx.state.rows.mail].sort(
    (a, b) => Date.parse(String(b.created_at ?? b.starts_at)) - Date.parse(String(a.created_at ?? a.starts_at)),
  );
  return (
    <>
      <PageHead
        kicker="Comunicação · correio"
        title="Caixa de correio"
        sub="Comunicados, compensações e presentes. Carta enviada não se edita: recolha e envie outra."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setCompose(true)}>
            + Nova carta
          </button>
        }
      />
      <Panel>
        {rows.length === 0 ? (
          <Empty title="Nenhuma carta">As cartas enviadas aparecem aqui.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Carta</th>
                  <th>Para</th>
                  <th>Anexos</th>
                  <th>Período</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={String(m.id)} className={m.active === false ? "is-off" : ""}>
                    <td>
                      <span className="ops-cell-title">{String(m.title)}</span>
                      <span className="ops-cell-id">{MAIL_KIND_LABEL[String(m.kind)] ?? String(m.kind)}</span>
                    </td>
                    <td>{m.player_id ? <span className="ops-tag">{String(m.player_id)}</span> : m.include_new_players ? "Todos (inclui novos)" : "Todos"}</td>
                    <td>
                      {Array.isArray(m.rewards) && m.rewards.length
                        ? (m.rewards as Row[]).map((r, i) => (
                            <span key={i} className="ops-tag">
                              {rewardText(r, ctx.state.rewardItems)}
                            </span>
                          ))
                        : "—"}
                    </td>
                    <td>
                      {fmtDateTime(m.starts_at)} → {m.expires_at ? fmtDateTime(m.expires_at) : "sem fim"}
                    </td>
                    <td>
                      <PhasePill phase={phaseOf(m)} label={m.active === false ? "Recolhida" : undefined} />
                    </td>
                    <td className="actions">
                      <button type="button" className="ops-link ops-link--danger" onClick={() => void toggle(ctx, "mail", m, "Carta")}>
                        {m.active === false ? "Reativar" : "Recolher"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {open ? (
        <MailComposer
          ctx={ctx}
          to={composeTo}
          onClose={() => {
            setCompose(false);
            onComposed();
          }}
        />
      ) : null}
    </>
  );
}

/* ================================================================== */
/* RETORNO DIÁRIO                                                     */
/* ================================================================== */

export function Daily({ ctx }: { ctx: Ctx }) {
  const st = ctx.state.rows.liveops_settings[0] ?? {};
  const def = ctx.state.defaults.daily;
  const initial = useMemo(
    () => ({
      daily_slots: Number(st.daily_slots ?? 3) as number | "",
      weekly_slots: Number(st.weekly_slots ?? 3) as number | "",
      first_win_credits: Number(st.first_win_credits ?? def.firstWin.credits) as number | "",
      first_win_xp: Number(st.first_win_xp ?? def.firstWin.xp) as number | "",
      calendar: (Array.isArray(st.login_calendar) ? (st.login_calendar as Row[][]) : (def.calendar as unknown as Row[][])).map(toDrafts),
    }),
    // Recarrega só quando a linha salva muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(st)],
  );
  const [d, setD] = useState(initial);
  useEffect(() => setD(initial), [initial]);
  const { saving, error, badField, run } = useSave(ctx, () => {});
  const bad = (f: string) => badField === f;
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const setDay = (i: number, list: RewardDraft[]) => setD((x) => ({ ...x, calendar: x.calendar.map((c, j) => (j === i ? list : c)) }));

  const save = () =>
    run(
      () =>
        opsApi.saveSettings({
          daily_slots: d.daily_slots,
          weekly_slots: d.weekly_slots,
          first_win_credits: d.first_win_credits,
          first_win_xp: d.first_win_xp,
          login_calendar: d.calendar.map(cleanRewards),
        }),
      "Retorno diário salvo.",
    );

  return (
    <>
      <PageHead
        kicker="Retenção · retorno diário"
        title="Retorno diário"
        sub="Prêmio de login (ciclo de 7 dias, faltar não zera), bônus da 1ª vitória do dia e quantas missões são sorteadas por período."
        actions={
          <>
            <button type="button" className="ops-btn ops-btn--ghost" disabled={!dirty || saving} onClick={() => setD(initial)}>
              Descartar
            </button>
            <button type="button" className="ops-btn ops-btn--hot" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          </>
        }
      />
      {error ? <p className="ops-note ops-note--warn">{error}</p> : null}
      <div className="ops-grid">
        <Panel title="Calendário de login" meta="a casa 7 é a grande">
          <div className={`ops-field${bad("login_calendar") ? " is-bad" : ""}`}>
            <div className="ops-cal">
              {d.calendar.map((rewards, i) => (
                <div key={i} className={`ops-cal__day${i === 6 ? " is-big" : ""}`}>
                  <span className="ops-cal__n">Dia {i + 1}</span>
                  {rewards.map((r, j) => (
                    <div key={j} className="ops-cal__row">
                      {r.kind === "cosmetic" ? (
                        <select
                          className="ops-input"
                          value={r.itemId ?? ""}
                          onChange={(e) => setDay(i, rewards.map((x, k) => (k === j ? { ...x, itemId: e.target.value } : x)))}
                        >
                          {ctx.state.rewardItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className="ops-input"
                          type="number"
                          min={1}
                          aria-label={`Dia ${i + 1}: quantidade`}
                          value={r.amount ?? ""}
                          onChange={(e) =>
                            setDay(i, rewards.map((x, k) => (k === j ? { ...x, amount: e.target.value === "" ? "" : Number(e.target.value) } : x)))
                          }
                        />
                      )}
                      <button
                        type="button"
                        className="ops-rm"
                        aria-label="Remover"
                        disabled={rewards.length <= 1}
                        onClick={() => setDay(i, rewards.filter((_, k) => k !== j))}
                      >
                        <CloseIcon />
                      </button>
                      <select
                        className="ops-input"
                        style={{ gridColumn: "1 / -1" }}
                        value={r.kind}
                        onChange={(e) =>
                          setDay(
                            i,
                            rewards.map((x, k) =>
                              k === j
                                ? e.target.value === "cosmetic"
                                  ? { kind: "cosmetic", itemId: ctx.state.rewardItems[0]?.id ?? "" }
                                  : { kind: e.target.value, amount: x.amount ?? 100 }
                                : x,
                            ),
                          )
                        }
                      >
                        <option value="xp">XP</option>
                        <option value="dc">Dashi Coins</option>
                        <option value="season_xp">XP temporada</option>
                        <option value="cosmetic">Cosmético</option>
                      </select>
                    </div>
                  ))}
                  {rewards.length < 3 ? (
                    <button type="button" className="ops-link" onClick={() => setDay(i, [...rewards, { kind: "xp", amount: 100 }])}>
                      + item
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </Panel>
        <div className="ops-grid ops-grid--2">
          <Panel title="1ª vitória do dia" meta="fora dos multiplicadores">
            <div className="ops-form">
              <Field label="XP" bad={bad("first_win_xp")}>
                <NumIn value={d.first_win_xp} min={0} max={ctx.state.limits.firstWinCap} onChange={(v) => setD((x) => ({ ...x, first_win_xp: v }))} />
              </Field>
            </div>
          </Panel>
          <Panel title="Missões sorteadas" meta="por período">
            <div className="ops-form">
              <Field label="Diárias por dia" bad={bad("daily_slots")}>
                <NumIn value={d.daily_slots} min={1} max={8} onChange={(v) => setD((x) => ({ ...x, daily_slots: v }))} />
              </Field>
              <Field label="Semanais por semana" bad={bad("weekly_slots")}>
                <NumIn value={d.weekly_slots} min={1} max={8} onChange={(v) => setD((x) => ({ ...x, weekly_slots: v }))} />
              </Field>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

/* ================================================================== */
/* JOGADORES                                                          */
/* ================================================================== */

type AccountFilter = "all" | "registered" | "guest";
type PlayerSortKey = "newest" | "name" | "level" | "dc";

const ACCOUNT_FILTERS: [AccountFilter, string][] = [
  ["all", "Todos"],
  ["registered", "Registrada"],
  ["guest", "Convidado"],
];

export function Players({
  onOpen,
  onMail,
}: {
  onOpen: (playerId: string) => void;
  onMail: (p: { playerId: string; callsign: string }) => void;
}) {
  const [q, setQ] = useState("");
  const [account, setAccount] = useState<AccountFilter>("all");
  const [sort, setSort] = useState<PlayerSortKey>("newest");
  const [list, setList] = useState<AdminPlayerRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancel = false;
    const timer = setTimeout(() => {
      setBusy(true);
      setErr(null);
      opsApi
        .players({ q: q.trim(), account, sort })
        .then((r) => {
          if (cancel) return;
          setList(r.players);
          setTotal(r.total);
        })
        .catch((e) => {
          if (!cancel) setErr(opsErrorText(e));
        })
        .finally(() => {
          if (!cancel) setBusy(false);
        });
    }, 200);
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [q, account, sort]);

  const filtering = q.trim().length > 0 || account !== "all";
  const meta =
    list === null ? "…" : total > list.length ? `${fmt(list.length)} de ${fmt(total)}` : `${fmt(total)} ${total === 1 ? "piloto" : "pilotos"}`;

  return (
    <>
      <PageHead
        kicker="Suporte · jogadores"
        title="Jogadores"
        sub="Clique num piloto para abrir a ficha completa. Filtre por conta ou ordene; a busca aceita uma letra ou parte do id."
      />
      <div className="ops-filters">
        <form
          className="ops-search"
          onSubmit={(e) => {
            e.preventDefault();
          }}
        >
          <label className="ops-filter">
            <span className="ops-filter__label">Indicativo ou id</span>
            <input
              className="ops-input"
              placeholder="Qualquer parte do nome"
              value={q}
              maxLength={60}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        </form>
        <div className="ops-filter">
          <span className="ops-filter__label">Conta</span>
          <div className="ops-chiprow" role="group" aria-label="Tipo de conta">
            {ACCOUNT_FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`ops-chip${account === id ? " is-on" : ""}`}
                aria-pressed={account === id}
                onClick={() => setAccount(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="ops-filter ops-sort">
          <span className="ops-filter__label">Ordem</span>
          <Select
            value={sort}
            onChange={setSort}
            options={[
              ["newest", "Mais recentes"],
              ["name", "Nome"],
              ["level", "Nível"],
              ["dc", "Dashi Coin"],
            ]}
          />
        </label>
      </div>
      {err ? <p className="ops-note ops-note--warn">{err}</p> : null}
      <Panel title="Pilotos" meta={busy && list ? "Atualizando…" : meta}>
        {list === null ? (
          <div className="ops-spin" aria-label="Carregando" />
        ) : list.length === 0 ? (
          <Empty title={filtering ? "Ninguém com esses filtros" : "Nenhum piloto"}>
            {filtering ? "Limpe a busca ou troque o tipo de conta." : "As contas aparecem aqui assim que alguém entra no jogo."}
          </Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Piloto</th>
                  <th>Conta</th>
                  <th className="num">Nível</th>
                  <th className="num">DC</th>
                  <th>Desde</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr
                    key={p.playerId}
                    className="ops-row-link"
                    tabIndex={0}
                    role="link"
                    aria-label={`Abrir ficha de ${p.callsign}`}
                    onClick={() => onOpen(p.playerId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpen(p.playerId);
                      }
                    }}
                  >
                    <td>
                      <span className="ops-cell-title">{p.callsign.toUpperCase()}</span>
                      <span className="ops-cell-id">{p.playerId}</span>
                    </td>
                    <td>{p.registered ? <span className="ops-pill ops-pill--live">Registrada</span> : <span className="ops-pill ops-pill--off">Convidado</span>}</td>
                    <td className="num">{p.level}</td>
                    <td className="num">{fmt(p.dashiCoins)}</td>
                    <td>{fmtDate(p.createdAt)}</td>
                    <td className="actions">
                      <button
                        type="button"
                        className="ops-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          void navigator.clipboard?.writeText(p.playerId).then(() => setCopied(p.playerId));
                        }}
                      >
                        {copied === p.playerId ? "Copiado ✓" : "Copiar id"}
                      </button>
                      <button
                        type="button"
                        className="ops-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMail({ playerId: p.playerId, callsign: p.callsign });
                        }}
                      >
                        Enviar carta
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}

/* ================================================================== */
/* AUDITORIA                                                          */
/* ================================================================== */

const ENTITY_LABEL: Record<string, string> = {
  mission_pool: "Missões",
  seasons: "Temporadas",
  events: "Eventos",
  mail: "Correio",
  shop_offers: "Loja",
  liveops_settings: "Retorno diário",
};

export function Audit() {
  const [list, setList] = useState<AuditEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    opsApi
      .audit(200)
      .then((r) => setList(r.entries))
      .catch((e) => setErr(opsErrorText(e)));
  }, []);
  return (
    <>
      <PageHead kicker="Segurança · auditoria" title="Auditoria" sub="Toda alteração feita pelo painel: quem fez, o quê e quando." />
      {err ? <p className="ops-note ops-note--warn">{err}</p> : null}
      <Panel>
        {!list ? (
          <div className="ops-spin" aria-label="Carregando" />
        ) : list.length === 0 ? (
          <Empty title="Nada ainda">As alterações aparecem aqui assim que alguém salvar algo.</Empty>
        ) : (
          <ul className="ops-feed">
            {list.map((a) => (
              <li key={a.id}>
                <span className={`ops-feed__dot ops-feed__dot--${a.action}`} aria-hidden />
                <span className="ops-feed__text">
                  {a.summary}
                  <span className="ops-feed__by">
                    {a.adminCallsign || a.adminId} · {ENTITY_LABEL[a.entity] ?? a.entity} · {a.entityId}
                  </span>
                </span>
                <span className="ops-feed__when" title={fmtDateTime(a.createdAt)}>
                  {relTime(a.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
