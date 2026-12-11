import { useEffect, useMemo, useState } from "react";
import {
  BANNER_LIMITS,
  DEFAULT_SITE_BANNER,
  bannerFromRows,
  feedbackFormFromRows,
  type BannerEffect,
  type SiteBanner,
} from "@afd/economy";
import { BetaBannerView } from "../banner/BetaBannerView";
import { invalidField, opsApi, opsErrorText } from "./api";
import type { Ctx } from "./Sections";
import { Field, NumIn, PageHead, Panel, Select, Switch, TextIn } from "./ui";

const EFFECTS: [BannerEffect, string][] = [
  ["shine", "Feixe de luz"],
  ["stripes", "Listras em movimento"],
  ["pulse", "Pulsar"],
  ["none", "Sem efeito"],
];

type Draft = Omit<SiteBanner, "fontSize"> & { fontSize: number | "" };

function ColorIn({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="ops-color">
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Escolher cor"
      />
      <TextIn value={value} onChange={onChange} maxLength={7} placeholder="#c8161d" />
    </div>
  );
}

export function BannerPage({ ctx }: { ctx: Ctx }) {
  const rows = ctx.state.rows.site_banner ?? [];
  const initial = useMemo<Draft>(
    () => bannerFromRows(rows).banner ?? DEFAULT_SITE_BANNER,
    // Recarrega só quando a linha salva muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(rows)],
  );
  const [d, setD] = useState(initial);
  useEffect(() => setD(initial), [initial]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);

  const set = <K extends keyof Draft>(key: K, v: Draft[K]) => setD((x) => ({ ...x, [key]: v }));
  const bad = (f: string) => badField === f;
  const formOpen = feedbackFormFromRows(ctx.state.rows.feedback_form ?? []).form?.enabled === true;
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  /** Prévia: o que der para desenhar, mesmo com um campo ainda incompleto. */
  const preview: SiteBanner = { ...d, fontSize: Number(d.fontSize) || DEFAULT_SITE_BANNER.fontSize };

  const save = async () => {
    setSaving(true);
    setError(null);
    setBadField(null);
    try {
      const res = await opsApi.saveBanner({ ...d });
      ctx.setState(res.state);
      ctx.toast(d.enabled ? "Faixa salva e ligada." : "Faixa salva (desligada).");
    } catch (e) {
      setError(opsErrorText(e));
      setBadField(invalidField(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHead
        kicker="Conteúdo · aviso"
        title="Faixa de aviso"
        sub="Faixa no topo dos menus do jogo (ex.: BETA). Não aparece durante o voo."
        actions={
          <>
            <button type="button" className="ops-btn ops-btn--ghost" disabled={!dirty || saving} onClick={() => setD(initial)}>
              Descartar
            </button>
            <button type="button" className="ops-btn ops-btn--hot" disabled={(!dirty && rows.length > 0) || saving} onClick={() => void save()}>
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          </>
        }
      />
      {error ? <p className="ops-note ops-note--warn">{error}</p> : null}
      <div className="ops-grid">
        <Panel title="Prévia" meta={d.enabled ? "ligada" : "desligada"}>
          <div className={`ops-bnr-preview${d.enabled ? "" : " is-off"}`}>
            <BetaBannerView banner={preview} />
          </div>
        </Panel>
        <Panel title="Conteúdo" delay={60}>
          <div className="ops-form">
            <div className="ops-form__full">
              <Switch on={d.enabled} onChange={(v) => set("enabled", v)} label="Mostrar a faixa no jogo" />
            </div>
            <Field label="Selo" hint="Destaque antes do texto; vazio = sem selo" bad={bad("tag")}>
              <TextIn value={d.tag} onChange={(v) => set("tag", v)} maxLength={BANNER_LIMITS.tag} />
            </Field>
            <Field label="Tamanho da fonte (px)" hint={`${BANNER_LIMITS.fontMin} a ${BANNER_LIMITS.fontMax}`} bad={bad("fontSize")}>
              <NumIn value={d.fontSize} onChange={(v) => set("fontSize", v)} min={BANNER_LIMITS.fontMin} max={BANNER_LIMITS.fontMax} />
            </Field>
            <Field label="Texto" full bad={bad("text")}>
              <TextIn value={d.text} onChange={(v) => set("text", v)} maxLength={BANNER_LIMITS.text} />
            </Field>
            <Field label="Cor da faixa" bad={bad("bgColor")}>
              <ColorIn value={d.bgColor} onChange={(v) => set("bgColor", v)} />
            </Field>
            <Field label="Cor do texto e do selo" bad={bad("textColor")}>
              <ColorIn value={d.textColor} onChange={(v) => set("textColor", v)} />
            </Field>
            <Field label="Efeito" bad={bad("effect")}>
              <Select value={d.effect} onChange={(v) => set("effect", v)} options={EFFECTS} />
            </Field>
            <div className="ops-form__section">Botão</div>
            <div className="ops-form__full">
              <Switch on={d.buttonEnabled} onChange={(v) => set("buttonEnabled", v)} label="Mostrar botão com link" />
            </div>
            <Field label="O que o botão faz" full bad={bad("buttonAction")}>
              <Select
                value={d.buttonAction}
                onChange={(v) => set("buttonAction", v)}
                options={[
                  ["feedback", "Abrir o formulário de feedback"],
                  ["link", "Abrir um link"],
                ]}
              />
            </Field>
            {d.buttonAction === "feedback" && !formOpen ? (
              <p className="ops-note ops-note--warn ops-form__full">
                O formulário está fechado. Ligue em Jogadores → Feedback → Formulário.
              </p>
            ) : null}
            <Field label="Texto do botão" bad={bad("buttonLabel")}>
              <TextIn value={d.buttonLabel} onChange={(v) => set("buttonLabel", v)} maxLength={BANNER_LIMITS.buttonLabel} />
            </Field>
            <Field label="Cor do botão" bad={bad("buttonColor")}>
              <ColorIn value={d.buttonColor} onChange={(v) => set("buttonColor", v)} />
            </Field>
            {d.buttonAction === "link" ? (
              <Field label="Link" full hint="https://… ou mailto:…" bad={bad("buttonUrl")}>
                <TextIn value={d.buttonUrl} onChange={(v) => set("buttonUrl", v)} maxLength={BANNER_LIMITS.buttonUrl} placeholder="https://" />
              </Field>
            ) : null}
          </div>
        </Panel>
      </div>
    </>
  );
}
