/**
 * O que a loja cobra em reais: pacotes de Dashi Coin e o Passe Premium.
 * O preço gravado aqui é o que o checkout da InfinitePay cobra.
 */
import { useState } from "react";
import { invalidField, opsApi, opsErrorText, type Row } from "./api";
import type { Ctx } from "./Sections";
import { Drawer, Empty, Field, FieldGroup, NumIn, PageHead, Panel, Switch, TextIn, fmt } from "./ui";

type MoneyItem = Ctx["state"]["shopItems"][number];

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function Prices({ ctx }: { ctx: Ctx }) {
  const items = (ctx.state.shopItems ?? []).filter((i) => i.section === "pack" || i.section === "pass");
  const [edit, setEdit] = useState<MoneyItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [creatingPass, setCreatingPass] = useState(false);
  const [confirmReset, setConfirmReset] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (item: MoneyItem) => {
    setBusy(item.id);
    try {
      const res = await opsApi.toggle("shop_items", item.id, !item.effective.active);
      ctx.setState(res.state);
      ctx.toast(`"${item.effective.name}" ${item.effective.active ? "saiu da loja" : "voltou à loja"}.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  const reset = async (item: MoneyItem) => {
    if (confirmReset !== item.id) {
      setConfirmReset(item.id);
      return;
    }
    setConfirmReset(null);
    setBusy(item.id);
    try {
      const res = await opsApi.resetShopItem(item.id);
      ctx.setState(res.state);
      ctx.toast(`"${item.effective.name}" apagado.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  const ordered = [...items.filter((i) => i.section === "pack"), ...items.filter((i) => i.section === "pass")];

  return (
    <>
      <PageHead
        kicker="Monetização · reais"
        title="Preços"
        sub="Pacotes de Dashi Coin e o passe premium. O valor gravado aqui é o que a loja cobra. Sem a linha no banco, o produto não existe."
        actions={
          <>
            {ordered.every((i) => i.section !== "pass") ? (
              <button type="button" className="ops-btn ops-btn--ghost" onClick={() => { setEdit(null); setCreating(false); setCreatingPass(true); }}>
                Pôr o passe à venda
              </button>
            ) : null}
            <button type="button" className="ops-btn ops-btn--hot" onClick={() => { setEdit(null); setCreating(true); setCreatingPass(false); }}>
              + Novo pacote
            </button>
          </>
        }
      />

      <Panel title="Cobranças em reais" meta={`${ordered.length} produtos`}>
        {ordered.length === 0 ? (
          <Empty title="Nenhum produto">Crie um pacote ou ponha o passe à venda. A loja só mostra o que está nesta lista.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Entrega</th>
                  <th className="num">Preço</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ordered.map((item) => {
                  const e = item.effective;
                  return (
                    <tr key={item.id} className={e.active ? "" : "is-off"}>
                      <td>
                        <span className="ops-cell-title">{e.name}</span>
                        <span className="ops-cell-id">{item.section === "pass" ? "Passe" : "Pacote de DC"} · {item.id}</span>
                      </td>
                      <td>
                        {item.section === "pass"
                          ? `Trilha premium · ou ${fmt(e.costDashiCoins ?? 0)} DC`
                          : `${fmt(e.dashiCoins ?? 0)} Dashi Coins${item.oneTime ? " · uma vez por conta" : ""}`}
                      </td>
                      <td className="num">{brl.format(e.priceBrl ?? 0)}</td>
                      <td>
                        <span className={`ops-pill ${e.active ? "ops-pill--live" : "ops-pill--off"}`}>
                          {e.active ? "À venda" : "Fora da loja"}
                        </span>
                      </td>
                      <td className="actions">
                        <button type="button" className="ops-link" disabled={busy === item.id} onClick={() => setEdit(item)}>
                          Editar
                        </button>
                        <button type="button" className="ops-link ops-link--danger" disabled={busy === item.id} onClick={() => void toggle(item)}>
                          {e.active ? "Tirar da loja" : "Pôr à venda"}
                        </button>
                        <button
                          type="button"
                          className="ops-link ops-link--danger"
                          disabled={busy === item.id}
                          onClick={() => void reset(item)}
                          onBlur={() => setConfirmReset(null)}
                        >
                          {confirmReset === item.id ? "Apagar?" : "Apagar"}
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

      {edit ? <PriceEditor ctx={ctx} item={edit} onClose={() => setEdit(null)} /> : null}
      {creating ? <PackCreator ctx={ctx} onClose={() => setCreating(false)} /> : null}
      {creatingPass ? <PassCreator ctx={ctx} onClose={() => setCreatingPass(false)} /> : null}
    </>
  );
}

/** Id livre no formato dc_…, pulando pacotes que já existem. */
function freePackId(coins: number, taken: Set<string>): string {
  const base = `dc_${Math.max(1, Math.round(coins) || 1)}`;
  if (!taken.has(base)) return base.slice(0, 40);
  for (let n = 2; n < 100; n++) {
    const id = `${base}_${n}`.slice(0, 40);
    if (!taken.has(id)) return id;
  }
  return `dc_${Date.now().toString(36)}`.slice(0, 40);
}

function cleanPackId(raw: string): string {
  let s = raw.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "");
  s = s.replace(/_+/g, "_").replace(/^_+/, "");
  if (!s.startsWith("dc_")) s = `dc_${s.replace(/^dc_?/, "")}`;
  return s.slice(0, 40);
}

function PackCreator({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const taken = new Set((ctx.state.shopItems ?? []).map((i) => i.id));
  const [coins, setCoins] = useState(500);
  const [name, setName] = useState("500 DC");
  const [nameLock, setNameLock] = useState(false);
  const [price, setPrice] = useState<number | "">(15);
  const [packId, setPackId] = useState(() => freePackId(500, taken));
  const [idLock, setIdLock] = useState(false);
  const [once, setOnce] = useState(false);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);

  const onCoins = (v: number | "") => {
    const next = v === "" ? 0 : Math.round(v);
    setCoins(next);
    if (!nameLock) setName(next > 0 ? `${fmt(next)} DC` : "");
    if (!idLock && next > 0) setPackId(freePackId(next, taken));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setBad(null);
    try {
      const res = await opsApi.saveShopItem({
        create: true,
        kind: "pack",
        id: packId,
        name,
        dashi_coins: coins,
        price_brl: price,
        one_time: once,
        active,
      });
      ctx.setState(res.state);
      ctx.toast(`Pacote "${name}" criado.`);
      onClose();
    } catch (err) {
      setBad(invalidField(err));
      setError(opsErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      kicker="Novo pacote de DC"
      title={name || "Novo pacote"}
      saving={saving}
      error={error}
      saveLabel="Criar pacote"
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Nome na loja" bad={bad === "name"} hint="Como o pacote aparece para o jogador." full>
          <TextIn
            value={name}
            maxLength={40}
            onChange={(v) => {
              setNameLock(true);
              setName(v);
            }}
          />
        </Field>
        <Field label="Dashi Coin entregues" bad={bad === "dashi_coins"} hint="Quantidade creditada quando o pagamento confirma.">
          <NumIn value={coins || ""} min={1} max={100000} onChange={onCoins} />
        </Field>
        <Field label="Preço (R$)" bad={bad === "price_brl"} hint="Mínimo R$ 1,00. É o valor que a InfinitePay cobra.">
          <NumIn value={price} min={1} max={2000} step={0.01} onChange={(v) => setPrice(v === "" ? "" : Math.round(v * 100) / 100)} />
        </Field>
        <Field label="Identificador" bad={bad === "id"} hint="Começa com dc_. Não dá para mudar depois. Não use o id de um pacote que já existe." full>
          <TextIn
            value={packId}
            maxLength={40}
            onChange={(v) => {
              setIdLock(true);
              setPackId(cleanPackId(v));
            }}
          />
        </Field>
        <FieldGroup label="Uma vez por conta" hint="Quem já comprou não vê o pacote de novo. O pacote inicial usa isso.">
          <Switch on={once} onChange={setOnce} label={once ? "Uma compra por conta" : "Pode comprar de novo"} />
        </FieldGroup>
        <FieldGroup label="Na loja" hint="Fora da loja o pacote some e não pode ser comprado.">
          <Switch on={active} onChange={setActive} label={active ? "À venda" : "Fora da loja"} />
        </FieldGroup>
      </div>
    </Drawer>
  );
}

function PassCreator({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [name, setName] = useState("Passe Premium");
  const [price, setPrice] = useState<number | "">(24.9);
  const [dc, setDc] = useState<number | "">(800);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    setBad(null);
    try {
      const res = await opsApi.saveShopItem({
        create: true,
        kind: "pass",
        id: "premium_pass",
        name,
        price_brl: price,
        cost_dc: dc,
        active,
      });
      ctx.setState(res.state);
      ctx.toast(`Passe "${name}" à venda.`);
      onClose();
    } catch (err) {
      setBad(invalidField(err));
      setError(opsErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      kicker="Passe da temporada"
      title={name || "Passe Premium"}
      saving={saving}
      error={error}
      saveLabel="Pôr à venda"
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Nome na loja" bad={bad === "name"} hint="O identificador fica premium_pass, o desbloqueio da trilha." full>
          <TextIn value={name} maxLength={40} onChange={setName} />
        </Field>
        <Field label="Preço (R$)" bad={bad === "price_brl"} hint="Mínimo R$ 1,00. É o valor que a InfinitePay cobra.">
          <NumIn value={price} min={1} max={2000} step={0.01} onChange={(v) => setPrice(v === "" ? "" : Math.round(v * 100) / 100)} />
        </Field>
        <Field label="Preço em Dashi Coin" bad={bad === "cost_dc"} hint="Compra direta, sem cartão.">
          <NumIn value={dc} min={1} max={100000} onChange={(v) => setDc(v === "" ? "" : Math.round(v))} />
        </Field>
        <FieldGroup label="Na loja" hint="Fora da loja o passe some e não pode ser comprado.">
          <Switch on={active} onChange={setActive} label={active ? "À venda" : "Fora da loja"} />
        </FieldGroup>
      </div>
    </Drawer>
  );
}

function PriceEditor({ ctx, item, onClose }: { ctx: Ctx; item: MoneyItem; onClose: () => void }) {
  const pass = item.section === "pass";
  const e = item.effective;
  const [d, setD] = useState<Row>({
    id: item.id,
    name: e.name,
    dashi_coins: e.dashiCoins ?? "",
    cost_dc: e.costDashiCoins ?? "",
    price_brl: e.priceBrl ?? "",
    one_time: item.oneTime === true,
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
      const body: Row = pass
        ? { id: d.id, kind: "pass", name: d.name, price_brl: d.price_brl, cost_dc: d.cost_dc, active: d.active }
        : { id: d.id, kind: "pack", name: d.name, dashi_coins: d.dashi_coins, price_brl: d.price_brl, one_time: d.one_time === true, active: d.active };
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

  const stored = "Gravado neste produto. Apagar tira da loja.";

  return (
    <Drawer
      kicker={pass ? `Passe · ${item.id}` : `Pacote de DC · ${item.id}`}
      title={String(d.name || item.name)}
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Nome na loja" bad={bad === "name"} hint={stored} full>
          <TextIn value={d.name} maxLength={40} onChange={(v) => set("name", v)} />
        </Field>
        <Field label="Preço (R$)" bad={bad === "price_brl"} hint="Mínimo R$ 1,00. É o valor que a InfinitePay cobra.">
          <NumIn value={d.price_brl} min={1} max={2000} step={0.01} onChange={(v) => set("price_brl", v === "" ? "" : Math.round(v * 100) / 100)} />
        </Field>
        {pass ? (
          <Field label="Preço em Dashi Coin" bad={bad === "cost_dc"} hint="Compra direta, sem cartão.">
            <NumIn value={d.cost_dc} min={1} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
          </Field>
        ) : (
          <>
            <Field label="Dashi Coin entregues" bad={bad === "dashi_coins"} hint="Quantidade creditada quando o pagamento confirma.">
              <NumIn value={d.dashi_coins} min={1} max={100000} onChange={(v) => set("dashi_coins", v === "" ? "" : Math.round(v))} />
            </Field>
            <FieldGroup label="Uma vez por conta" hint="Quem já comprou não vê o pacote de novo.">
              <Switch on={d.one_time === true} onChange={(v) => set("one_time", v)} label={d.one_time === true ? "Uma compra por conta" : "Pode comprar de novo"} />
            </FieldGroup>
          </>
        )}
        <FieldGroup label="Na loja" hint="Fora da loja o produto some e não pode ser comprado.">
          <Switch on={d.active !== false} onChange={(v) => set("active", v)} label={d.active !== false ? "À venda" : "Fora da loja"} />
        </FieldGroup>
        <p className="ops-form__full ops-field__hint">
          {pass
            ? "O real abre o checkout da InfinitePay. O valor em Dashi Coin é a compra direta, sem cartão."
            : "Este valor em reais é o que a InfinitePay cobra pelo pacote."}
        </p>
      </div>
    </Drawer>
  );
}
