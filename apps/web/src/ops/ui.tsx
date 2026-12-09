import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Row } from "./api";

/* ------------------------------------------------------------------ */
/* Datas e números                                                     */
/* ------------------------------------------------------------------ */

const nf = new Intl.NumberFormat("pt-BR");
export const fmt = (n: number) => nf.format(Math.round(n));

/** Número compacto para eixo (0 · 950 · 12 mil). */
export function compact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${nf.format(Math.round(n / 100_000) / 10)} mi`;
  if (Math.abs(n) >= 10_000) return `${nf.format(Math.round(n / 1000))} mil`;
  return nf.format(Math.round(n));
}

const dt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const dOnly = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

export const fmtDateTime = (iso: unknown) => (iso ? dt.format(new Date(String(iso))) : "—");
export const fmtDate = (iso: unknown) => (iso ? dOnly.format(new Date(String(iso))) : "—");

/** ISO → valor de <input type="datetime-local"> (hora local). */
export function toLocalInput(iso: unknown): string {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Valor do input (hora local) → ISO, ou null se vazio. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function relTime(iso: string, now = Date.now()): string {
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `há ${Math.floor(s / 3600)} h`;
  return fmtDateTime(iso);
}

/* ------------------------------------------------------------------ */
/* Estado de uma linha com janela (ao vivo / agendado / encerrado)     */
/* ------------------------------------------------------------------ */

export type Phase = "live" | "soon" | "ended" | "off" | "always";

export function phaseOf(row: Row, now = Date.now()): Phase {
  if (row.active === false) return "off";
  const s = row.starts_at ? Date.parse(String(row.starts_at)) : null;
  const e = row.ends_at ? Date.parse(String(row.ends_at)) : row.expires_at ? Date.parse(String(row.expires_at)) : null;
  if (s === null && e === null) return "always";
  if (s !== null && now < s) return "soon";
  if (e !== null && now >= e) return "ended";
  return "live";
}

const PHASE_LABEL: Record<Phase, string> = {
  live: "Ao vivo",
  soon: "Agendado",
  ended: "Encerrado",
  off: "Desligado",
  always: "Sempre",
};

export function PhasePill({ phase, label }: { phase: Phase; label?: string | undefined }) {
  const mod = phase === "live" || phase === "always" ? "live" : phase === "soon" ? "soon" : "off";
  return <span className={`ops-pill ops-pill--${mod}`}>{label ?? PHASE_LABEL[phase]}</span>;
}

/* ------------------------------------------------------------------ */
/* Estrutura                                                           */
/* ------------------------------------------------------------------ */

export function PageHead({
  kicker,
  title,
  sub,
  actions,
}: {
  kicker: string;
  title: string;
  sub?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="ops-head">
      <div>
        <span className="ops-kicker">{kicker}</span>
        <h1 className="ops-title">{title}</h1>
        {sub ? <p className="ops-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="ops-head__actions">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  meta,
  children,
  delay = 0,
}: {
  title?: string;
  meta?: ReactNode;
  children: ReactNode;
  delay?: number;
}) {
  return (
    <section className="ops-panel" style={{ animationDelay: `${delay}ms` }}>
      {title ? (
        <div className="ops-panel__head">
          <h2 className="ops-panel__title">{title}</h2>
          {meta ? <span className="ops-panel__meta">{meta}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ops-empty">
      <b>{title}</b>
      {children}
    </div>
  );
}

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path d={d} fill="currentColor" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Gaveta de edição                                                    */
/* ------------------------------------------------------------------ */

export function Drawer({
  kicker,
  title,
  onClose,
  onSave,
  saving,
  error,
  saveLabel = "Salvar",
  wide = false,
  children,
}: {
  kicker: string;
  title: string;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
  error: string | null;
  saveLabel?: string;
  /** Painel largo (editores com prévia ao lado). */
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  return createPortal(
    <div className="ops-drawer" role="dialog" aria-modal="true" aria-labelledby="ops-drawer-title">
      <button type="button" className="ops-drawer__scrim" aria-label="Fechar" onClick={() => !saving && onClose()} />
      <form
        className={`ops-drawer__panel${wide ? " is-wide" : ""}`}
        // Quem valida é o servidor: o erro volta no campo, no visual do painel.
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) onSave();
        }}
      >
        <header className="ops-drawer__head">
          <div>
            <span className="ops-kicker">{kicker}</span>
            <h2 id="ops-drawer-title" className="ops-title" style={{ fontSize: 34 }}>
              {title}
            </h2>
          </div>
          <button type="button" className="ops-x" aria-label="Fechar" onClick={onClose} disabled={saving}>
            <CloseIcon />
          </button>
        </header>
        <div className="ops-drawer__body">{children}</div>
        <footer className="ops-drawer__foot">
          {error ? (
            <span className="ops-drawer__err" role="alert">
              {error}
            </span>
          ) : null}
          <button type="button" className="ops-btn ops-btn--ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="ops-btn ops-btn--hot" disabled={saving}>
            {saving ? "Salvando…" : saveLabel}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Campos                                                              */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  bad,
  full,
  children,
}: {
  label: string;
  hint?: string;
  bad?: boolean;
  full?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`ops-field${bad ? " is-bad" : ""}${full ? " ops-form__full" : ""}`}>
      <span className="ops-field__label">{label}</span>
      {children}
      {hint ? <span className="ops-field__hint">{hint}</span> : null}
    </label>
  );
}

/** Grupo sem <label> (chips, listas): evita cliques "vazando" para o 1º botão. */
export function FieldGroup({
  label,
  hint,
  bad,
  children,
}: {
  label: string;
  hint?: string;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`ops-field ops-form__full${bad ? " is-bad" : ""}`} role="group" aria-label={label}>
      <span className="ops-field__label">{label}</span>
      {children}
      {hint ? <span className="ops-field__hint">{hint}</span> : null}
    </div>
  );
}

export function TextIn({
  value,
  onChange,
  disabled,
  placeholder,
  maxLength,
  area,
}: {
  value: unknown;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  area?: boolean;
}) {
  const v = value == null ? "" : String(value);
  return area ? (
    <textarea
      className="ops-input"
      value={v}
      disabled={disabled}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
    />
  ) : (
    <input
      className="ops-input"
      value={v}
      disabled={disabled}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function NumIn({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
}: {
  value: unknown;
  onChange: (v: number | "") => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <input
      className="ops-input"
      type="number"
      inputMode="decimal"
      value={value == null ? "" : String(value)}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
    />
  );
}

export function DateIn({ value, onChange }: { value: unknown; onChange: (iso: string | null) => void }) {
  // Estado local: enquanto digita, o valor parcial não vira null no meio do caminho.
  const [text, setText] = useState(toLocalInput(value));
  useEffect(() => setText(toLocalInput(value)), [value]);
  return (
    <input
      className="ops-input"
      type="datetime-local"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(fromLocalInput(e.target.value));
      }}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <select className="ops-input" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function Switch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`ops-switch${on ? " is-on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="ops-switch__track" aria-hidden />
      {label}
    </button>
  );
}

export const MODE_LABEL: Record<string, string> = {
  checkpoint: "CheckPoint",
  antidrone: "Anti-Drone",
  freeflight: "Voo livre",
  attack: "Ataque",
  targetpractice: "Tiro ao alvo",
  tvt: "TvT",
};

export const METRIC_LABEL: Record<string, string> = {
  matches: "Partidas",
  wins: "Vitórias",
  kills: "Abates/alvos",
  distinct_aircraft: "Aeronaves diferentes",
  distinct_modes: "Modos diferentes",
  special_objectives: "Objetivos especiais",
};

/** Seleção de modos (nenhum = todos). */
export function ModesPicker({
  value,
  modes,
  onChange,
}: {
  value: unknown;
  modes: string[];
  onChange: (v: string[] | null) => void;
}) {
  const sel = Array.isArray(value) ? (value as string[]) : [];
  return (
    <div className="ops-chips">
      <button
        type="button"
        className={`ops-chip${sel.length === 0 ? " is-on" : ""}`}
        onClick={() => onChange(null)}
      >
        Todos
      </button>
      {modes.map((m) => {
        const on = sel.includes(m);
        return (
          <button
            key={m}
            type="button"
            className={`ops-chip${on ? " is-on" : ""}`}
            aria-pressed={on}
            onClick={() => {
              const next = on ? sel.filter((x) => x !== m) : [...sel, m];
              onChange(next.length ? next : null);
            }}
          >
            {MODE_LABEL[m] ?? m}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Editor de recompensas (carta, prêmio final, casa do login)          */
/* ------------------------------------------------------------------ */

export interface RewardDraft {
  kind: string;
  amount?: number | "";
  itemId?: string;
  label?: string;
}

/** O que o painel pode dar: XP, DC e visual (crédito saiu na economia ideal). */
export const REWARD_KINDS: [string, string][] = [
  ["xp", "XP"],
  ["dc", "Dashi Coins"],
  ["season_xp", "XP temporada"],
  ["cosmetic", "Cosmético"],
];

/** Lista do formulário → JSON da API (sem campos vazios). */
export function cleanRewards(list: RewardDraft[]): Row[] {
  return list.map((r) =>
    r.kind === "cosmetic"
      ? { kind: r.kind, itemId: r.itemId ?? "", ...(r.label ? { label: r.label } : {}) }
      : { kind: r.kind, amount: r.amount === "" ? 0 : Number(r.amount ?? 0), ...(r.label ? { label: r.label } : {}) },
  );
}

export function RewardsEditor({
  value,
  onChange,
  items,
  max = 5,
}: {
  value: RewardDraft[];
  onChange: (v: RewardDraft[]) => void;
  items: { id: string; name: string }[];
  max?: number;
}) {
  const set = (i: number, patch: Partial<RewardDraft>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="ops-rewards">
      {value.length === 0 ? <span className="ops-field__hint">Sem recompensa (só mensagem).</span> : null}
      {value.map((r, i) => (
        <div key={i} className="ops-reward">
          <select
            className="ops-input"
            value={r.kind}
            onChange={(e) =>
              set(i, e.target.value === "cosmetic" ? { kind: "cosmetic", itemId: items[0]?.id ?? "" } : { kind: e.target.value })
            }
          >
            {REWARD_KINDS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {r.kind === "cosmetic" ? (
            <select className="ops-input" value={r.itemId ?? ""} onChange={(e) => set(i, { itemId: e.target.value })}>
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
              placeholder="Quantidade"
              value={r.amount ?? ""}
              onChange={(e) => set(i, { amount: e.target.value === "" ? "" : Number(e.target.value) })}
            />
          )}
          <input
            className="ops-input"
            placeholder="Texto (opcional)"
            maxLength={60}
            value={r.label ?? ""}
            onChange={(e) => set(i, { label: e.target.value })}
          />
          <button type="button" className="ops-rm" aria-label="Remover" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <CloseIcon />
          </button>
        </div>
      ))}
      {value.length < max ? (
        <button
          type="button"
          className="ops-btn ops-btn--ghost ops-btn--sm ops-rewards__add"
          onClick={() => onChange([...value, { kind: "xp", amount: 100 }])}
        >
          + Recompensa
        </button>
      ) : null}
    </div>
  );
}

/** Recompensa → texto curto para listas. */
export function rewardText(r: Row, items: { id: string; name: string }[]): string {
  if (r.label) return String(r.label);
  const n = fmt(Number(r.amount ?? 0));
  switch (r.kind) {
    case "credits":
      return `${n} CR`;
    case "dc":
      return `${n} DC`;
    case "xp":
      return `${n} XP`;
    case "season_xp":
      return `${n} XP temp.`;
    case "cosmetic":
      return items.find((i) => i.id === (r.itemId ?? r.item_id))?.name ?? String(r.itemId ?? r.item_id);
    default:
      return String(r.kind);
  }
}

export function toDrafts(v: unknown): RewardDraft[] {
  return Array.isArray(v)
    ? (v as Row[]).map((r) => ({
        kind: String(r.kind),
        ...(r.amount != null ? { amount: Number(r.amount) } : {}),
        ...(r.itemId ? { itemId: String(r.itemId) } : {}),
        ...(r.label ? { label: String(r.label) } : {}),
      }))
    : [];
}

const PRICE_RANGES: Record<"frame" | "emblem" | "decal" | "skin", Record<string, string>> = {
  frame: { common: "50–90", rare: "150–180", epic: "250–350", legendary: "450–600" },
  emblem: { common: "50–90", rare: "150–180", epic: "250–350", legendary: "450–600" },
  decal: { common: "50–100", rare: "150–200", epic: "300–400", legendary: "500–700" },
  skin: { common: "80–120", rare: "200–280", epic: "350–450", legendary: "600–800" },
};

/** Dica de faixa de preço em DC conforme tipo e raridade (100 DC ≈ R$ 4,90). */
export function priceSuggestionHint(kind: string, rarity: string): string {
  const k = kind === "skin" || kind === "decal" || kind === "frame" || kind === "emblem" ? kind : "emblem";
  const range = PRICE_RANGES[k][rarity] ?? PRICE_RANGES[k].common;
  return `Sugestão: ${range} DC · 0 = grátis.`;
}
