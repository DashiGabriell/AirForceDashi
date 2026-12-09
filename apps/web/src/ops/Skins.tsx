/**
 * Aba Skins do painel: estúdio de pintura de aeronaves.
 *
 * Fluxo: escolher a aeronave → enviar a imagem (e, se quiser, uma referência)
 * → o estúdio (skins/server.py) pinta sozinho → ver em 3D → aprovar, reprovar,
 * ajustar ou gerar variação → confirmar → nome, raridade e preço → publicar
 * na loja (POST /admin/skins). Sem IA: composição por geometria e cor.
 */
import { createJetPreview, type JetPreviewHandle } from "@afd/game-render";
import { removeJetSkins, SKIN_FINISH_LABEL, SKIN_FINISHES, skinFinishPbr, upsertJetSkins } from "@afd/game-core";
import type { Aircraft } from "@afd/shared-types";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { apiUrl, invalidField, opsApi, opsErrorText, type Row } from "./api";
import type { Ctx } from "./Sections";
import {
  SKINS_URL,
  StudioError,
  fetchAsDataUrl,
  fileToDataUrl,
  studio,
  studioErrorText,
  studioFile,
  versionFile,
  type ProjectSummary,
  type SkinParams,
  type SkinProject,
  type SkinVersion,
  type StudioAircraft,
  type TemplateId,
  type VersionStatus,
} from "./skinsApi";
import { Drawer, Empty, Field, FieldGroup, PageHead, Panel, Select, Switch, TextIn, NumIn, fmt, fmtDateTime, priceSuggestionHint, relTime } from "./ui";

const RARITY: [string, string][] = [
  ["common", "Comum"],
  ["rare", "Rara"],
  ["epic", "Épica"],
  ["legendary", "Lendária"],
];
const RARITY_LABEL = Object.fromEntries(RARITY) as Record<string, string>;

const STATUS_LABEL: Record<string, string> = {
  draft: "Rascunho",
  confirmed: "Confirmada",
  published: "Publicada",
  archived: "Arquivada",
};

const VERSION_LABEL: Record<VersionStatus, string> = {
  pending: "Em análise",
  approved: "Aprovada",
  rejected: "Reprovada",
};

const ORIGIN_LABEL: Record<string, string> = { auto: "Automática", ajuste: "Ajuste", variacao: "Variação" };

const TEMPLATE_HINT: Record<TemplateId, string> = {
  estampa: "A imagem vira uma estampa que cobre o avião inteiro.",
  dividida: "Estampa em cima e barriga lisa, como camuflagem real.",
  base_logo: "Cor lisa tirada da imagem, com a imagem aplicada como logo.",
  faixa: "Cor, faixa no dorso, logo e número de cauda.",
  gabarito: "Pintura completa feita sobre o gabarito de vistas da aeronave.",
};

interface Studio {
  aircraft: StudioAircraft[];
  templates: Record<TemplateId, string>;
  spots: Record<string, string>;
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Id da skin temporária da prévia (nunca vai para a loja). */
const previewSkinId = (p: SkinProject, n: number) => `skin_pv_${p.id.replace(/[^a-z0-9]/g, "").slice(-30)}_${n}`;

/* ================================================================== */
/* Prévia 3D                                                          */
/* ================================================================== */

function Stage({
  aircraftId,
  texture,
  thumb,
  skinId,
  busy,
  finish,
}: {
  aircraftId: number;
  texture: string | null;
  thumb: string | null;
  skinId: string | null;
  busy: { label: string; since: number } | null;
  finish?: string | undefined;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handle = useRef<JetPreviewHandle | null>(null);
  const [factory, setFactory] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    handle.current = createJetPreview(canvas, aircraftId as Aircraft, "factory");
    return () => {
      handle.current?.dispose();
      handle.current = null;
    };
    // A aeronave troca pelo setAircraft abaixo; o renderer nasce uma vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    handle.current?.setAircraft(aircraftId as Aircraft);
  }, [aircraftId]);

  useEffect(() => {
    if (!handle.current) return;
    if (!texture || !skinId || factory) {
      handle.current.setSkin("factory");
      return;
    }
    upsertJetSkins([
      { id: skinId, label: "Prévia", tint: 0xffffff, aircraft: aircraftId as Aircraft, texture, ...(thumb ? { thumb } : {}), ...skinFinishPbr(finish ?? "satin") },
    ]);
    handle.current.setSkin(skinId);
  }, [aircraftId, texture, thumb, skinId, factory, finish]);

  // Cronômetro do "pintando".
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(t);
  }, [busy]);

  return (
    <div className="sk-stage">
      <canvas ref={canvasRef} className="sk-stage__canvas" aria-label="Prévia 3D da skin (arraste para girar)" />
      <div className="sk-stage__hud">
        <span className="ops-kicker">Prévia 3D · arraste para girar</span>
        {texture ? (
          <button type="button" className={`ops-chip${factory ? " is-on" : ""}`} onClick={() => setFactory((f) => !f)}>
            {factory ? "Vendo: fábrica" : "Comparar com fábrica"}
          </button>
        ) : null}
      </div>
      {busy ? (
        <div className="sk-stage__busy" role="status">
          <div className="ops-spin" aria-hidden />
          <b>{busy.label}</b>
          <span>{Math.max(0, Math.round((Date.now() - busy.since) / 1000))} s</span>
        </div>
      ) : null}
    </div>
  );
}

/* ================================================================== */
/* Controles de ajuste                                                */
/* ================================================================== */

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="sk-slider">
      <span className="ops-field__label">
        {label}
        <b>
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}
          {unit}
        </b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** Cores fixas, independentes da imagem da skin. */
const BASIC_COLORS = ["#ffffff", "#c9ced4", "#6b7178", "#1b1d20", "#000000", "#d4202a", "#ff7a1a", "#f2c230", "#2fa84f", "#1f6fd1", "#11b5c9", "#7a3fc4", "#e0559b", "#8a5a2b"];

function Swatches({ colors, value, onChange }: { colors: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="sk-color__row">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className={`sk-swatch${c.toLowerCase() === value.toLowerCase() ? " is-on" : ""}`}
          style={{ background: c }}
          title={c}
          aria-label={`Usar ${c}`}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

function ColorIn({ label, value, onChange, palette }: { label: string; value: string; onChange: (v: string) => void; palette: string[] }) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  return (
    <div className="sk-color">
      <span className="ops-field__label">{label}</span>
      <div className="sk-color__free">
        <label className="sk-color__pickbtn" title="Escolher qualquer cor">
          <span className="sk-color__chip" style={{ background: value }} />
          Qualquer cor
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: qualquer cor`} />
        </label>
        <input
          className="ops-input sk-color__hex"
          value={hex}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} em hexadecimal`}
          onChange={(e) => {
            const v = e.target.value.trim();
            setHex(v);
            const full = v.startsWith("#") ? v : `#${v}`;
            if (/^#[0-9a-f]{6}$/i.test(full)) onChange(full.toLowerCase());
          }}
        />
      </div>
      {palette.length ? (
        <>
          <span className="sk-color__cap">Da imagem</span>
          <Swatches colors={palette} value={value} onChange={onChange} />
        </>
      ) : null}
      <span className="sk-color__cap">Básicas</span>
      <Swatches colors={BASIC_COLORS} value={value} onChange={onChange} />
    </div>
  );
}

/** Qual imagem vira o logo: a da skin ou uma enviada à parte. */
function LogoSource({
  project,
  value,
  onPick,
  onUpload,
  uploading,
}: {
  project: SkinProject;
  value: string | null;
  onPick: (file: string | null, hasAlpha: boolean) => void;
  onUpload: (dataUrl: string) => void;
  uploading: boolean;
}) {
  const [err, setErr] = useState<string | null>(null);
  const logos = project.logos ?? [];
  const tile = (file: string | null, src: string, label: string, hasAlpha: boolean) => (
    <button
      key={file ?? "_skin"}
      type="button"
      className={`sk-logo${(value ?? null) === file ? " is-on" : ""}`}
      onClick={() => onPick(file, hasAlpha)}
      title={label}
    >
      <img src={src} alt="" />
      <span>{label}</span>
    </button>
  );
  return (
    <FieldGroup label="Imagem do logo" hint={err ?? "Pode ser outra imagem, diferente da usada na skin. PNG com fundo transparente fica melhor."} bad={!!err}>
      <div className="sk-logos">
        {tile(null, versionFile(project, project.image), "Imagem da skin", false)}
        {logos.map((l, i) => tile(l.file, versionFile(project, l.file), `Logo ${i + 1}`, l.has_alpha))}
        <label className={`sk-logo sk-logo--add${uploading ? " is-busy" : ""}`}>
          <b>+</b>
          <span>{uploading ? "Enviando…" : "Outra imagem"}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            disabled={uploading}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 24 * 1024 * 1024) {
                setErr("Arquivo acima de 24 MB.");
                return;
              }
              setErr(null);
              onUpload(await fileToDataUrl(f));
            }}
          />
        </label>
      </div>
    </FieldGroup>
  );
}

function Layer({ title, on, onToggle, children }: { title: string; on: boolean; onToggle?: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className={`sk-layer${on ? " is-on" : ""}`}>
      <div className="sk-layer__head">
        <span>{title}</span>
        {onToggle ? <Switch on={on} onChange={onToggle} label={on ? "Ligada" : "Desligada"} /> : null}
      </div>
      {on && children ? <div className="sk-layer__body">{children}</div> : null}
    </div>
  );
}

function SpotChips({
  value,
  onChange,
  available,
  labels,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  available: Record<string, number>;
  labels: Record<string, string>;
}) {
  return (
    <div className="ops-chips" style={{ padding: 0 }}>
      {Object.keys(labels).map((k) => {
        const has = (available[k] ?? 0) > 0;
        const on = value.includes(k);
        return (
          <button
            key={k}
            type="button"
            disabled={!has}
            className={`ops-chip${on ? " is-on" : ""}`}
            title={has ? undefined : "Esta aeronave não tem este local"}
            onClick={() => onChange(on ? value.filter((s) => s !== k) : [...value, k])}
          >
            {labels[k]}
          </button>
        );
      })}
    </div>
  );
}

function Adjust({
  draft,
  setDraft,
  studioInfo,
  spots,
  palette,
  isSheet,
  project,
  onUploadLogo,
  uploadingLogo,
}: {
  draft: SkinParams;
  setDraft: (p: SkinParams) => void;
  studioInfo: Studio;
  spots: Record<string, number>;
  palette: string[];
  isSheet: boolean;
  project: SkinProject;
  onUploadLogo: (dataUrl: string) => void;
  uploadingLogo: boolean;
}) {
  const set = (fn: (p: SkinParams) => void) => {
    const next = clone(draft);
    fn(next);
    setDraft(next);
  };
  const t = draft.template;
  const gab = t === "gabarito";
  const templates = (Object.keys(studioInfo.templates) as TemplateId[]).filter((k) => k !== "gabarito" || isSheet);

  return (
    <div className="sk-adjust">
      <FieldGroup label="Modelo de composição" hint={TEMPLATE_HINT[t]}>
        <div className="ops-chips" style={{ padding: 0 }}>
          {templates.map((k) => (
            <button key={k} type="button" className={`ops-chip${t === k ? " is-on" : ""}`} onClick={() => set((p) => (p.template = k))}>
              {studioInfo.templates[k]}
            </button>
          ))}
        </div>
      </FieldGroup>

      {!gab ? <ColorIn label="Cor base" value={draft.base} palette={palette} onChange={(v) => set((p) => (p.base = v))} /> : null}
      <FieldGroup label="Acabamento da pintura" hint="Como a tinta reflete a luz no jogo. Muda na prévia na hora; não precisa repintar.">
        <div className="ops-chips" style={{ padding: 0 }}>
          {SKIN_FINISHES.map((f) => (
            <button key={f} type="button" className={`ops-chip${(draft.finish ?? "satin") === f ? " is-on" : ""}`} onClick={() => set((p) => (p.finish = f))}>
              {SKIN_FINISH_LABEL[f]}
            </button>
          ))}
        </div>
      </FieldGroup>
      <Slider label="Linhas de painel" value={draft.detail} min={0} max={1} step={0.05} onChange={(v) => set((p) => (p.detail = v))} />
      <Switch on={draft.keep_canopy} onChange={(v) => set((p) => (p.keep_canopy = v))} label="Manter o vidro da cabine" />

      {!gab ? (
        <>
          <Layer title="Estampa" on={draft.pattern.enabled} onToggle={(v) => set((p) => (p.pattern.enabled = v))}>
            <Slider label="Tamanho" value={draft.pattern.scale} min={0.5} max={12} step={0.1} unit=" m" onChange={(v) => set((p) => (p.pattern.scale = v))} />
            <Slider label="Rotação" value={draft.pattern.rotation} min={0} max={180} step={5} unit="°" onChange={(v) => set((p) => (p.pattern.rotation = v))} />
            <Slider label="Opacidade" value={draft.pattern.opacity} min={0.1} max={1} step={0.05} onChange={(v) => set((p) => (p.pattern.opacity = v))} />
            <Slider label="Deslocar ↔" value={draft.pattern.offset[0]} min={0} max={1} step={0.01} onChange={(v) => set((p) => (p.pattern.offset[0] = v))} />
            <Slider label="Deslocar ↕" value={draft.pattern.offset[1]} min={0} max={1} step={0.01} onChange={(v) => set((p) => (p.pattern.offset[1] = v))} />
            <div className="sk-row">
              <Switch on={draft.pattern.recolor} onChange={(v) => set((p) => (p.pattern.recolor = v))} label="Recolorir com a paleta" />
              <Switch on={draft.pattern.mirror} onChange={(v) => set((p) => (p.pattern.mirror = v))} label="Espelhar emendas" />
            </div>
          </Layer>

          <Layer title="Barriga" on={draft.belly.enabled} onToggle={(v) => set((p) => (p.belly.enabled = v))}>
            <ColorIn label="Cor da barriga" value={draft.belly.color} palette={palette} onChange={(v) => set((p) => (p.belly.color = v))} />
          </Layer>

          <Layer title="Faixa dorsal" on={draft.stripe.enabled} onToggle={(v) => set((p) => (p.stripe.enabled = v))}>
            <ColorIn label="Cor da faixa" value={draft.stripe.color} palette={palette} onChange={(v) => set((p) => (p.stripe.color = v))} />
            <Slider label="Largura" value={draft.stripe.width} min={0.1} max={3} step={0.05} unit=" m" onChange={(v) => set((p) => (p.stripe.width = v))} />
          </Layer>

          <Layer title="Logo" on={draft.logo.enabled} onToggle={(v) => set((p) => (p.logo.enabled = v))}>
            <LogoSource
              project={project}
              value={draft.logo.image ?? null}
              uploading={uploadingLogo}
              onUpload={onUploadLogo}
              onPick={(file, hasAlpha) =>
                set((p) => {
                  p.logo.image = file;
                  p.logo.remove_bg = !hasAlpha;
                })
              }
            />
            <FieldGroup label="Onde aplicar">
              <SpotChips value={draft.logo.spots} available={spots} labels={studioInfo.spots} onChange={(v) => set((p) => (p.logo.spots = v))} />
            </FieldGroup>
            <Slider label="Tamanho" value={draft.logo.scale} min={0.3} max={2.5} step={0.05} unit="×" onChange={(v) => set((p) => (p.logo.scale = v))} />
            <Slider label="Rotação" value={draft.logo.rotation} min={-180} max={180} step={5} unit="°" onChange={(v) => set((p) => (p.logo.rotation = v))} />
            <Slider label="Mover ↔" value={draft.logo.offset[0]} min={-0.5} max={0.5} step={0.01} onChange={(v) => set((p) => (p.logo.offset[0] = v))} />
            <Slider label="Mover ↕" value={draft.logo.offset[1]} min={-0.5} max={0.5} step={0.01} onChange={(v) => set((p) => (p.logo.offset[1] = v))} />
            <Switch on={draft.logo.remove_bg} onChange={(v) => set((p) => (p.logo.remove_bg = v))} label="Tirar o fundo da imagem" />
          </Layer>

          <Layer title="Número" on={draft.number.enabled} onToggle={(v) => set((p) => (p.number.enabled = v))}>
            <div className="ops-form">
              <Field label="Texto">
                <TextIn value={draft.number.text} maxLength={4} onChange={(v) => set((p) => (p.number.text = v.toUpperCase()))} />
              </Field>
              <ColorIn label="Cor" value={draft.number.color} palette={palette} onChange={(v) => set((p) => (p.number.color = v))} />
            </div>
            <FieldGroup label="Onde aplicar">
              <SpotChips value={draft.number.spots} available={spots} labels={studioInfo.spots} onChange={(v) => set((p) => (p.number.spots = v))} />
            </FieldGroup>
            <Slider label="Tamanho" value={draft.number.scale} min={0.4} max={2.5} step={0.05} unit="×" onChange={(v) => set((p) => (p.number.scale = v))} />
          </Layer>
        </>
      ) : (
        <p className="ops-field__hint">
          Pintura completa: as cores vêm do próprio gabarito. Para mudar a arte, envie um novo gabarito pintado em um projeto novo.
        </p>
      )}
    </div>
  );
}

/* ================================================================== */
/* Gavetas                                                            */
/* ================================================================== */

function ImagePick({ label, hint, value, onChange }: { label: string; hint: string; value: string | null; onChange: (v: string | null) => void }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <FieldGroup label={label} hint={err ?? hint} bad={!!err}>
      <div className="sk-pick">
        {value ? <img src={value} alt="" className="sk-pick__img" /> : <span className="sk-pick__empty">Nenhuma imagem</span>}
        <div className="sk-pick__actions">
          <label className="ops-btn ops-btn--sm">
            {value ? "Trocar" : "Escolher arquivo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > 24 * 1024 * 1024) {
                  setErr("Arquivo acima de 24 MB.");
                  return;
                }
                setErr(null);
                onChange(await fileToDataUrl(f));
              }}
            />
          </label>
          {value ? (
            <button type="button" className="ops-link ops-link--danger" onClick={() => onChange(null)}>
              Remover
            </button>
          ) : null}
        </div>
      </div>
    </FieldGroup>
  );
}

function NewProject({
  info,
  onClose,
  onCreated,
}: {
  info: Studio;
  onClose: () => void;
  onCreated: (p: SkinProject) => void;
}) {
  const ready = info.aircraft.filter((a) => a.available);
  const [aircraft, setAircraft] = useState(ready[0]?.key ?? "f22");
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<string>("auto");
  const [image, setImage] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tplBusy, setTplBusy] = useState(false);
  const cold = !info.aircraft.find((a) => a.key === aircraft)?.ready;

  const downloadTemplate = async () => {
    setTplBusy(true);
    setError(null);
    try {
      const t = await studio.template(aircraft);
      window.open(studioFile(t.files.gabarito), "_blank", "noopener");
    } catch (e) {
      setError(studioErrorText(e));
    } finally {
      setTplBusy(false);
    }
  };

  return (
    <Drawer
      kicker="Estúdio de skins · novo projeto"
      title="Nova skin"
      saveLabel="Pintar"
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={async () => {
        if (!image) {
          setError("Escolha a imagem da skin.");
          return;
        }
        setSaving(true);
        setError(null);
        try {
          const { project } = await studio.create({
            aircraft,
            name: name.trim() || "Nova skin",
            image,
            reference,
            logo,
            ...(template !== "auto" ? { template } : {}),
          });
          onCreated(project);
        } catch (e) {
          setError(studioErrorText(e));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="ops-form">
        <Field label="Aeronave">
          <Select value={aircraft} onChange={setAircraft} options={ready.map((a) => [a.key, a.name] as [string, string])} />
        </Field>
        <Field label="Nome da skin" hint="Dá para mudar antes de publicar.">
          <TextIn value={name} maxLength={40} placeholder="Ex.: Selva" onChange={setName} />
        </Field>
        <Field label="Modelo de composição" full hint={template === "auto" ? "O estúdio escolhe pela imagem: transparente vira logo, foto vira estampa, gabarito vira pintura completa." : TEMPLATE_HINT[template as TemplateId]}>
          <Select
            value={template}
            onChange={setTemplate}
            options={[["auto", "Automático (recomendado)"], ...(Object.entries(info.templates) as [string, string][])]}
          />
        </Field>
        <ImagePick
          label="Imagem da skin"
          hint="PNG, JPG ou WebP. Estampa/foto: 1024 px ou mais. Logo: PNG com fundo transparente. Pintura completa: o gabarito pintado."
          value={image}
          onChange={setImage}
        />
        <ImagePick
          label="Referência (opcional)"
          hint="Como você quer que fique. O estúdio usa só as cores dela (paleta); a composição vem do modelo escolhido."
          value={reference}
          onChange={setReference}
        />
        <ImagePick
          label="Logo (opcional)"
          hint="Outra imagem só para o logo (deriva, nariz, asas). Sem ela, o logo usa a imagem da skin. PNG transparente fica melhor."
          value={logo}
          onChange={setLogo}
        />
        <div className="ops-form__full sk-note">
          <b>Pintura completa?</b> Baixe o gabarito de vistas desta aeronave, pinte por cima sem mudar o tamanho e envie aqui.
          <button type="button" className="ops-btn ops-btn--sm ops-btn--ghost" disabled={tplBusy} onClick={() => void downloadTemplate()}>
            {tplBusy ? "Gerando…" : "Baixar gabarito"}
          </button>
        </div>
        {saving ? (
          <p className="ops-form__full ops-field__hint">
            Pintando… {cold ? "Primeira skin desta aeronave: o estúdio mapeia o modelo antes (até 1 minuto)." : "Leva alguns segundos."}
          </p>
        ) : null}
      </div>
    </Drawer>
  );
}

function PublishDrawer({
  ctx,
  project,
  onClose,
  onDone,
}: {
  ctx: Ctx;
  project: SkinProject;
  onClose: () => void;
  onDone: (p: SkinProject) => void;
}) {
  const version = project.versions.find((v) => v.n === project.confirmed_version)!;
  const existing = project.published ? ctx.state.rows.skins.find((r) => r.id === project.published!.skin_id) : undefined;
  const [row, setRow] = useState<Row>(() =>
    existing
      ? { ...existing }
      : {
          id: `skin_${project.aircraft.replace(/[^a-z0-9]/g, "")}_${slug(project.name) || "nova"}`,
          aircraft: project.aircraft_id,
          name: project.name,
          rarity: "epic",
          cost_dc: 300,
          active: true,
          project_id: project.id,
        },
  );
  const finish = version.params.finish ?? "satin";
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setRow((r) => ({ ...r, [k]: v }));
  const taken = !existing && ctx.state.rows.skins.some((r) => r.id === row.id);

  return (
    <Drawer
      kicker={`${project.aircraft_name} · versão ${version.n}`}
      title={existing ? "Atualizar na loja" : "Publicar na loja"}
      saveLabel={existing ? "Atualizar" : "Publicar"}
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={async () => {
        if (taken) {
          setError("Já existe uma skin com este identificador.");
          setBad("id");
          return;
        }
        setSaving(true);
        setError(null);
        setBad(null);
        try {
          const [texture, thumb] = await Promise.all([
            fetchAsDataUrl(versionFile(project, version.texture)),
            fetchAsDataUrl(versionFile(project, version.thumb)),
          ]);
          const res = await opsApi.saveSkin({ ...row, project_id: project.id, finish }, { texture, thumb });
          ctx.setState(res.state);
          const { project: p } = await studio.published(project.id, String(res.row.id));
          ctx.toast(existing ? "Skin atualizada na loja." : "Skin publicada na loja.");
          onDone(p);
        } catch (e) {
          const f = invalidField(e);
          setBad(f);
          setError(e instanceof StudioError ? studioErrorText(e) : opsErrorText(e));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="sk-publish">
        <img src={versionFile(project, version.thumb)} alt="" className="sk-publish__thumb" />
        <div className="ops-form">
          <Field label="Identificador" bad={bad === "id" || taken} hint="skin_ + letras minúsculas, números e _. Não muda depois." full>
            <TextIn value={row.id} disabled={!!existing} maxLength={53} onChange={(v) => set("id", v.toLowerCase())} />
          </Field>
          <Field label="Nome na loja" bad={bad === "name"}>
            <TextIn value={row.name} maxLength={40} onChange={(v) => set("name", v)} />
          </Field>
          <Field label="Raridade" bad={bad === "rarity"}>
            <Select value={String(row.rarity)} onChange={(v) => set("rarity", v)} options={RARITY} />
          </Field>
          <Field label="Preço (Dashi Coin)" bad={bad === "cost_dc"} hint={priceSuggestionHint("skin", String(row.rarity))}>
            <NumIn value={row.cost_dc} min={0} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
          </Field>
          <FieldGroup label="Na loja">
            <Switch on={row.active !== false} onChange={(v) => set("active", v)} label={row.active !== false ? "À venda" : "Fora da loja"} />
          </FieldGroup>
          <FieldGroup label="Acabamento">
            <span className="ops-field__hint">{SKIN_FINISH_LABEL[finish]} (da versão {version.n})</span>
          </FieldGroup>
        </div>
      </div>
    </Drawer>
  );
}

function EditPublished({ ctx, row, onClose }: { ctx: Ctx; row: Row; onClose: () => void }) {
  const [d, setD] = useState<Row>({ ...row });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setD((r) => ({ ...r, [k]: v }));
  return (
    <Drawer
      kicker={`Skin publicada · ${String(row.id)}`}
      title={String(row.name)}
      saving={saving}
      error={error}
      onClose={onClose}
      onSave={async () => {
        setSaving(true);
        setError(null);
        try {
          const res = await opsApi.saveSkin({ id: d.id, aircraft: d.aircraft, name: d.name, rarity: d.rarity, cost_dc: d.cost_dc, active: d.active, finish: d.finish ?? null });
          ctx.setState(res.state);
          ctx.toast("Skin salva.");
          onClose();
        } catch (e) {
          setBad(invalidField(e));
          setError(opsErrorText(e));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="sk-publish">
        <img src={apiUrl(String(row.thumb_url))} alt="" className="sk-publish__thumb" />
        <div className="ops-form">
          <Field label="Nome na loja" bad={bad === "name"}>
            <TextIn value={d.name} maxLength={40} onChange={(v) => set("name", v)} />
          </Field>
          <Field label="Raridade" bad={bad === "rarity"}>
            <Select value={String(d.rarity)} onChange={(v) => set("rarity", v)} options={RARITY} />
          </Field>
          <Field label="Preço (Dashi Coin)" bad={bad === "cost_dc"} hint={priceSuggestionHint("skin", String(d.rarity))}>
            <NumIn value={d.cost_dc} min={0} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
          </Field>
          <FieldGroup label="Na loja">
            <Switch on={d.active !== false} onChange={(v) => set("active", v)} label={d.active !== false ? "À venda" : "Fora da loja"} />
          </FieldGroup>
          <Field label="Acabamento" bad={bad === "finish"} hint="Muda só o brilho no jogo; a pintura continua a mesma.">
            <Select
              value={String(d.finish ?? "")}
              onChange={(v) => set("finish", v || null)}
              options={[["", "Original do modelo"], ...SKIN_FINISHES.map((f) => [f, SKIN_FINISH_LABEL[f]] as [string, string])]}
            />
          </Field>
          <p className="ops-form__full ops-field__hint">Para trocar a pintura, abra o projeto no estúdio, confirme outra versão e use “Atualizar na loja”.</p>
        </div>
      </div>
    </Drawer>
  );
}

/* ================================================================== */
/* Página                                                             */
/* ================================================================== */

type Online = "checking" | "on" | "off";

export function Skins({ ctx }: { ctx: Ctx }) {
  const [online, setOnline] = useState<Online>("checking");
  const [info, setInfo] = useState<Studio | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<SkinProject | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [draft, setDraft] = useState<SkinParams | null>(null);
  const [spots, setSpots] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<{ label: string; since: number } | null>(null);
  const [drawer, setDrawer] = useState<"new" | "publish" | null>(null);
  const [editRow, setEditRow] = useState<Row | null>(null);
  const [note, setNote] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const connect = useCallback(async () => {
    setOnline("checking");
    try {
      await studio.health();
      const [a, p] = await Promise.all([studio.aircraft(), studio.projects()]);
      setInfo(a);
      setProjects(p.projects);
      setOnline("on");
    } catch {
      setOnline("off");
    }
  }, []);

  useEffect(() => {
    void connect();
    // Prévias temporárias não ficam na lista de skins do jogo.
    return () => removeJetSkins((s) => s.id.startsWith("skin_pv_"));
  }, [connect]);

  const refreshList = useCallback(async () => {
    try {
      setProjects((await studio.projects()).projects);
    } catch {
      /* lista é secundária */
    }
  }, []);

  const version: SkinVersion | null = useMemo(
    () => project?.versions.find((v) => v.n === sel) ?? project?.versions[project.versions.length - 1] ?? null,
    [project, sel],
  );

  // Rascunho de ajuste acompanha a versão selecionada.
  const versionKey = version ? `${project?.id}:${version.n}` : null;
  useEffect(() => {
    setDraft(version ? clone(version.params) : null);
    setNote("");
  }, [versionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!project) return;
    studio
      .spots(project.aircraft)
      .then((r) => setSpots(r.spots))
      .catch(() => setSpots({}));
  }, [project?.aircraft]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (p: SkinProject, n?: number) => {
    setProject(p);
    setSel(n ?? p.versions[p.versions.length - 1]?.n ?? null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Chama o estúdio com o palco em "pintando"; true se deu certo. */
  const run = async (label: string, fn: () => Promise<{ project: SkinProject; version?: SkinVersion }>, ok?: string) => {
    if (busy) return false;
    setBusy({ label, since: Date.now() });
    try {
      const r = await fn();
      setProject(r.project);
      if (r.version) setSel(r.version.n);
      if (ok) ctx.toast(ok);
      void refreshList();
      return true;
    } catch (e) {
      ctx.toast(studioErrorText(e), true);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const published = [...ctx.state.rows.skins].sort((a, b) => Number(a.aircraft) - Number(b.aircraft) || String(a.name).localeCompare(String(b.name)));
  const aircraftName = (id: number) => info?.aircraft.find((a) => a.id === id)?.name ?? `Aeronave ${id}`;
  const visible = projects.filter((p) => p.status !== "archived");
  const changed = !!(draft && version && JSON.stringify(draft) !== JSON.stringify(version.params));
  const confirmed = project?.versions.find((v) => v.n === project.confirmed_version) ?? null;

  return (
    <>
      <PageHead
        kicker="Cosméticos · estúdio de skins"
        title="Skins"
        sub="Envie uma imagem e o estúdio pinta a aeronave sozinho. Veja em 3D, aprove ou peça outra versão, confirme e publique na loja."
        actions={
          online === "on" ? (
            <button type="button" className="ops-btn ops-btn--hot" onClick={() => setDrawer("new")}>
              + Nova skin
            </button>
          ) : null
        }
      />

      {online === "checking" ? (
        <Panel>
          <div className="ops-spin" aria-label="Conectando ao estúdio" />
        </Panel>
      ) : null}

      {online === "off" ? (
        <Panel title="Estúdio desligado" meta={SKINS_URL}>
          <div className="sk-offline">
            <p>
              A pintura roda no seu computador, no estúdio em Python. Abra um terminal na pasta do projeto e rode:
            </p>
            <pre className="sk-code">python skins/server.py</pre>
            <p className="ops-field__hint">Precisa de Python 3.10+ com numpy e Pillow. As skins já publicadas continuam valendo sem o estúdio.</p>
            <button type="button" className="ops-btn" onClick={() => void connect()}>
              Tentar de novo
            </button>
          </div>
        </Panel>
      ) : null}

      {online === "on" && info && project && version && draft ? (
        <section className="sk-studio">
          <div className="sk-studio__main">
            <Stage
              aircraftId={project.aircraft_id}
              texture={versionFile(project, version.texture)}
              thumb={versionFile(project, version.thumb)}
              skinId={previewSkinId(project, version.n)}
              busy={busy}
              finish={draft?.finish ?? version.params.finish}
            />
            <div className="sk-versions" role="listbox" aria-label="Versões">
              {project.versions.map((v) => (
                <button
                  key={v.n}
                  type="button"
                  role="option"
                  aria-selected={v.n === version.n}
                  className={`sk-version sk-version--${v.status}${v.n === version.n ? " is-on" : ""}`}
                  onClick={() => setSel(v.n)}
                >
                  <img src={versionFile(project, v.thumb)} alt="" />
                  <span className="sk-version__n">
                    V{v.n}
                    {project.confirmed_version === v.n ? " ★" : ""}
                  </span>
                  <span className="sk-version__st">{VERSION_LABEL[v.status]}</span>
                </button>
              ))}
            </div>
          </div>

          <aside className="sk-studio__side">
            <Panel
              title={project.name}
              meta={`${project.aircraft_name} · ${STATUS_LABEL[project.status] ?? project.status}`}
            >
              <div className="sk-sources">
                <figure>
                  <img src={studioFile(`/files/${project.id}/${project.image}`)} alt="" />
                  <figcaption>Imagem</figcaption>
                </figure>
                {project.reference ? (
                  <figure>
                    <img src={studioFile(`/files/${project.id}/${project.reference}`)} alt="" />
                    <figcaption>Referência</figcaption>
                  </figure>
                ) : null}
                <div className="sk-palette" title="Paleta extraída">
                  {project.palette.map((c) => (
                    <span key={c} style={{ background: c }} />
                  ))}
                </div>
              </div>
              <p className="sk-meta">
                Versão {version.n} · {ORIGIN_LABEL[version.origin] ?? version.origin} · {version.seconds}s · {relTime(version.created_at)}
                {version.note ? <em> — “{version.note}”</em> : null}
              </p>

              <div className="sk-decide">
                <button
                  type="button"
                  className={`ops-btn ops-btn--sm${version.status === "approved" ? " sk-ok" : ""}`}
                  disabled={!!busy}
                  onClick={() =>
                    void run("Salvando", () =>
                      studio.setStatus(project.id, version.n, version.status === "approved" ? "pending" : "approved", note),
                    )
                  }
                >
                  {version.status === "approved" ? "✓ Aprovada" : "Aprovar"}
                </button>
                <button
                  type="button"
                  className={`ops-btn ops-btn--sm ops-btn--ghost${version.status === "rejected" ? " sk-bad" : ""}`}
                  disabled={!!busy}
                  onClick={() =>
                    void run("Salvando", () =>
                      studio.setStatus(project.id, version.n, version.status === "rejected" ? "pending" : "rejected", note),
                    )
                  }
                >
                  {version.status === "rejected" ? "✕ Reprovada" : "Reprovar"}
                </button>
                <button
                  type="button"
                  className="ops-btn ops-btn--sm"
                  disabled={!!busy || version.params.template === "gabarito"}
                  title={version.params.template === "gabarito" ? "Pintura completa não tem variação" : undefined}
                  onClick={() => void run("Gerando variação", () => studio.variation(project.id, version.n), "Nova variação pronta.")}
                >
                  Gerar variação
                </button>
              </div>
              <Field label="Observação (opcional)" hint="Fica registrada na versão ao aprovar, reprovar ou ajustar.">
                <TextIn value={note} maxLength={200} placeholder="Ex.: logo maior na deriva" onChange={setNote} />
              </Field>

              <div className="sk-confirm">
                {version.status === "approved" && project.confirmed_version !== version.n ? (
                  <button
                    type="button"
                    className="ops-btn ops-btn--hot"
                    disabled={!!busy}
                    onClick={() =>
                      void run("Confirmando", () => studio.confirm(project.id, version.n), `Versão ${version.n} confirmada.`).then((ok) => {
                        if (ok) setDrawer("publish");
                      })
                    }
                  >
                    Confirmar versão {version.n}
                  </button>
                ) : null}
                {confirmed ? (
                  <button type="button" className="ops-btn ops-btn--hot" disabled={!!busy} onClick={() => setDrawer("publish")}>
                    {project.published ? "Atualizar na loja" : "Publicar na loja"} (V{confirmed.n})
                  </button>
                ) : version.status !== "approved" ? (
                  <span className="ops-field__hint">Aprove uma versão para confirmar e publicar.</span>
                ) : null}
                {project.published ? (
                  <span className="ops-pill ops-pill--live">Na loja · {project.published.skin_id}</span>
                ) : null}
              </div>
            </Panel>

            <Panel title="Ajustar" meta={changed ? "alterações não geradas" : "a partir desta versão"}>
              <Adjust
                draft={draft}
                setDraft={setDraft}
                studioInfo={info}
                spots={spots}
                palette={project.palette}
                isSheet={project.is_sheet}
                project={project}
                uploadingLogo={uploadingLogo}
                onUploadLogo={async (image) => {
                  setUploadingLogo(true);
                  try {
                    const r = await studio.addLogo(project.id, image);
                    setProject(r.project);
                    setDraft((d) => (d ? { ...d, logo: { ...d.logo, enabled: true, image: r.logo.file, remove_bg: !r.logo.has_alpha } } : d));
                    ctx.toast("Imagem do logo enviada. Clique em Gerar com ajustes.");
                  } catch (e) {
                    ctx.toast(studioErrorText(e), true);
                  } finally {
                    setUploadingLogo(false);
                  }
                }}
              />
              <div className="sk-adjust__foot">
                <button type="button" className="ops-btn ops-btn--ghost ops-btn--sm" disabled={!changed || !!busy} onClick={() => setDraft(clone(version.params))}>
                  Desfazer
                </button>
                <button
                  type="button"
                  className="ops-btn ops-btn--hot"
                  disabled={!changed || !!busy}
                  onClick={() => {
                    const { palette: _palette, ...params } = draft;
                    void run("Pintando ajuste", () => studio.adjust(project.id, params, version.n, note), "Ajuste pronto.");
                  }}
                >
                  Gerar com ajustes
                </button>
              </div>
            </Panel>
          </aside>
        </section>
      ) : null}

      {online === "on" ? (
        <div className="ops-grid ops-grid--2" style={{ marginTop: 16 }}>
          <Panel title="Projetos no estúdio" meta={`${visible.length} ${visible.length === 1 ? "projeto" : "projetos"}`}>
            {visible.length === 0 ? (
              <Empty title="Nenhum projeto">Clique em “Nova skin” e envie uma imagem.</Empty>
            ) : (
              <div className="sk-cards">
                {visible.map((p) => (
                  <article key={p.id} className={`sk-card${project?.id === p.id ? " is-on" : ""}`}>
                    {p.thumb ? <img src={studioFile(p.thumb)} alt="" /> : <div className="sk-card__ph" />}
                    <div className="sk-card__body">
                      <span className="ops-cell-title">{p.name}</span>
                      <span className="ops-cell-id">
                        {p.aircraft_name} · {p.versions} {p.versions === 1 ? "versão" : "versões"} · {relTime(p.updated_at)}
                      </span>
                      <span className={`ops-pill ops-pill--${p.status === "published" ? "live" : p.status === "confirmed" ? "soon" : "off"}`}>
                        {STATUS_LABEL[p.status]}
                      </span>
                    </div>
                    <div className="sk-card__actions">
                      <button
                        type="button"
                        className="ops-link"
                        onClick={() =>
                          studio
                            .project(p.id)
                            .then((r) => open(r.project, r.project.confirmed_version ?? undefined))
                            .catch((e) => ctx.toast(studioErrorText(e), true))
                        }
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        className="ops-link ops-link--danger"
                        onClick={() =>
                          studio
                            .archive(p.id)
                            .then(() => {
                              if (project?.id === p.id) setProject(null);
                              ctx.toast("Projeto arquivado.");
                              return refreshList();
                            })
                            .catch((e) => ctx.toast(studioErrorText(e), true))
                        }
                      >
                        Arquivar
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Panel>
          <PublishedPanel ctx={ctx} rows={published} aircraftName={aircraftName} onEdit={setEditRow} />
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <PublishedPanel ctx={ctx} rows={published} aircraftName={aircraftName} onEdit={setEditRow} />
        </div>
      )}

      {drawer === "new" && info ? (
        <NewProject
          info={info}
          onClose={() => setDrawer(null)}
          onCreated={(p) => {
            setDrawer(null);
            open(p);
            ctx.toast("Skin pintada. Confira em 3D.");
            void refreshList();
            void studio.aircraft().then(setInfo).catch(() => undefined);
          }}
        />
      ) : null}
      {drawer === "publish" && project && project.confirmed_version ? (
        <PublishDrawer
          ctx={ctx}
          project={project}
          onClose={() => setDrawer(null)}
          onDone={(p) => {
            setDrawer(null);
            setProject(p);
            void refreshList();
          }}
        />
      ) : null}
      {editRow ? <EditPublished ctx={ctx} row={editRow} onClose={() => setEditRow(null)} /> : null}
    </>
  );
}

function PublishedPanel({
  ctx,
  rows,
  aircraftName,
  onEdit,
}: {
  ctx: Ctx;
  rows: Row[];
  aircraftName: (id: number) => string;
  onEdit: (r: Row) => void;
}) {
  const toggle = async (r: Row) => {
    const next = r.active === false;
    try {
      const res = await opsApi.toggle("skins", String(r.id), next);
      ctx.setState(res.state);
      ctx.toast(next ? "Skin de volta à loja." : "Skin tirada da loja.");
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    }
  };
  return (
    <Panel title="Publicadas na loja" meta={`${rows.filter((r) => r.active !== false).length} à venda`}>
      {rows.length === 0 ? (
        <Empty title="Nenhuma skin publicada">Confirme uma versão no estúdio e publique.</Empty>
      ) : (
        <div className="sk-cards">
          {rows.map((r) => (
            <article key={String(r.id)} className={`sk-card${r.active === false ? " is-off" : ""}`}>
              <img src={apiUrl(String(r.thumb_url))} alt="" />
              <div className="sk-card__body">
                <span className="ops-cell-title">{String(r.name)}</span>
                <span className="ops-cell-id">
                  {aircraftName(Number(r.aircraft))} · {RARITY_LABEL[String(r.rarity)] ?? String(r.rarity)} · {fmt(Number(r.cost_dc))} DC
                </span>
                <span className="ops-cell-id">
                  {String(r.id)}
                  {r.created_at ? ` · desde ${fmtDateTime(r.created_at)}` : ""}
                </span>
              </div>
              <div className="sk-card__actions">
                <button type="button" className="ops-link" onClick={() => onEdit(r)}>
                  Editar
                </button>
                <button type="button" className="ops-link ops-link--danger" onClick={() => void toggle(r)}>
                  {r.active === false ? "Ligar" : "Desligar"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
