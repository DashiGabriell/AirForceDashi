import {
  DEFAULT_LIVEOPS_CATALOG,
  SEASON_LEVELS,
  SEASON_WEEKS,
  SEASON_XP_PER_LEVEL,
  activeSeason,
  buildSeasonRewards,
  passRewardItems,
  seasonScheduleNotes,
  type PassRewardDef,
  type SeasonDef,
} from "@afd/economy";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invalidField, opsApi, opsErrorText, type Row, type SavedResult } from "./api";
import type { Ctx } from "./Sections";
import { DateIn, Empty, Field, NumIn, PageHead, Panel, PhasePill, TextIn, fmt, fmtDateTime, phaseOf } from "./ui";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

interface PassDraft {
  level: number;
  track: "free" | "premium";
  kind: "dc" | "cosmetic" | "credits";
  amount?: number | "";
  item_id?: string;
  label: string;
}

type Pick = { kind: "id"; id: string } | { kind: "new"; seed: Row | null };

function useSave(ctx: Ctx) {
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
      return true;
    } catch (e) {
      setError(opsErrorText(e));
      setBadField(invalidField(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, badField, run };
}

function toDef(row: Row): SeasonDef {
  return {
    id: String(row.id),
    name: String(row.name ?? row.id),
    startsAt: String(row.starts_at ?? ""),
    endsAt: String(row.ends_at ?? ""),
    levels: Number(row.levels) || SEASON_LEVELS,
    xpPerLevel: Number(row.xp_per_level) || SEASON_XP_PER_LEVEL,
  };
}

function rewardsOf(rows: Row[], seasonId: string): PassDraft[] {
  return rows
    .filter((r) => r.season_id === seasonId)
    .sort((a, b) => Number(a.level) - Number(b.level) || String(a.track).localeCompare(String(b.track)))
    .map((r) => ({
      level: Number(r.level),
      track: r.track === "premium" ? "premium" : "free",
      kind: r.kind === "cosmetic" ? "cosmetic" : r.kind === "credits" ? "credits" : "dc",
      ...(r.amount != null ? { amount: Number(r.amount) } : {}),
      ...(r.item_id ? { item_id: String(r.item_id) } : {}),
      label: String(r.label ?? ""),
    }));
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

function nextWindow(seasons: Row[]): { starts_at: string; ends_at: string } {
  const ends = seasons.map((s) => Date.parse(String(s.ends_at))).filter((n) => Number.isFinite(n));
  const start = new Date(ends.length ? Math.max(...ends) : Date.now());
  if (!ends.length) {
    start.setDate(start.getDate() + 1);
    start.setHours(0, 0, 0, 0);
  }
  const end = new Date(start.getTime() + SEASON_WEEKS * 7 * 86_400_000);
  return { starts_at: start.toISOString(), ends_at: end.toISOString() };
}

function daysOf(start: unknown, end: unknown): number | null {
  const s = Date.parse(String(start ?? ""));
  const e = Date.parse(String(end ?? ""));
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
  return Math.round((e - s) / 86_400_000);
}

function cellKey(level: number, track: string) {
  return `${level}:${track}`;
}

function seedFreeDc(levels: number, rewards: PassDraft[]): PassDraft[] {
  const next = [...rewards];
  for (const level of [20, 40]) {
    if (level > levels || level < 1) continue;
    if (next.some((r) => r.level === level && r.track === "free")) continue;
    next.push({ level, track: "free", kind: "dc", amount: 50, label: "50 Dashi Coins" });
  }
  return next;
}

export function Passes({ ctx }: { ctx: Ctx }) {
  const rows = useMemo(
    () => [...ctx.state.rows.seasons].sort((a, b) => Date.parse(String(a.starts_at)) - Date.parse(String(b.starts_at))),
    [ctx.state.rows.seasons],
  );
  const [pick, setPick] = useState<Pick | null>(null);
  const dirty = useRef(false);
  const mark = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const choose = (next: Pick) => {
    if (dirty.current && !window.confirm("Há alterações sem gravar. Sair mesmo assim?")) return;
    dirty.current = false;
    setPick(next);
  };

  const resolved: Pick | null =
    pick ??
    (rows.length
      ? {
          kind: "id",
          id: String(
            activeSeason({ ...DEFAULT_LIVEOPS_CATALOG, seasons: rows.map(toDef) }).id,
          ),
        }
      : null);

  const code = DEFAULT_LIVEOPS_CATALOG.seasons[0]!;
  const live = rows.length
    ? activeSeason({ ...DEFAULT_LIVEOPS_CATALOG, seasons: rows.map(toDef) })
    : activeSeason(DEFAULT_LIVEOPS_CATALOG);
  const liveRow = rows.find((r) => r.id === live.id) ?? null;
  const savedWarning = scheduleWarning(rows.map((s) => ({ id: String(s.id), startsAt: String(s.starts_at ?? ""), endsAt: String(s.ends_at ?? "") })));

  return (
    <>
      <PageHead
        kicker="Conteúdo · passe de batalha"
        title="Passes"
        sub="A temporada no ar, a próxima, e as duas trilhas. O preço do premium é único para todas."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => choose({ kind: "new", seed: null })}>
            + Nova temporada
          </button>
        }
      />
      <p className="pass-live">
        <span>No ar</span>
        <strong>{live.name}</strong>
        <em>
          {fmtDateTime(live.startsAt)} → {fmtDateTime(live.endsAt)}
          {liveRow ? "" : " · padrão do código, ainda fora do painel"}
        </em>
      </p>
      {savedWarning ? <p className="ops-note ops-note--warn">{savedWarning}</p> : null}
      <div className="pass-layout">
        <aside className="pass-rail" aria-label="Temporadas">
          {rows.length === 0 ? (
            <button
              type="button"
              className={`pass-card${resolved == null ? " is-on" : ""}`}
              onClick={() =>
                choose({
                  kind: "new",
                  seed: {
                    id: code.id,
                    name: code.name,
                    starts_at: code.startsAt,
                    ends_at: code.endsAt,
                    levels: code.levels,
                    xp_per_level: code.xpPerLevel,
                  },
                })
              }
            >
              <span className="pass-card__name">{code.name}</span>
              <span className="pass-card__meta">Padrão do código</span>
            </button>
          ) : (
            rows.map((s) => {
              const on = resolved?.kind === "id" && resolved.id === s.id;
              return (
                <button key={String(s.id)} type="button" className={`pass-card${on ? " is-on" : ""}`} onClick={() => choose({ kind: "id", id: String(s.id) })}>
                  <span className="pass-card__name">{String(s.name)}</span>
                  <span className="pass-card__meta">
                    {fmtDateTime(s.starts_at)} → {fmtDateTime(s.ends_at)}
                  </span>
                  <PhasePill phase={phaseOf(s)} />
                </button>
              );
            })
          )}
        </aside>
        {resolved?.kind === "id" ? (
          <Desk
            key={resolved.id}
            ctx={ctx}
            isNew={false}
            seed={rows.find((r) => r.id === resolved.id) ?? null}
            others={rows.filter((r) => r.id !== resolved.id)}
            onDirty={mark}
            onSaved={(id) => {
              dirty.current = false;
              setPick({ kind: "id", id });
            }}
          />
        ) : resolved?.kind === "new" ? (
          <Desk
            key="new"
            ctx={ctx}
            isNew
            seed={resolved.seed}
            others={rows}
            onDirty={mark}
            onSaved={(id) => {
              dirty.current = false;
              setPick({ kind: "id", id });
            }}
          />
        ) : (
          <Panel title="Nenhum passe no painel">
            <Empty title={code.name}>
              O jogo está na temporada padrão do código ({code.levels} níveis, {fmt(code.xpPerLevel)} XP). Trazer para cá permite
              mudar a data de fim e gravar a trilha.
            </Empty>
            <button
              type="button"
              className="ops-btn ops-btn--hot"
              onClick={() =>
                choose({
                  kind: "new",
                  seed: {
                    id: code.id,
                    name: code.name,
                    starts_at: code.startsAt,
                    ends_at: code.endsAt,
                    levels: code.levels,
                    xp_per_level: code.xpPerLevel,
                  },
                })
              }
            >
              Trazer para o painel
            </button>
          </Panel>
        )}
      </div>
    </>
  );
}

function Desk({
  ctx,
  isNew,
  seed,
  others,
  onDirty,
  onSaved,
}: {
  ctx: Ctx;
  isNew: boolean;
  seed: Row | null;
  others: Row[];
  onDirty: (dirty: boolean) => void;
  onSaved: (id: string) => void;
}) {
  const window0 = nextWindow(others);
  const [d, setD] = useState<Row>(
    seed ?? {
      id: "",
      name: "",
      starts_at: window0.starts_at,
      ends_at: window0.ends_at,
      levels: SEASON_LEVELS,
      xp_per_level: SEASON_XP_PER_LEVEL,
    },
  );
  const [rewards, setRewards] = useState<PassDraft[]>(() => (seed && !isNew ? rewardsOf(ctx.state.rows.season_rewards, String(seed.id)) : []));
  const [customOn, setCustomOn] = useState(() => (seed && !isNew ? rewardsOf(ctx.state.rows.season_rewards, String(seed.id)).length > 0 : false));
  const [focus, setFocus] = useState<{ level: number; track: "free" | "premium" } | null>(null);
  const { saving, error, badField, run } = useSave(ctx);
  const items = useMemo(() => passRewardItems(ctx.state.rows), [ctx.state.rows]);
  const known = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const curveLocked = seed != null && Date.parse(String(seed.starts_at)) <= Date.now();
  const levels = Math.max(1, Math.min(100, Number(d.levels) || 1));
  const xpPer = Math.max(1, Number(d.xp_per_level) || SEASON_XP_PER_LEVEL);
  const custom = customOn;
  const preview = useMemo(
    () => (custom ? [] : buildSeasonRewards(String(d.id || "temporada"), levels)),
    [custom, d.id, levels],
  );
  const base = useRef(JSON.stringify({ d, rewards }));
  useEffect(() => {
    onDirty(JSON.stringify({ d, rewards }) !== base.current);
  }, [d, rewards, onDirty]);

  const set = (patch: Row) => setD((x) => ({ ...x, ...patch }));
  const at = (level: number, track: "free" | "premium") => rewards.find((r) => r.level === level && r.track === track) ?? null;
  const put = (level: number, track: "free" | "premium", patch: Partial<PassDraft>) => {
    setRewards((list) => {
      const i = list.findIndex((r) => r.level === level && r.track === track);
      if (i < 0) {
        const item = items[0];
        const created: PassDraft = {
          level,
          track,
          kind: "cosmetic",
          label: item?.name ?? "Cosmético",
          ...(item ? { item_id: item.id } : {}),
          ...patch,
        };
        return [...list, created];
      }
      return list.map((r, j) => (j === i ? { ...r, ...patch } : r));
    });
    setFocus({ level, track });
  };
  const removeAt = (level: number, track: "free" | "premium") => {
    setRewards((list) => list.filter((r) => !(r.level === level && r.track === track)));
    setFocus(null);
  };

  const warning = scheduleWarning([
    ...others.map((s) => ({ id: String(s.id), startsAt: String(s.starts_at ?? ""), endsAt: String(s.ends_at ?? "") })),
    { id: String(d.id || "nova"), startsAt: String(d.starts_at ?? ""), endsAt: String(d.ends_at ?? "") },
  ]);
  const days = daysOf(d.starts_at, d.ends_at);
  const notes = readiness({ rewards, levels, known, custom, days, warning });
  const focused = focus ? at(focus.level, focus.track) : null;
  const bad = (f: string) => badField === f;

  const save = () => {
    const payload = rewards
      .filter((r) => r.level >= 1 && r.level <= levels && r.kind !== "credits")
      .map((r) => {
        const label = r.label.trim() || (r.kind === "dc" ? `${Number(r.amount) || 0} Dashi Coins` : "Cosmético");
        return {
          level: r.level,
          track: r.track,
          kind: r.kind,
          label,
          ...(r.kind === "cosmetic" ? { item_id: r.item_id ?? "" } : { amount: r.amount === "" || r.amount == null ? 0 : Number(r.amount) }),
        };
      });
    void run(
      () => opsApi.saveSeason({ ...d, levels, xp_per_level: xpPer, rewards: payload }),
      isNew ? "Temporada criada." : "Passe gravado.",
    ).then((ok) => {
      if (!ok) return;
      base.current = JSON.stringify({ d, rewards });
      onDirty(false);
      onSaved(String(d.id).trim().toLowerCase());
    });
  };

  return (
    <div className="pass-desk">
      <div className="pass-desk__bar">
        <div>
          <span className="ops-kicker">{isNew ? "Nova temporada" : String(d.id)}</span>
          <h2 className="pass-desk__title">{String(d.name || "Sem nome")}</h2>
        </div>
        <button type="button" className="ops-btn ops-btn--hot" disabled={saving} onClick={save}>
          {saving ? "Gravando…" : "Gravar passe"}
        </button>
      </div>
      {error ? <p className="ops-note ops-note--warn">{error}</p> : null}
      {warning ? <p className="ops-note ops-note--warn">{warning}</p> : null}

      <div className="ops-grid ops-grid--kpi">
        <Fact label="Janela" value={days == null ? "—" : `${days} dias`} hint={days != null && days % 7 === 0 ? `${days / 7} semanas` : "fim exclusivo"} />
        <Fact label="Curva" value={`${fmt(levels)} × ${fmt(xpPer)}`} hint={`${fmt(levels * xpPer)} XP para fechar`} />
        <Fact
          label="Premium"
          value={(() => {
            const pass = ctx.state.shopItems?.find((i) => i.id === "premium_pass");
            return pass ? brl.format(pass.effective.priceBrl ?? 0) : "Fora da loja";
          })()}
          hint={(() => {
            const pass = ctx.state.shopItems?.find((i) => i.id === "premium_pass");
            return pass ? `ou ${fmt(pass.effective.costDashiCoins ?? 0)} DC · o preço fica em Preços` : "O preço fica em Preços";
          })()}
        />
        <Fact label="Trilha" value={custom ? `${rewards.length}` : "Gerada"} hint={custom ? "linhas gravadas no painel" : "cosmético gerado não entra no inventário"} />
      </div>

      <Panel title="Temporada">
        <div className="ops-form">
          <Field label="Identificador" hint="Não muda depois de gravar. Ex.: s2_tempestade" bad={bad("id")}>
            <TextIn value={d.id} disabled={!isNew} maxLength={48} onChange={(v) => set({ id: v.toLowerCase() })} />
          </Field>
          <Field label="Nome" bad={bad("name")}>
            <TextIn value={d.name} maxLength={60} placeholder="Temporada 2 — Tempestade" onChange={(v) => set({ name: v })} />
          </Field>
          <Field label="Início" bad={bad("starts_at")}>
            <DateIn value={d.starts_at} onChange={(v) => set({ starts_at: v })} />
          </Field>
          <Field label="Fim" hint="Exclusivo. A próxima pode começar neste horário." bad={bad("ends_at")}>
            <DateIn value={d.ends_at} onChange={(v) => set({ ends_at: v })} />
          </Field>
          <Field label="Níveis" {...(curveLocked ? { hint: "A temporada já começou. A curva fica travada." } : {})} bad={bad("levels")}>
            <NumIn value={d.levels} min={1} max={100} disabled={curveLocked} onChange={(v) => set({ levels: v === "" ? d.levels : v })} />
          </Field>
          <Field label="XP por nível" bad={bad("xp_per_level")}>
            <NumIn value={d.xp_per_level} min={100} step={50} disabled={curveLocked} onChange={(v) => set({ xp_per_level: v === "" ? d.xp_per_level : v })} />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Trilhas"
        meta={custom ? "Grátis e premium" : "Prévia da trilha gerada"}
      >
        {!custom ? (
          <div className="pass-take">
            <p>Esta prévia não veste: o resgate marca o nível e não entrega o item. Para valer cosmético de verdade, monte a trilha aqui.</p>
            <button
              type="button"
              className="ops-btn ops-btn--ghost ops-btn--sm"
              onClick={() => {
                setCustomOn(true);
                setRewards((list) => seedFreeDc(levels, list));
              }}
            >
              Montar trilha · 50 DC nos níveis 20 e 40
            </button>
          </div>
        ) : (
          <div className="pass-take">
            <button type="button" className="ops-btn ops-btn--ghost ops-btn--sm" onClick={() => setRewards((list) => seedFreeDc(levels, list))}>
              Completar 50 DC nos níveis 20 e 40
            </button>
            <button
              type="button"
              className="ops-btn ops-btn--ghost ops-btn--sm"
              onClick={() => {
                if (window.confirm("Apagar a trilha desta temporada e voltar à gerada?")) {
                  setCustomOn(false);
                  setRewards([]);
                  setFocus(null);
                }
              }}
            >
              Voltar à trilha gerada
            </button>
          </div>
        )}
        <Track
          levels={levels}
          custom={custom}
          preview={preview}
          known={known}
          at={at}
          focus={focus}
          onPick={(level, track) => {
            if (!custom) return;
            if (!at(level, track)) put(level, track, {});
            else setFocus({ level, track });
          }}
        />
        {custom && focus && focused ? (
          <CellForm
            draft={focused}
            items={items}
            onChange={(patch) => put(focus.level, focus.track, patch)}
            onRemove={() => removeAt(focus.level, focus.track)}
          />
        ) : custom ? (
          <p className="pass-hint">Escolha um nível. Casa vazia ganha o primeiro item publicado; troque em seguida.</p>
        ) : null}
        {bad("rewards") ? <p className="ops-note ops-note--warn">A trilha foi recusada. Confira item, quantia e nível.</p> : null}
      </Panel>

      <ul className="pass-check">
        {notes.map((n) => (
          <li key={n.text} className={n.ok ? "is-ok" : "is-bad"}>
            {n.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="ops-kpi">
      <span className="ops-kpi__label">{label}</span>
      <span className="ops-kpi__value">{value}</span>
      <span className="ops-kpi__hint">{hint}</span>
    </div>
  );
}

function Track({
  levels,
  custom,
  preview,
  known,
  at,
  focus,
  onPick,
}: {
  levels: number;
  custom: boolean;
  preview: PassRewardDef[];
  known: Set<string>;
  at: (level: number, track: "free" | "premium") => PassDraft | null;
  focus: { level: number; track: "free" | "premium" } | null;
  onPick: (level: number, track: "free" | "premium") => void;
}) {
  const shown = (level: number, track: "free" | "premium"): { text: string; ghost: boolean; empty: boolean } => {
    if (custom) {
      const row = at(level, track);
      if (!row) return { text: "vazio", ghost: false, empty: true };
      if (row.kind === "dc") return { text: `${row.amount || 0} DC`, ghost: false, empty: false };
      if (row.kind === "credits") return { text: "crédito antigo", ghost: true, empty: false };
      const ghost = !row.item_id || !known.has(row.item_id);
      return { text: row.label || "Cosmético", ghost, empty: false };
    }
    const row = preview.find((r) => r.level === level && r.track === track);
    if (!row) return { text: "—", ghost: false, empty: true };
    if (row.kind === "dc") return { text: `${row.amount ?? 0} DC`, ghost: false, empty: false };
    return { text: row.label, ghost: true, empty: false };
  };
  const nums = Array.from({ length: levels }, (_, i) => i + 1);
  return (
    <div className="pass-board">
      {(["free", "premium"] as const).map((track) => (
        <div key={track} className={`pass-lane${track === "premium" ? " pass-lane--prem" : ""}`}>
          <span className="pass-lane__name">{track === "free" ? "Grátis" : "Premium"}</span>
          <div className="pass-cells">
            {nums.map((level) => {
              const cell = shown(level, track);
              const on = focus?.level === level && focus.track === track;
              const mile = level % 5 === 0;
              return (
                <button
                  key={cellKey(level, track)}
                  type="button"
                  className={`pass-cell${on ? " is-on" : ""}${cell.empty ? " is-empty" : ""}${cell.ghost ? " is-ghost" : ""}${mile ? " is-mile" : ""}`}
                  disabled={!custom}
                  aria-pressed={on}
                  onClick={() => onPick(level, track)}
                >
                  <span>{cell.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="pass-nums" aria-hidden>
        <span />
        <div>
          {nums.map((level) => (
            <span key={level}>{level}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function CellForm({
  draft,
  items,
  onChange,
  onRemove,
}: {
  draft: PassDraft;
  items: { id: string; name: string }[];
  onChange: (patch: Partial<PassDraft>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="pass-cellform">
      <span className="ops-kicker">
        Nível {draft.level} · {draft.track === "free" ? "grátis" : "premium"}
      </span>
      <div className="ops-form">
        <Field label="Tipo">
          <select
            className="ops-input"
            value={draft.kind === "credits" ? "dc" : draft.kind}
            onChange={(e) => {
              if (e.target.value === "cosmetic") {
                const item = items.find((i) => i.id === draft.item_id) ?? items[0];
                onChange(item ? { kind: "cosmetic", item_id: item.id, label: item.name } : { kind: "cosmetic", label: draft.label });
              } else {
                onChange({ kind: "dc", amount: draft.amount === "" || draft.amount == null ? 50 : draft.amount, label: "50 Dashi Coins" });
              }
            }}
          >
            <option value="cosmetic">Cosmético</option>
            <option value="dc">Dashi Coins</option>
          </select>
        </Field>
        {draft.kind === "cosmetic" ? (
          <Field label="Item">
            <select
              className="ops-input"
              value={draft.item_id ?? ""}
              onChange={(e) => {
                const item = items.find((i) => i.id === e.target.value);
                onChange({ item_id: e.target.value, ...(item ? { label: item.name } : {}) });
              }}
            >
              {items.length === 0 ? <option value="">Nenhum item publicado</option> : null}
              {draft.item_id && !items.some((i) => i.id === draft.item_id) ? (
                <option value={draft.item_id}>Item não publicado</option>
              ) : null}
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Quantidade">
            <NumIn
              value={draft.amount ?? ""}
              min={1}
              onChange={(v) => onChange({ amount: v, label: v === "" ? draft.label : `${v} Dashi Coins` })}
            />
          </Field>
        )}
        <Field label="Texto no passe">
          <TextIn value={draft.label} maxLength={60} onChange={(v) => onChange({ label: v })} />
        </Field>
        <div className="pass-cellform__rm">
          <button type="button" className="ops-btn ops-btn--ghost ops-btn--sm" onClick={onRemove}>
            Tirar deste nível
          </button>
        </div>
      </div>
    </div>
  );
}

function readiness(input: {
  rewards: PassDraft[];
  levels: number;
  known: Set<string>;
  custom: boolean;
  days: number | null;
  warning: string | null;
}): { ok: boolean; text: string }[] {
  const { rewards, levels, known, custom, days, warning } = input;
  const premiumLast = rewards.some((r) => r.track === "premium" && r.level === levels);
  const unknown = rewards.filter((r) => r.kind === "cosmetic" && (!r.item_id || !known.has(r.item_id)));
  const credits = rewards.filter((r) => r.kind === "credits");
  const dcOdd = rewards.filter((r) => r.kind === "dc" && r.track === "free" && r.level !== 20 && r.level !== 40);
  const above = rewards.filter((r) => r.level > levels);
  const out: { ok: boolean; text: string }[] = [];
  out.push(
    days == null
      ? { ok: false, text: "A data de fim tem de ser depois do início." }
      : { ok: true, text: `Janela de ${days} dias.` },
  );
  out.push(
    warning
      ? { ok: false, text: "A janela deixa buraco ou cruza outra temporada." }
      : { ok: true, text: "A janela encaixa nas outras temporadas." },
  );
  if (!custom) {
    out.push({ ok: false, text: "Trilha gerada: o cosmético não entra no inventário." });
  } else {
    out.push(
      premiumLast
        ? { ok: true, text: `Premium do nível ${levels} preenchido.` }
        : { ok: false, text: `Falta o prêmio premium do nível ${levels}.` },
    );
    out.push(
      unknown.length
        ? { ok: false, text: `${unknown.length} cosmético(s) fora dos itens publicados.` }
        : { ok: true, text: "Todo cosmético da trilha está publicado." },
    );
    if (credits.length) out.push({ ok: false, text: "Há crédito antigo na trilha. Ele sai ao gravar." });
    if (dcOdd.length) out.push({ ok: false, text: "Há Dashi Coin grátis fora dos níveis 20 e 40." });
    if (above.length) out.push({ ok: false, text: "Há prêmio acima do último nível. Ele sai ao gravar." });
  }
  return out;
}
