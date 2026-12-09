/**
 * Pacotes de skins e cosméticos (comprados só com Dashi Coins).
 * Cada pacote reúne de 2 a 8 peças publicadas no banco, na ordem da vitrine.
 */
import {
  BUNDLE_COVER,
  BUNDLE_MAX_ITEMS,
  BUNDLE_MIN_ITEMS,
  BUNDLE_NAME_MAX,
  checkBundleCover,
  cosmeticsFromRows,
  readPng,
  skinsFromRows,
  type BundleCoverProblem,
} from "@afd/economy";
import { useMemo, useRef, useState } from "react";
import { apiUrl, invalidField, opsApi, opsErrorText, type Row } from "./api";
import { fileToDataUrl } from "./skinsApi";
import type { Ctx } from "./Sections";
import { Drawer, Empty, Field, FieldGroup, NumIn, PageHead, Panel, Select, Switch, TextIn, fmt } from "./ui";

const RARITY: [string, string][] = [
  ["common", "Comum"],
  ["rare", "Raro"],
  ["epic", "Épico"],
  ["legendary", "Lendário"],
];

const RARITY_LABEL: Record<string, string> = Object.fromEntries(RARITY);

interface PublishedPiece {
  id: string;
  name: string;
  kindLabel: string;
  costDc: number;
}

function publishedPieces(rows: Ctx["state"]["rows"]): PublishedPiece[] {
  const skins = skinsFromRows((rows.skins ?? []).map((r) => (r.active === false ? { ...r, active: true } : r))).skins;
  const cosmetics = cosmeticsFromRows(rows.cosmetics ?? []).cosmetics;
  const kindLabel: Record<string, string> = { frame: "Moldura", emblem: "Emblema", decal: "Decalque" };
  return [
    ...skins.map((s) => ({ id: s.id, name: s.name, kindLabel: "Skin", costDc: s.costDashiCoins })),
    ...cosmetics.map((c) => ({ id: c.id, name: c.name, kindLabel: kindLabel[c.kind] ?? "Cosmético", costDc: c.costDashiCoins })),
  ].sort((a, b) => a.name.localeCompare(b.name, "pt"));
}

const COVER_MSG: Record<BundleCoverProblem, string> = {
  too_large: `Arquivo maior que ${BUNDLE_COVER.maxFileBytes / (1024 * 1024)} MB. Comprima o PNG.`,
  not_png: "Não é PNG. Exporte como PNG.",
  aspect: `Proporção fora de 16:9. Use ${BUNDLE_COVER.width} × ${BUNDLE_COVER.height} px.`,
  too_small: `Menor que ${BUNDLE_COVER.minWidth} × ${BUNDLE_COVER.minHeight} px.`,
  too_big: `Maior que ${BUNDLE_COVER.maxWidth} × ${BUNDLE_COVER.maxHeight} px. Reduza para ${BUNDLE_COVER.width} × ${BUNDLE_COVER.height} px.`,
};

function piecesOfBundle(bundleId: string, itemRows: Row[]): string[] {
  return itemRows
    .filter((r) => String(r.bundle_id) === bundleId)
    .slice()
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
    .map((r) => String(r.item_id));
}

function slugFromName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return `kit_${base || "pacote"}`;
}

export function Bundles({ ctx }: { ctx: Ctx }) {
  const pieces = useMemo(() => publishedPieces(ctx.state.rows), [ctx.state.rows]);
  const pieceMap = useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);
  const bundles = useMemo(
    () =>
      [...(ctx.state.rows.bundles ?? [])].sort((a, b) =>
        String(a.name ?? "").localeCompare(String(b.name ?? ""), "pt"),
      ),
    [ctx.state.rows.bundles],
  );
  const itemRows = ctx.state.rows.bundle_items ?? [];

  const [edit, setEdit] = useState<{ row: Row | null; items: string[] } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (row: Row) => {
    const id = String(row.id);
    const active = row.active !== false;
    setBusy(id);
    try {
      const res = await opsApi.toggle("bundles", id, !active);
      ctx.setState(res.state);
      ctx.toast(`"${String(row.name)}" ${active ? "saiu da loja" : "voltou à loja"}.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (row: Row) => {
    const id = String(row.id);
    if (confirmDel !== id) {
      setConfirmDel(id);
      return;
    }
    setConfirmDel(null);
    setBusy(id);
    try {
      const res = await opsApi.deleteBundle(id);
      ctx.setState(res.state);
      ctx.toast(`Pacote "${String(row.name)}" apagado.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHead
        kicker="Loja · Conjuntos"
        title="Pacotes"
        sub="Conjuntos de skins e cosméticos publicados, comprados só com Dashi Coins. Apagar remove o pacote da loja; quem já comprou mantém as peças."
        actions={
          <button
            type="button"
            className="ops-btn ops-btn--hot"
            onClick={() => setEdit({ row: null, items: [] })}
          >
            + Novo pacote
          </button>
        }
      />

      <Panel title="Pacotes cadastrados" meta={`${bundles.length} pacote(s)`}>
        {bundles.length === 0 ? (
          <Empty title="Nenhum pacote ainda">
            Crie um pacote combinando de {BUNDLE_MIN_ITEMS} a {BUNDLE_MAX_ITEMS} skins ou cosméticos publicados.
          </Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Pacote</th>
                  <th>Peças</th>
                  <th className="num">Avulso</th>
                  <th className="num">Preço</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bundles.map((row) => {
                  const id = String(row.id);
                  const active = row.active !== false;
                  const ids = piecesOfBundle(id, itemRows);
                  const missing = ids.filter((pid) => !pieceMap.has(pid));
                  const sumDc = ids.reduce((s, pid) => s + (pieceMap.get(pid)?.costDc ?? 0), 0);
                  const costDc = Number(row.cost_dc ?? 0);
                  const off = sumDc > 0 && costDc < sumDc ? Math.round((1 - costDc / sumDc) * 100) : 0;
                  return (
                    <tr key={id} className={active ? "" : "is-off"}>
                      <td>
                        {row.cover_url ? (
                          <img
                            src={apiUrl(String(row.cover_url))}
                            alt=""
                            style={{ display: "block", width: 96, aspectRatio: "16 / 9", objectFit: "cover", marginBottom: 6 }}
                          />
                        ) : null}
                        <strong>{String(row.name)}</strong>
                        <div className="ops-sub">
                          {RARITY_LABEL[String(row.rarity)] ?? String(row.rarity)} · <code>{id}</code>
                        </div>
                      </td>
                      <td>
                        <div>
                          {ids.map((pid) => pieceMap.get(pid)?.name ?? pid).join(", ") || "—"}
                        </div>
                        {missing.length > 0 ? (
                          <div className="ops-sub" style={{ color: "var(--c-red-hot)" }}>
                            {missing.length} peça(s) fora dos publicados — pacote pausado na loja
                          </div>
                        ) : null}
                      </td>
                      <td className="num">{fmt(sumDc)} DC</td>
                      <td className="num">
                        <strong>{fmt(costDc)} DC</strong>
                        {off > 0 ? <div className="ops-sub">-{off}%</div> : null}
                      </td>
                      <td>
                        <Switch
                          on={active}
                          onChange={() => {
                            if (busy !== id) void toggle(row);
                          }}
                          label={active ? "À venda" : "Fora da loja"}
                        />
                      </td>
                      <td className="ops-acts">
                        <button
                          type="button"
                          className="ops-btn ops-btn--ghost ops-btn--sm"
                          onClick={() => setEdit({ row, items: ids })}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="ops-btn ops-btn--ghost ops-btn--sm"
                          disabled={busy === id}
                          onClick={() => void remove(row)}
                        >
                          {confirmDel === id ? "Confirmar?" : "Apagar"}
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
        <BundleDrawer
          ctx={ctx}
          row={edit.row}
          initialItems={edit.items}
          pieces={pieces}
          pieceMap={pieceMap}
          onClose={() => setEdit(null)}
        />
      ) : null}
    </>
  );
}

function BundleDrawer({
  ctx,
  row,
  initialItems,
  pieces,
  pieceMap,
  onClose,
}: {
  ctx: Ctx;
  row: Row | null;
  initialItems: string[];
  pieces: PublishedPiece[];
  pieceMap: Map<string, PublishedPiece>;
  onClose: () => void;
}) {
  const isNew = !row;
  const [name, setName] = useState(row ? String(row.name ?? "") : "");
  const [id, setId] = useState(row ? String(row.id ?? "") : "kit_");
  const [idTouched, setIdTouched] = useState(!isNew);
  const [rarity, setRarity] = useState(row ? String(row.rarity ?? "epic") : "epic");
  const [costDc, setCostDc] = useState<number | "">(row ? Number(row.cost_dc ?? 0) : "");
  const [active, setActive] = useState(row ? row.active !== false : true);
  const [selected, setSelected] = useState<string[]>(initialItems);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  /** Capa nova escolhida no disco (ainda não enviada). */
  const [cover, setCover] = useState<{
    name: string;
    dataUrl: string;
    previewUrl: string;
    width: number;
    height: number;
    kb: number;
  } | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);
  const savedCover = row?.cover_url ? String(row.cover_url) : null;
  const shownCover = cover?.previewUrl ?? (savedCover && !removeCover ? apiUrl(savedCover) : null);

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    setCoverError(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = checkBundleCover(bytes);
    if (problem) {
      setCoverError(COVER_MSG[problem]);
      return;
    }
    const png = readPng(bytes)!;
    setCover({
      name: file.name,
      dataUrl: await fileToDataUrl(file),
      previewUrl: URL.createObjectURL(file),
      width: png.width,
      height: png.height,
      kb: Math.round(bytes.length / 1024),
    });
    setRemoveCover(false);
  };

  const available = pieces.filter((p) => !selected.includes(p.id));
  const sumDc = selected.reduce((s, pid) => s + (pieceMap.get(pid)?.costDc ?? 0), 0);
  const numCost = typeof costDc === "number" ? costDc : 0;
  const discount = sumDc > 0 && numCost > 0 && numCost < sumDc ? Math.round((1 - numCost / sumDc) * 100) : 0;

  const addPiece = (pid: string) => {
    if (!pid || selected.includes(pid) || selected.length >= BUNDLE_MAX_ITEMS) return;
    setSelected((prev) => [...prev, pid]);
    setPick("");
  };

  const move = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= selected.length) return;
    setSelected((prev) => {
      const copy = [...prev];
      const tmp = copy[idx]!;
      copy[idx] = copy[next]!;
      copy[next] = tmp;
      return copy;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setBadField(null);
    try {
      const res = await opsApi.saveBundle(
        {
          id: id.trim(),
          name: name.trim(),
          rarity,
          cost_dc: costDc === "" ? 0 : Number(costDc),
          active,
          items: selected,
          ...(removeCover ? { remove_cover: true } : {}),
        },
        cover ? { cover: cover.dataUrl } : {},
      );
      ctx.setState(res.state);
      ctx.toast(isNew ? `Pacote "${name.trim()}" criado.` : `Pacote "${name.trim()}" salvo.`);
      onClose();
    } catch (e) {
      setError(opsErrorText(e));
      setBadField(invalidField(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      kicker="Loja · Pacote"
      title={isNew ? "Novo pacote" : `Editar ${String(row.name)}`}
      onClose={onClose}
      onSave={() => void save()}
      saving={saving}
      error={error}
      saveLabel={isNew ? "Criar pacote" : "Salvar pacote"}
    >
      <FieldGroup label="Identidade">
        <Field label="Nome" bad={badField === "name"}>
          <TextIn
            value={name}
            maxLength={BUNDLE_NAME_MAX}
            placeholder="Ex.: Conjunto Tempestade"
            onChange={(v) => {
              setName(v);
              if (isNew && !idTouched) setId(slugFromName(v));
            }}
          />
        </Field>
        <Field label="Identificador" hint="Começa com kit_ (ex.: kit_tempestade)." bad={badField === "id"}>
          <TextIn
            value={id}
            maxLength={52}
            disabled={!isNew}
            onChange={(v) => {
              setIdTouched(true);
              setId(v);
            }}
          />
        </Field>
        <Field label="Raridade" bad={badField === "rarity"}>
          <Select value={rarity} options={RARITY} onChange={setRarity} />
        </Field>
      </FieldGroup>

      <FieldGroup label="Preço em Dashi Coins">
        <Field
          label="Preço do pacote (DC)"
          hint={
            sumDc > 0
              ? `Soma avulsa: ${fmt(sumDc)} DC${discount > 0 ? ` (${discount}% de desconto)` : ""}`
              : "Adicione as peças para ver a soma avulsa."
          }
          bad={badField === "cost_dc"}
        >
          <NumIn value={costDc} min={1} max={100_000} onChange={setCostDc} />
        </Field>
        <Field label="Situação">
          <Switch on={active} onChange={setActive} label={active ? "À venda na loja" : "Fora da loja"} />
        </Field>
      </FieldGroup>

      <FieldGroup label="Capa na loja">
        <Field
          label="Imagem da capa"
          hint={`PNG · ${BUNDLE_COVER.width} × ${BUNDLE_COVER.height} px (16:9) · mínimo ${BUNDLE_COVER.minWidth} × ${BUNDLE_COVER.minHeight} · máximo ${BUNDLE_COVER.maxWidth} × ${BUNDLE_COVER.maxHeight} · até ${BUNDLE_COVER.maxFileBytes / (1024 * 1024)} MB. Aparece no topo do card do pacote na loja.`}
          bad={badField === "cover" || !!coverError}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {shownCover ? (
              <img
                src={shownCover}
                alt=""
                style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", border: "1px solid rgba(255,255,255,0.1)" }}
              />
            ) : (
              <div
                style={{
                  width: "100%",
                  aspectRatio: "16 / 9",
                  display: "grid",
                  placeItems: "center",
                  border: "1px dashed rgba(255,255,255,0.18)",
                  color: "var(--c-grey)",
                  fontSize: 12,
                }}
              >
                Sem capa: o card mostra só as peças
              </div>
            )}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                ref={coverRef}
                type="file"
                accept="image/png,.png"
                hidden
                onChange={(e) => {
                  void pickCover(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button type="button" className="ops-btn ops-btn--ghost ops-btn--sm" onClick={() => coverRef.current?.click()}>
                {shownCover ? "Trocar capa" : "Escolher PNG"}
              </button>
              {shownCover ? (
                <button
                  type="button"
                  className="ops-btn ops-btn--ghost ops-btn--sm"
                  onClick={() => {
                    setCover(null);
                    setRemoveCover(true);
                  }}
                >
                  Tirar capa
                </button>
              ) : null}
              {cover ? (
                <span className="ops-sub">
                  {cover.name} · {cover.width} × {cover.height} px · {cover.kb} KB
                </span>
              ) : null}
            </div>
            {coverError ? (
              <span className="ops-sub" style={{ color: "var(--c-red-hot)" }}>
                {coverError}
              </span>
            ) : null}
          </div>
        </Field>
      </FieldGroup>

      <FieldGroup label={`Peças (${selected.length}/${BUNDLE_MAX_ITEMS})`}>
        <Field
          label="Adicionar peça publicada"
          hint={`Escolha de ${BUNDLE_MIN_ITEMS} a ${BUNDLE_MAX_ITEMS} skins ou cosméticos publicados.`}
          bad={badField === "items"}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <select
              className="ops-input"
              value={pick}
              disabled={available.length === 0 || selected.length >= BUNDLE_MAX_ITEMS}
              onChange={(e) => setPick(e.target.value)}
            >
              <option value="">
                {pieces.length === 0
                  ? "Nenhum item publicado"
                  : available.length === 0
                    ? "Todas as peças já foram adicionadas"
                    : "Selecione uma skin ou cosmético"}
              </option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.kindLabel} ({fmt(p.costDc)} DC)
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ops-btn ops-btn--ghost"
              disabled={!pick || selected.length >= BUNDLE_MAX_ITEMS}
              onClick={() => addPiece(pick)}
            >
              Adicionar
            </button>
          </div>
        </Field>

        {selected.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
            {selected.map((pid, idx) => {
              const p = pieceMap.get(pid);
              return (
                <div
                  key={pid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "8px 10px",
                    background: "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <div>
                    <strong>{p?.name ?? pid}</strong>{" "}
                    <span className="ops-sub">
                      {p ? `${p.kindLabel} · ${fmt(p.costDc)} DC` : "Item não publicado"}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className="ops-btn ops-btn--ghost ops-btn--sm"
                      disabled={idx === 0}
                      onClick={() => move(idx, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="ops-btn ops-btn--ghost ops-btn--sm"
                      disabled={idx === selected.length - 1}
                      onClick={() => move(idx, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="ops-btn ops-btn--ghost ops-btn--sm"
                      onClick={() => setSelected((prev) => prev.filter((x) => x !== pid))}
                    >
                      Tirar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </FieldGroup>
    </Drawer>
  );
}
