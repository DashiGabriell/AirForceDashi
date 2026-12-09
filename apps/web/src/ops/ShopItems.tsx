/**
 * Itens da loja: todo item à venda no jogo num só lugar.
 * - Cosméticos e premium do código: nome, raridade, preço e à venda.
 * - Pacotes de Dashi Coin: nome, DC entregues, preço em R$ e à venda.
 * - Skins publicadas: ligar/desligar aqui; pintura, nome e preço na aba Skins.
 * O que muda fica em afd_shop_items; "Restaurar padrão" volta ao código.
 */
import { useMemo, useState } from "react";
import { invalidField, opsApi, opsErrorText, type Row } from "./api";
import type { Ctx } from "./Sections";
import { Drawer, Empty, Field, FieldGroup, NumIn, PageHead, Panel, Select, Switch, TextIn, fmt, priceSuggestionHint } from "./ui";

type AdminShopItem = Ctx["state"]["shopItems"][number];
type Section = "all" | "cosmetic" | "premium" | "pack" | "pass" | "skin" | "frame";
type Status = "all" | "on" | "off" | "edited";

const SECTION_LABEL: Record<Exclude<Section, "all">, string> = {
  cosmetic: "Cosméticos",
  premium: "Premium",
  pack: "Pacotes de DC",
  pass: "Passe",
  skin: "Skins publicadas",
  frame: "Molduras e emblemas",
};

const KIND_LABEL: Record<string, string> = {
  emblem: "Emblema",
  skin: "Pintura",
  decal: "Decalque",
  frame: "Moldura",
  effect: "Efeito",
  pack: "Pacote de DC",
  pass: "Passe",
};

const RARITY: [string, string][] = [
  ["common", "Comum"],
  ["rare", "Rara"],
  ["epic", "Épica"],
  ["legendary", "Lendária"],
];
const RARITY_LABEL = Object.fromEntries(RARITY) as Record<string, string>;

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Linha única da tabela: item do código ou skin publicada. */
interface ListItem {
  id: string;
  section: Exclude<Section, "all">;
  kind: string;
  name: string;
  rarity?: string;
  price: string;
  active: boolean;
  edited: boolean;
  custom: boolean;
  source: AdminShopItem | Row;
}

function fromCode(i: AdminShopItem): ListItem {
  const e = i.effective;
  return {
    id: i.id,
    section: i.section,
    kind: i.kind,
    name: e.name,
    ...(e.rarity ? { rarity: e.rarity } : {}),
    price:
      i.section === "pack"
        ? `${fmt(e.dashiCoins ?? 0)} DC · ${brl.format(e.priceBrl ?? 0)}`
        : `${fmt(e.costDashiCoins ?? 0)} DC`,
    active: e.active,
    edited: i.section !== "pack" && !!i.override && (Object.entries(i.override).some(([k, v]) => !["id", "active", "created_at"].includes(k) && v != null) || i.override.active === false),
    custom: i.section === "pack",
    source: i,
  };
}

function fromFrame(r: Row): ListItem {
  return {
    id: String(r.id),
    section: "frame",
    kind: String(r.kind),
    name: String(r.name),
    rarity: String(r.rarity),
    price: `${fmt(Number(r.cost_dc))} DC`,
    active: r.active !== false,
    edited: false,
    custom: false,
    source: r,
  };
}

function fromSkin(r: Row): ListItem {
  return {
    id: String(r.id),
    section: "skin",
    kind: "skin",
    name: String(r.name),
    rarity: String(r.rarity),
    price: `${fmt(Number(r.cost_dc))} DC`,
    active: r.active !== false,
    edited: false,
    custom: false,
    source: r,
  };
}

export function ShopItems({ ctx }: { ctx: Ctx }) {
  const [section, setSection] = useState<Section>("all");
  const [status, setStatus] = useState<Status>("all");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<AdminShopItem | null>(null);
  const [confirmReset, setConfirmReset] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const all = useMemo<ListItem[]>(
    () => [
      ...(ctx.state.shopItems ?? []).filter((i) => i.section !== "pass").map(fromCode),
      ...(ctx.state.rows.skins ?? []).map(fromSkin),
      ...(ctx.state.rows.cosmetics ?? []).map(fromFrame),
    ],
    [ctx.state],
  );
  const needle = q.trim().toLowerCase();
  const list = all.filter(
    (i) =>
      (section === "all" || i.section === section) &&
      (status === "all" || (status === "on" ? i.active : status === "off" ? !i.active : i.edited)) &&
      (!needle || i.name.toLowerCase().includes(needle) || i.id.toLowerCase().includes(needle)),
  );
  const count = (s: Section) => (s === "all" ? all.length : all.filter((i) => i.section === s).length);

  const toggle = async (i: ListItem) => {
    setBusy(i.id);
    try {
      const res = await opsApi.toggle(i.section === "skin" ? "skins" : i.section === "frame" ? "cosmetics" : "shop_items", i.id, !i.active);
      ctx.setState(res.state);
      ctx.toast(`"${i.name}" ${i.active ? "saiu da loja" : "voltou à loja"}.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  const reset = async (i: ListItem) => {
    if (confirmReset !== i.id) {
      setConfirmReset(i.id);
      return;
    }
    setConfirmReset(null);
    setBusy(i.id);
    try {
      const res = await opsApi.resetShopItem(i.id);
      ctx.setState(res.state);
      ctx.toast(i.custom ? `"${i.name}" apagado.` : `"${i.name}" voltou ao padrão.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  const onSale = all.filter((i) => i.active).length;
  const edited = all.filter((i) => i.edited).length;

  return (
    <>
      <PageHead
        kicker="Monetização · catálogo"
        title="Itens da loja"
        sub="Todo item à venda no jogo. Edite nome, raridade e preço, tire da loja ou volte ao padrão do código. Quem já comprou um item continua com ele."
      />

      <div className="si-kpis">
        <div className="si-kpi">
          <span>No catálogo</span>
          <b>{fmt(all.length)}</b>
        </div>
        <div className="si-kpi">
          <span>À venda</span>
          <b>{fmt(onSale)}</b>
        </div>
        <div className="si-kpi">
          <span>Fora da loja</span>
          <b>{fmt(all.length - onSale)}</b>
        </div>
        <div className="si-kpi">
          <span>Editados</span>
          <b>{fmt(edited)}</b>
        </div>
      </div>

      <div className="ops-filters">
        <form className="ops-search" onSubmit={(e) => e.preventDefault()}>
          <label className="ops-filter">
            <span className="ops-filter__label">Buscar</span>
            <input className="ops-input" placeholder="Nome ou id" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
          </label>
        </form>
        <div className="ops-filter">
          <span className="ops-filter__label">Categoria</span>
          <div className="ops-chiprow" role="group" aria-label="Categoria">
            {(["all", "cosmetic", "premium", "pack", "skin", "frame"] as Section[]).map((s) => (
              <button key={s} type="button" className={`ops-chip${section === s ? " is-on" : ""}`} aria-pressed={section === s} onClick={() => setSection(s)}>
                {s === "all" ? "Todos" : SECTION_LABEL[s]} <span className="si-count">{count(s)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="ops-filter">
          <span className="ops-filter__label">Situação</span>
          <div className="ops-chiprow" role="group" aria-label="Situação">
            {(
              [
                ["all", "Todas"],
                ["on", "À venda"],
                ["off", "Fora da loja"],
                ["edited", "Editados"],
              ] as [Status, string][]
            ).map(([s, label]) => (
              <button key={s} type="button" className={`ops-chip${status === s ? " is-on" : ""}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <Panel title="Catálogo" meta={`${list.length} de ${all.length}`}>
        {list.length === 0 ? (
          <Empty title="Nenhum item">Mude os filtros ou a busca.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table si-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Categoria</th>
                  <th>Raridade</th>
                  <th className="num">Preço</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((i) => (
                  <tr key={`${i.section}:${i.id}`} className={i.active ? "" : "is-off"}>
                    <td>
                      <span className="ops-cell-title">
                        {i.name} {i.edited ? <span className="ops-pill ops-pill--soon">Editado</span> : null}
                      </span>
                      <span className="ops-cell-id">{i.id}</span>
                    </td>
                    <td>
                      <span className="si-cat">{SECTION_LABEL[i.section]}</span>
                      <span className="ops-cell-id">{KIND_LABEL[i.kind] ?? i.kind}</span>
                    </td>
                    <td>{i.rarity ? <span className={`si-rarity si-rarity--${i.rarity}`}>{RARITY_LABEL[i.rarity] ?? i.rarity}</span> : "—"}</td>
                    <td className="num">{i.price}</td>
                    <td>
                      <span className={`ops-pill ${i.active ? "ops-pill--live" : "ops-pill--off"}`}>{i.active ? "À venda" : "Fora da loja"}</span>
                    </td>
                    <td className="actions">
                      {i.section === "skin" ? (
                        <a className="ops-link" href="#skins">
                          Editar em Skins
                        </a>
                      ) : i.section === "frame" ? (
                        <a className="ops-link" href="#cosmetics">
                          Editar em Cosméticos
                        </a>
                      ) : (
                        <button type="button" className="ops-link" disabled={busy === i.id} onClick={() => setEdit(i.source as AdminShopItem)}>
                          Editar
                        </button>
                      )}
                      <button type="button" className="ops-link ops-link--danger" disabled={busy === i.id} onClick={() => void toggle(i)}>
                        {i.active ? "Tirar da loja" : "Pôr à venda"}
                      </button>
                      {i.section !== "skin" && i.section !== "frame" && (i.custom || (i.source as AdminShopItem).override) ? (
                        <button
                          type="button"
                          className={`ops-link${i.custom ? " ops-link--danger" : ""}`}
                          disabled={busy === i.id}
                          onClick={() => void reset(i)}
                          onBlur={() => setConfirmReset(null)}
                        >
                          {confirmReset === i.id ? (i.custom ? "Apagar?" : "Confirmar?") : i.custom ? "Apagar" : "Restaurar"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {edit ? <ItemEditor ctx={ctx} item={edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function ItemEditor({ ctx, item, onClose }: { ctx: Ctx; item: AdminShopItem; onClose: () => void }) {
  const pack = item.section === "pack";
  const e = item.effective;
  const [d, setD] = useState<Row>({
    id: item.id,
    name: e.name,
    rarity: e.rarity ?? "",
    cost_dc: e.costDashiCoins ?? "",
    dashi_coins: e.dashiCoins ?? "",
    price_brl: e.priceBrl ?? "",
    active: e.active,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setD((r) => ({ ...r, [k]: v }));

  const save = async () => {
    setSaving(true);
    setError(null);
    setBad(null);
    try {
      const body: Row = pack
        ? { id: d.id, kind: "pack", name: d.name, dashi_coins: d.dashi_coins, price_brl: d.price_brl, one_time: item.oneTime === true, active: d.active }
        : { id: d.id, name: d.name, rarity: d.rarity, cost_dc: d.cost_dc, active: d.active };
      const res = await opsApi.saveShopItem(body);
      ctx.setState(res.state);
      ctx.toast(`"${String(d.name)}" salvo.`);
      onClose();
    } catch (err) {
      setBad(invalidField(err));
      setError(opsErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  const def = (v: unknown) => `Padrão: ${String(v)}`;

  return (
    <Drawer
      kicker={`${SECTION_LABEL[item.section]} · ${KIND_LABEL[item.kind] ?? item.kind} · ${item.id}`}
      title={String(d.name || item.name)}
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Nome na loja" bad={bad === "name"} hint={item.section === "pack" ? "Como o pacote aparece para o jogador." : def(item.name)} full>
          <TextIn value={d.name} maxLength={40} onChange={(v) => set("name", v)} />
        </Field>
        {pack ? (
          <>
            <Field label="Dashi Coin entregues" bad={bad === "dashi_coins"} hint="Quantidade creditada no pagamento.">
              <NumIn value={d.dashi_coins} min={1} max={100000} onChange={(v) => set("dashi_coins", v === "" ? "" : Math.round(v))} />
            </Field>
            <Field label="Preço (R$)" bad={bad === "price_brl"} hint="Mínimo R$ 1,00. É o valor que a InfinitePay cobra.">
              <NumIn value={d.price_brl} min={1} max={2000} step={0.01} onChange={(v) => set("price_brl", v === "" ? "" : Math.round(v * 100) / 100)} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Raridade" bad={bad === "rarity"} hint={def(RARITY_LABEL[item.rarity ?? ""] ?? "—")}>
              <Select value={String(d.rarity)} onChange={(v) => set("rarity", v)} options={RARITY} />
            </Field>
            <Field label="Preço (Dashi Coin)" bad={bad === "cost_dc"} hint={`${def(fmt(item.costDashiCoins ?? 0))} · ${priceSuggestionHint(item.kind, String(d.rarity))}`}>
              <NumIn value={d.cost_dc} min={0} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
            </Field>
          </>
        )}
        <FieldGroup label="Na loja" hint="Fora da loja: some da vitrine e não pode ser comprado. Quem já tem continua com o item.">
          <Switch on={d.active !== false} onChange={(v) => set("active", v)} label={d.active !== false ? "À venda" : "Fora da loja"} />
        </FieldGroup>
        {item.section !== "pack" ? (
          <p className="ops-form__full ops-field__hint">O preço vale na loja e é a base dos descontos da vitrine do dia.</p>
        ) : (
          <p className="ops-form__full ops-field__hint">O preço em reais abre o checkout da InfinitePay. O pacote só existe enquanto esta linha estiver no banco.</p>
        )}
      </div>
    </Drawer>
  );
}
