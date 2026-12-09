/**
 * Página Cosméticos do painel: molduras do retrato do piloto, emblemas
 * (editor de camadas, EmblemEditor.tsx) e decalques da aeronave.
 *
 * Mesmo fluxo das skins: enviar a arte → o painel confere (transparência,
 * tamanho, proporção, margem, miolo da moldura) e prepara o PNG → prévia →
 * nome, raridade e preço → publicar (POST /admin/cosmetics). Cada campo de
 * envio mostra a especificação certa, para nunca subir a imagem errada.
 * Decalques ficam guardados (fora da loja) até a aplicação no avião existir.
 */
import {
  COSMETIC_ID_PREFIX,
  COSMETIC_MAX_FILE_BYTES,
  DECAL_SLOTS,
  DECAL_SPEC,
  FRAME_SPEC,
  type CosmeticKind,
  type DecalSlotId,
} from "@afd/economy";
import { avatarIds, avatarPublicPath, FLEET } from "@afd/game-core";
import { createJetHangarPreview, type JetHangarPreviewHandle } from "@afd/game-render";
import { Aircraft, aircraftForDecalSlot } from "@afd/shared-types";
import { useEffect, useMemo, useRef, useState } from "react";
import { FramedAvatar } from "../FramedAvatar";
import { apiUrl, invalidField, opsApi, opsErrorText, type Row } from "./api";
import { EmblemEditor } from "./EmblemEditor";
import { detectFrameShape, prepareArt, readArt, type ImageCheck, type PreparedArt, type SourceArt } from "./cosmeticImage";
import type { Ctx } from "./Sections";
import { Drawer, Empty, Field, FieldGroup, NumIn, PageHead, Panel, Select, Switch, TextIn, fmt, priceSuggestionHint } from "./ui";

type Tab = CosmeticKind;
type FileKind = Exclude<CosmeticKind, "emblem">;

const RARITY: [string, string][] = [
  ["common", "Comum"],
  ["rare", "Rara"],
  ["epic", "Épica"],
  ["legendary", "Lendária"],
];
const RARITY_LABEL = Object.fromEntries(RARITY) as Record<string, string>;
const SLOT_LABEL = Object.fromEntries(DECAL_SLOTS.map((s) => [s.id, s.label])) as Record<string, string>;
const MB = COSMETIC_MAX_FILE_BYTES / 1048576;

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

const metaOf = (r: Row | null): Row => (r?.meta && typeof r.meta === "object" ? (r.meta as Row) : {});

export function Cosmetics({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<Tab>("frame");
  const [edit, setEdit] = useState<{ kind: CosmeticKind; row: Row | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const rows = ctx.state.rows.cosmetics ?? [];
  const frames = rows.filter((r) => r.kind === "frame");
  const decals = rows.filter((r) => r.kind === "decal");
  const emblems = rows.filter((r) => r.kind === "emblem");
  const list = tab === "frame" ? frames : tab === "decal" ? decals : emblems;
  const NEW_LABEL: Record<Tab, string> = { frame: "Nova moldura", emblem: "Novo emblema", decal: "Novo decalque" };
  const TITLE: Record<Tab, string> = { frame: "Molduras", emblem: "Emblemas", decal: "Decalques" };
  const NONE: Record<Tab, string> = { frame: "Nenhuma moldura ainda", emblem: "Nenhum emblema ainda", decal: "Nenhum decalque ainda" };

  const toggle = async (r: Row) => {
    setBusy(String(r.id));
    try {
      const on = r.active !== false;
      const res = await opsApi.toggle("cosmetics", String(r.id), !on);
      ctx.setState(res.state);
      ctx.toast(`"${String(r.name)}" ${on ? "saiu da loja" : "voltou à loja"}.`);
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHead
        kicker="Monetização · cosméticos"
        title="Cosméticos"
        sub="Molduras do retrato do piloto, emblemas montados em camadas e decalques da aeronave. O painel confere a arte antes de publicar."
        actions={
          <button type="button" className="ops-btn ops-btn--hot" onClick={() => setEdit({ kind: tab, row: null })}>
            {NEW_LABEL[tab]}
          </button>
        }
      />

      <div className="ops-tabs" role="tablist">
        {(
          [
            ["frame", `Molduras (${frames.length})`],
            ["emblem", `Emblemas (${emblems.length})`],
            ["decal", `Decalques (${decals.length})`],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ops-tab${tab === t ? " is-on" : ""}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "decal" ? (
        <p className="ops-note">
          Decalques são aplicados em 3D sobre qualquer pintura do avião (Hangar, solo e multiplayer). Envie a arte transparente e confira na prévia 3D antes de pôr à venda.
        </p>
      ) : null}

      {
        <Panel title={TITLE[tab]} meta={`${list.length}`}>
          {list.length === 0 ? (
            <Empty title={NONE[tab]}>
              {tab === "emblem"
                ? "Use “Novo emblema” para montar o primeiro: escudo, símbolo e texto em camadas, ou uma imagem sua."
                : `Use “${NEW_LABEL[tab]}” para enviar a primeira arte.`}
            </Empty>
          ) : (
            <div className="cos-grid">
              {list.map((r) => {
                const on = r.active !== false;
                const meta = metaOf(r);
                return (
                  <article key={String(r.id)} className={`cos-card${on ? "" : " is-off"}`}>
                    <div className={`cos-card__art${r.kind === "decal" && (meta.slot === "fuselage" || meta.slot === "wing_wide") ? " is-wide" : ""}`}>
                      {r.kind === "emblem" ? (
                        <img className="cos-card__emblem" src={apiUrl(String(r.thumb_url))} alt="" loading="lazy" />
                      ) : r.kind === "frame" ? (
                        <FramedAvatar
                          className="cos-card__avatar"
                          src={avatarPublicPath(0)}
                          frame={{
                            image: apiUrl(String(r.image_url)),
                            opening: Number(meta.opening ?? FRAME_SPEC.opening.default),
                            shape: meta.shape === "square" ? "square" : "round",
                          }}
                        />
                      ) : (
                        <img src={apiUrl(String(r.thumb_url))} alt="" loading="lazy" />
                      )}
                    </div>
                    <div className="cos-card__body">
                      <span className="ops-cell-title">{String(r.name)}</span>
                      <span className="ops-cell-id">
                        {String(r.id)} · v{Number(r.version ?? 1)}
                      </span>
                      <div className="cos-card__tags">
                        <span className={`si-rarity si-rarity--${String(r.rarity)}`}>{RARITY_LABEL[String(r.rarity)] ?? String(r.rarity)}</span>
                        <span className="cos-card__price">{fmt(Number(r.cost_dc))} DC</span>
                        {r.kind === "decal" ? <span className="cos-card__slot">{SLOT_LABEL[String(meta.slot)] ?? String(meta.slot)}</span> : null}
                      </div>
                      <span className={`ops-pill ${on ? "ops-pill--live" : "ops-pill--off"}`}>
                        {on ? "À venda" : "Fora da loja"}
                      </span>
                    </div>
                    <div className="cos-card__actions">
                      <button type="button" className="ops-link" disabled={busy === r.id} onClick={() => setEdit({ kind: r.kind as CosmeticKind, row: r })}>
                        Editar
                      </button>
                      <button type="button" className="ops-link ops-link--danger" disabled={busy === r.id} onClick={() => void toggle(r)}>
                        {on ? "Tirar da loja" : "Pôr à venda"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Panel>
      }

      {edit?.kind === "emblem" ? (
        <EmblemEditor ctx={ctx} row={edit.row} onClose={() => setEdit(null)} />
      ) : edit ? (
        <CosmeticEditor ctx={ctx} kind={edit.kind} row={edit.row} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

// ── Especificação ao lado do campo de envio ─────────────────────────

function FrameSpec() {
  return (
    <div className="cos-spec" role="note" aria-label="Especificação da moldura">
      <span className="cos-spec__title">Como deve ser a imagem da moldura</span>
      <ul>
        <li>
          <b>PNG com fundo transparente de verdade</b> (canal alpha). Não pode ser fundo branco, preto, nem o “xadrez” desenhado.
        </li>
        <li>
          <b>
            {FRAME_SPEC.size} × {FRAME_SPEC.size} px
          </b>{" "}
          (quadrado). Mínimo {FRAME_SPEC.minSize} × {FRAME_SPEC.minSize}; maior que isso o painel reduz.
        </li>
        <li>
          <b>Miolo transparente:</b> o retrato do piloto aparece no furo central. Ajuste a <b>Abertura</b> para casar com o furo da arte.
        </li>
        <li>Cores chapadas e contorno definido: no menu o retrato aparece pequeno (34 px), detalhe fino some.</li>
        <li>A moldura ocupa o lugar do retrato; o retrato encolhe para caber no furo. Quanto mais fina a borda, maior o rosto do piloto.</li>
        <li>
          Para <b>recolorir</b> sem outro arquivo, mande em branco/tons de cinza e escolha a <b>Cor</b>.
        </li>
        <li>Arquivo final até {MB} MB.</li>
      </ul>
    </div>
  );
}

function DecalSpec({ slot }: { slot: DecalSlotId }) {
  return (
    <div className="cos-spec" role="note" aria-label="Especificação do decalque">
      <span className="cos-spec__title">Como deve ser a imagem do decalque</span>
      <table className="cos-spec__table">
        <thead>
          <tr>
            <th>Ponto</th>
            <th>Proporção</th>
            <th>Tamanho ideal</th>
          </tr>
        </thead>
        <tbody>
          {DECAL_SLOTS.map((s) => (
            <tr key={s.id} className={s.id === slot ? "is-on" : ""}>
              <td>{s.label}</td>
              <td>{s.width === s.height ? "1:1" : "2:1"}</td>
              <td>
                <b>
                  {s.width} × {s.height}
                </b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul>
        <li>
          <b>PNG com fundo transparente de verdade</b>, cores sRGB, sem sombra ou iluminação. Desenho <b>reto</b>, de frente, sem perspectiva.
        </li>
        <li>
          Mínimo {DECAL_SPEC.minShortSide} px no lado menor. Maior: o painel reduz. Fora da proporção: encaixa sem distorcer e avisa.
        </li>
        <li>
          <b>~{Math.round(DECAL_SPEC.margin * 100)}% de borda transparente</b> em volta (≈50 px numa imagem de 1024).
        </li>
        <li>
          Traço de pelo menos ~{DECAL_SPEC.minStrokePx} px e texto com ~{DECAL_SPEC.minTextPx} px de altura (numa imagem de 1024). Cores chapadas.
        </li>
        <li>
          Para <b>recolorir</b>, mande em branco/tons de cinza e marque “Recolorir”.
        </li>
        <li>Uma imagem só serve aos dois lados: o jogo corrige para texto e números nunca aparecerem espelhados.</li>
        <li>Arquivo final até {MB} MB.</li>
      </ul>
    </div>
  );
}

function Checks({ checks }: { checks: ImageCheck[] }) {
  if (!checks.length) return null;
  return (
    <ul className="cos-checks" aria-live="polite">
      {checks.map((c, i) => (
        <li key={i} className={`cos-check cos-check--${c.level}`}>
          <span className="cos-check__mark" aria-hidden>
            {c.level === "ok" ? "✓" : c.level === "warn" ? "!" : "✕"}
          </span>
          {c.text}
        </li>
      ))}
    </ul>
  );
}

// ── Editor ──────────────────────────────────────────────────────────

function CosmeticEditor({ ctx, kind, row, onClose }: { ctx: Ctx; kind: FileKind; row: Row | null; onClose: () => void }) {
  const meta0 = metaOf(row);
  const prefix = COSMETIC_ID_PREFIX[kind];
  const [d, setD] = useState<Row>(() => ({
    id: row ? String(row.id) : "",
    name: row ? String(row.name) : "",
    rarity: row ? String(row.rarity) : "common",
    cost_dc: row ? Number(row.cost_dc) : kind === "frame" ? 150 : 100,
    active: row ? row.active !== false : true,
  }));
  const [idTouched, setIdTouched] = useState(false);
  const [opening, setOpening] = useState<number>(Number(meta0.opening ?? FRAME_SPEC.opening.default));
  const [shape, setShape] = useState<"round" | "square">(meta0.shape === "square" ? "square" : "round");
  const [tint, setTint] = useState<string | null>(null);
  const [slot, setSlot] = useState<DecalSlotId>((meta0.slot as DecalSlotId) ?? "tail");
  const [tintable, setTintable] = useState<boolean>(meta0.tintable === true);
  const [src, setSrc] = useState<SourceArt | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [prep, setPrep] = useState<PreparedArt | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: string, v: unknown) => setD((r) => ({ ...r, [k]: v }));

  const idSuffix = row ? String(row.id).slice(prefix.length) : idTouched ? String(d.id) : slug(String(d.name));
  const fullId = row ? String(row.id) : `${prefix}${idSuffix}`;
  const slotChanged = !!row && kind === "decal" && meta0.slot !== slot;

  // Reconfere sempre que a arte ou as opções mudam (abertura com pequena espera).
  useEffect(() => {
    if (!src) {
      setPrep(null);
      return;
    }
    let live = true;
    setPreparing(true);
    const t = window.setTimeout(
      () => {
        prepareArt(src, kind, { slot, opening, shape, tint, tintable })
          .then((p) => live && setPrep(p))
          .catch(() => live && setPrep({ ok: false, checks: [{ level: "error", text: "Não foi possível processar a imagem." }] }))
          .finally(() => live && setPreparing(false));
      },
      kind === "frame" ? 160 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [src, kind, slot, opening, shape, tint, tintable]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setReadError(null);
    try {
      const art = await readArt(file);
      // Moldura: o formato do furo vem da arte (dá para trocar depois).
      if (kind === "frame") setShape(detectFrameShape(art, opening));
      setSrc(art);
    } catch (e) {
      setSrc(null);
      setReadError(
        e instanceof Error && e.message === "not_png"
          ? `“${file.name}” não é PNG. Exporte como PNG com fundo transparente.`
          : `Não foi possível abrir “${file.name}”.`,
      );
    }
  };

  // Prévia: arte nova (já preparada) ou a publicada.
  const previewImage = prep?.ok ? prep.image! : row && !src ? apiUrl(String(row.image_url)) : null;
  const canSave = !saving && !preparing && (src ? !!prep?.ok : !!row && !slotChanged) && /^[a-z0-9][a-z0-9_-]{1,47}$/.test(idSuffix);

  const save = async () => {
    if (!canSave) {
      setError(
        !row && !src
          ? "Envie a imagem antes de publicar."
          : slotChanged && !src
            ? "Trocou o ponto: envie a imagem na proporção do ponto novo."
            : src && !prep?.ok
              ? "Corrija os itens marcados com ✕ na conferência da imagem."
              : "Confira o identificador (letras minúsculas, números, _ ou -).",
      );
      return;
    }
    setSaving(true);
    setError(null);
    setBad(null);
    try {
      const body: Row = {
        id: fullId,
        kind,
        name: d.name,
        rarity: d.rarity,
        cost_dc: d.cost_dc,
        meta: kind === "frame" ? { opening, shape } : { slot, tintable },
        ...(kind === "frame" ? { active: d.active } : {}),
      };
      const res = await opsApi.saveCosmetic(body, src && prep?.ok ? { image: prep.image!, thumb: prep.thumb! } : {});
      ctx.setState(res.state);
      ctx.toast(`${kind === "frame" ? "Moldura" : "Decalque"} "${String(d.name)}" ${row ? "salvo" : kind === "frame" ? "publicada" : "guardado"} (v${Number(res.row.version ?? 1)}).`);
      onClose();
    } catch (err) {
      setBad(invalidField(err));
      setError(opsErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  const avatarSample = useMemo(() => avatarPublicPath(avatarIds()[1] ?? 0), []);

  return (
    <Drawer
      kicker={`Cosméticos · ${kind === "frame" ? "Moldura" : "Decalque"}${row ? ` · ${fullId}` : ""}`}
      title={String(d.name || (kind === "frame" ? "Nova moldura" : "Novo decalque"))}
      saving={saving}
      error={error}
      saveLabel={row ? "Salvar" : "Publicar na loja"}
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="ops-form">
        <Field label="Nome na loja" bad={bad === "name"} hint="2 a 40 caracteres.">
          <TextIn value={d.name} maxLength={40} onChange={(v) => set("name", v)} />
        </Field>
        <Field
          label="Identificador"
          bad={bad === "id"}
          hint={row ? "Não muda depois de criado." : `Fica ${prefix}${idSuffix || "…"} — letras minúsculas, números, _ ou -.`}
        >
          <TextIn
            value={idSuffix}
            disabled={!!row}
            maxLength={48}
            onChange={(v) => {
              setIdTouched(true);
              set("id", v.toLowerCase().replace(/[^a-z0-9_-]/g, ""));
            }}
          />
        </Field>
        <Field label="Raridade" bad={bad === "rarity"}>
          <Select value={String(d.rarity)} onChange={(v) => set("rarity", v)} options={RARITY} />
        </Field>
        <Field label="Preço (Dashi Coin)" bad={bad === "cost_dc"} hint={priceSuggestionHint(kind, String(d.rarity))}>
          <NumIn value={d.cost_dc} min={0} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
        </Field>

        {kind === "decal" ? (
          <>
            <Field
              label="Ponto de aplicação"
              bad={bad === "slot" || slotChanged}
              hint={slotChanged ? "Ponto trocado: envie a imagem na proporção do ponto novo." : "Define a proporção e o tamanho da imagem (tabela abaixo)."}
            >
              <Select value={slot} onChange={(v) => setSlot(v)} options={DECAL_SLOTS.map((s) => [s.id, `${s.label} — ${s.width} × ${s.height}`] as [DecalSlotId, string])} />
            </Field>
            <FieldGroup label="Recolorir" bad={bad === "tintable"} hint="Ligado: a arte precisa vir em branco/tons de cinza; o jogo tinge na cor escolhida.">
              <Switch on={tintable} onChange={setTintable} label={tintable ? "Recolorível (arte em cinza)" : "Cores da arte"} />
            </FieldGroup>
          </>
        ) : null}

        <div className="ops-form__full cos-upload">
          {kind === "frame" ? <FrameSpec /> : <DecalSpec slot={slot} />}

          <div
            className={`cos-drop${dragOver ? " is-over" : ""}${bad?.startsWith("image") ? " is-bad" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void pick(e.dataTransfer.files[0]);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/png,.png"
              hidden
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="cos-drop__text">
              <b>{src ? src.fileName : row ? "Arte publicada" : "Arraste o PNG aqui"}</b>
              <span>
                {src
                  ? `${src.width} × ${src.height} · ${(src.fileBytes / 1024).toFixed(0)} KB`
                  : kind === "frame"
                    ? `PNG transparente, ${FRAME_SPEC.size} × ${FRAME_SPEC.size}`
                    : `PNG transparente, ${DECAL_SLOTS.find((s) => s.id === slot)!.width} × ${DECAL_SLOTS.find((s) => s.id === slot)!.height} (${SLOT_LABEL[slot]})`}
              </span>
            </div>
            <button type="button" className="ops-btn ops-btn--sm" onClick={() => fileRef.current?.click()}>
              {src || row ? "Trocar imagem" : "Escolher arquivo"}
            </button>
          </div>
          {readError ? <Checks checks={[{ level: "error", text: readError }]} /> : null}
          {prep ? <Checks checks={prep.checks} /> : null}
          {preparing ? <span className="ops-field__hint">Conferindo a imagem…</span> : null}
          {prep?.ok ? (
            <span className="ops-field__hint">
              Vai subir: PNG {prep.width} × {prep.height}, {((prep.bytes ?? 0) / 1024).toFixed(0)} KB
              {row ? ` — vira a versão ${Number(row.version ?? 1) + 1}.` : "."}
            </span>
          ) : null}
        </div>

        {kind === "frame" ? (
          <>
            <label className="sk-slider ops-form__full">
              <span className="ops-field__label">
                Abertura do retrato <b>{Math.round(opening * 100)}%</b>
              </span>
              <input
                type="range"
                min={FRAME_SPEC.opening.min}
                max={FRAME_SPEC.opening.max}
                step={0.01}
                value={opening}
                onChange={(e) => setOpening(Number(e.target.value))}
              />
              <span className="ops-field__hint">Tamanho do furo central em relação à moldura. O retrato ocupa exatamente esse espaço.</span>
            </label>
            <FieldGroup label="Formato do furo" bad={bad === "shape"} hint="O retrato é recortado neste formato. Detectado pela arte ao enviar; troque se precisar.">
              <div className="cos-tint">
                {(
                  [
                    ["round", "Redondo"],
                    ["square", "Quadrado"],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" className={`ops-chip${shape === v ? " is-on" : ""}`} aria-pressed={shape === v} onClick={() => setShape(v)}>
                    {label}
                  </button>
                ))}
              </div>
            </FieldGroup>
            <FieldGroup label="Cor (opcional)" hint="Só para arte em branco/tons de cinza: a cor é aplicada na imagem enviada.">
              <div className="cos-tint">
                <button type="button" className={`ops-chip${tint == null ? " is-on" : ""}`} onClick={() => setTint(null)}>
                  Cores da arte
                </button>
                <label className={`ops-chip cos-tint__pick${tint ? " is-on" : ""}`}>
                  <span className="cos-tint__chip" style={{ background: tint ?? "#d11e24" }} />
                  {tint ? tint.toUpperCase() : "Escolher cor"}
                  <input type="color" value={tint ?? "#d11e24"} onChange={(e) => setTint(e.target.value)} />
                </label>
              </div>
              {tint && !src ? <span className="ops-field__hint">Envie a arte para aplicar a cor.</span> : null}
            </FieldGroup>
          </>
        ) : null}

        <div className="ops-form__full">
          <span className="ops-field__label">Prévia</span>
          {previewImage ? (
            kind === "frame" ? (
              <div className="cos-preview cos-preview--frame">
                {(
                  [
                    ["Menu (34 px)", 34],
                    ["Sala (44 px)", 44],
                    ["Abate (52 px)", 52],
                    ["Detalhe (128 px)", 128],
                  ] as [string, number][]
                ).map(([label, size]) => (
                  <figure key={size}>
                    <FramedAvatar className="cos-preview__avatar" style={{ width: size, height: size }} src={avatarSample} frame={{ image: previewImage, opening, shape }} />
                    <figcaption>{label}</figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <div className="cos-preview cos-preview--decal">
                {(["dark", "light"] as const).map((tone) => (
                  <div key={tone} className={`cos-plate cos-plate--${tone}${slot === "fuselage" || slot === "wing_wide" ? " is-wide" : ""}`}>
                    <img src={previewImage} alt="" />
                    <span className="cos-plate__safe" aria-hidden />
                  </div>
                ))}
                <span className="ops-field__hint">Linha tracejada: margem de 5%. O desenho deve ficar dentro dela.</span>
                <DecalPreview3D image={previewImage} slot={slot} />
              </div>
            )
          ) : (
            <span className="ops-field__hint">Envie a imagem para ver a prévia.</span>
          )}
        </div>

        <FieldGroup
          label="Na loja"
          hint={
            kind === "frame"
              ? "Fora da loja: some da vitrine. Quem já comprou continua com a moldura."
              : "Fora da loja: some da vitrine. Quem já comprou continua com o decalque no avião."
          }
        >
          <Switch on={d.active !== false} onChange={(v) => set("active", v)} label={d.active !== false ? "À venda" : "Fora da loja"} />
        </FieldGroup>
      </div>
    </Drawer>
  );
}

/** Prévia 3D do decalque aplicado no modelo da aeronave (painel Ops). */
function DecalPreview3D({ image, slot }: { image: string; slot: DecalSlotId }) {
  const supported = useMemo(() => aircraftForDecalSlot(slot), [slot]);
  const [aircraft, setAircraft] = useState<Aircraft>(() => supported[0] ?? Aircraft.F22_RAPTOR);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<JetHangarPreviewHandle | null>(null);

  useEffect(() => {
    if (!supported.includes(aircraft) && supported.length > 0) {
      setAircraft(supported[0]!);
    }
  }, [supported, aircraft]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preview = createJetHangarPreview(canvas, aircraft, {
      skinId: "factory",
      decals: [{ slot, image }],
    });
    handleRef.current = preview;
    return () => {
      preview.dispose();
      handleRef.current = null;
    };
  }, [aircraft, slot, image]);

  return (
    <div style={{ width: "100%", marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Prévia 3D na aeronave</span>
        <select
          value={aircraft}
          onChange={(e) => setAircraft(Number(e.target.value) as Aircraft)}
          style={{ padding: "4px 8px", fontSize: 12, background: "#141c27", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 4 }}
        >
          {supported.map((ac) => (
            <option key={ac} value={ac}>
              {FLEET.find((e) => e.aircraft === ac)?.label ?? `Aeronave #${ac}`}
            </option>
          ))}
        </select>
      </div>
      <div style={{ width: "100%", height: 220, borderRadius: 8, overflow: "hidden", background: "radial-gradient(circle at 50% 45%, #1c2738, #0b111a)", border: "1px solid rgba(255,255,255,0.12)" }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block" }} />
      </div>
      <span className="ops-field__hint">Arraste para girar · Roda do mouse para zoom.</span>
    </div>
  );
}
