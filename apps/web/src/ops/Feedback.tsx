import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_FEEDBACK_FORM,
  FEEDBACK_LIMITS,
  feedbackFormFromRows,
  type FeedbackEntry,
  type FeedbackForm,
  type FeedbackPage as Page,
  type FeedbackStatus,
} from "@afd/economy";
import { FeedbackFields, type FeedbackValues } from "../feedback/FeedbackFields";
import { FEEDBACK_HASH } from "../feedback/openFeedback";
import { invalidField, opsApi, opsErrorText } from "./api";
import type { Ctx } from "./Sections";
import { Empty, Field, PageHead, Panel, Switch, TextIn, fmtDateTime, relTime } from "./ui";

type Filter = FeedbackStatus | "all";

const STATUS_LABEL: Record<FeedbackStatus, string> = { new: "Novo", answered: "Respondido", archived: "Arquivado" };
const STATUS_PILL: Record<FeedbackStatus, string> = { new: "hot", answered: "live", archived: "off" };

export function FeedbackPage({ ctx, onNewCount }: { ctx: Ctx; onNewCount: (n: number) => void }) {
  const [tab, setTab] = useState<"inbox" | "form">("inbox");
  const open = feedbackFormFromRows(ctx.state.rows.feedback_form ?? []).form?.enabled === true;
  return (
    <>
      <PageHead
        kicker="Jogadores · feedback"
        title="Feedback"
        sub="O que os pilotos mandam pelo formulário do jogo, e o formulário em si."
      />
      {open ? null : (
        <p className="ops-note ops-note--warn">O formulário está fechado: ligue na aba Formulário para receber respostas.</p>
      )}
      <div className="ops-tabs" role="tablist">
        {(
          [
            ["inbox", "Respostas"],
            ["form", "Formulário"],
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ops-tab${tab === t ? " is-on" : ""}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "inbox" ? <Inbox ctx={ctx} onNewCount={onNewCount} /> : <FormEditor ctx={ctx} />}
    </>
  );
}

function Inbox({ ctx, onNewCount }: { ctx: Ctx; onNewCount: (n: number) => void }) {
  const [filter, setFilter] = useState<Filter>("new");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await opsApi.feedback(filter === "all" ? "" : filter, offset);
      setPage(next);
      onNewCount(next.counts.new);
    } catch (e) {
      setError(opsErrorText(e));
    }
    // onNewCount muda a cada render do painel; não é motivo para recarregar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = page?.counts;
  const filters: [Filter, string][] = [
    ["new", `Novos${counts ? ` (${counts.new})` : ""}`],
    ["answered", `Respondidos${counts ? ` (${counts.answered})` : ""}`],
    ["archived", `Arquivados${counts ? ` (${counts.archived})` : ""}`],
    ["all", "Todos"],
  ];

  return (
    <>
      <div className="ops-fdb-bar">
        <div className="ops-chips">
          {filters.map(([f, label]) => (
            <button
              key={f}
              type="button"
              className={`ops-chip${filter === f ? " is-on" : ""}`}
              onClick={() => {
                setFilter(f);
                setOffset(0);
                setPage(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="ops-btn ops-btn--ghost" onClick={() => void load()}>
          Atualizar
        </button>
      </div>
      {error ? <p className="ops-note ops-note--warn">{error}</p> : null}
      {!page ? (
        error ? null : <div className="ops-spin" aria-label="Carregando" />
      ) : !page.entries.length ? (
        <Empty title="Nada por aqui">Nenhum feedback neste filtro.</Empty>
      ) : (
        <div className="ops-grid">
          {page.entries.map((e) => (
            <EntryCard key={e.id} entry={e} ctx={ctx} onChanged={load} />
          ))}
        </div>
      )}
      {page && page.total > 30 ? (
        <div className="ops-fdb-bar">
          <span className="ops-panel__meta">
            {offset + 1}–{offset + page.entries.length} de {page.total}
          </span>
          <div className="ops-chips">
            <button type="button" className="ops-chip" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 30))}>
              ‹ Mais novos
            </button>
            <button type="button" className="ops-chip" disabled={offset + 30 >= page.total} onClick={() => setOffset(offset + 30)}>
              Mais antigos ›
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function EntryCard({ entry, ctx, onChanged }: { entry: FeedbackEntry; ctx: Ctx; onChanged: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const canReply = !!entry.playerId && entry.registered;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      ctx.toast(ok);
      await onChanged();
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="ops-panel ops-fdb">
      <header className="ops-fdb__head">
        <span className={`ops-pill ops-pill--${STATUS_PILL[entry.status]}`}>{STATUS_LABEL[entry.status]}</span>
        <strong>{entry.category}</strong>
        {entry.playerId ? (
          <a href={`#players/${encodeURIComponent(entry.playerId)}`}>{entry.callsign || entry.playerId}</a>
        ) : (
          <span>Sem sessão</span>
        )}
        <span className="ops-panel__meta">
          {entry.registered ? "conta vinculada" : entry.playerId ? "convidado" : "anônimo"}
        </span>
        {entry.rating ? <span className="ops-fdb__rating">Nota {entry.rating}/5</span> : null}
        <time className="ops-panel__meta ops-fdb__when" title={fmtDateTime(entry.createdAt)}>
          {relTime(entry.createdAt)}
        </time>
      </header>
      <p className="ops-fdb__msg">{entry.message}</p>
      {entry.answers.map((a) => (
        <p className="ops-fdb__answer" key={a.question}>
          <span>{a.question}</span> {a.answer}
        </p>
      ))}
      <p className="ops-fdb__ctx" title={entry.context.userAgent}>
        {[entry.context.screen?.replace("tela--", "tela: "), entry.context.version && `v${entry.context.version}`, entry.context.viewport]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {entry.reply ? (
        <div className="ops-fdb__reply">
          <span className="ops-panel__meta">
            Resposta de {entry.repliedBy} {entry.repliedAt ? `· ${fmtDateTime(entry.repliedAt)}` : ""}
          </span>
          <p>{entry.reply}</p>
        </div>
      ) : canReply ? (
        <TextIn area value={text} onChange={setText} maxLength={FEEDBACK_LIMITS.reply} placeholder="Escreva a resposta (chega no Correio do piloto)" />
      ) : (
        <p className="ops-fdb__ctx">Sem conta vinculada: não dá para responder.</p>
      )}
      <footer className="ops-fdb__foot">
        <button
          type="button"
          className="ops-btn ops-btn--ghost"
          disabled={busy}
          onClick={() =>
            void act(
              () => opsApi.archiveFeedback(entry.id, entry.status !== "archived"),
              entry.status === "archived" ? "Feedback reaberto." : "Feedback arquivado.",
            )
          }
        >
          {entry.status === "archived" ? "Reabrir" : "Arquivar"}
        </button>
        {canReply && !entry.reply ? (
          <button
            type="button"
            className="ops-btn ops-btn--hot"
            disabled={busy || text.trim().length < 2}
            onClick={() => void act(() => opsApi.replyFeedback(entry.id, text), "Resposta enviada para o Correio.")}
          >
            {busy ? "Enviando…" : "Responder"}
          </button>
        ) : null}
      </footer>
    </article>
  );
}

function FormEditor({ ctx }: { ctx: Ctx }) {
  const rows = ctx.state.rows.feedback_form ?? [];
  const initial = useMemo<FeedbackForm>(
    () => feedbackFormFromRows(rows).form ?? DEFAULT_FEEDBACK_FORM,
    // Recarrega só quando a linha salva muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(rows)],
  );
  const toDraft = (f: FeedbackForm) => ({
    ...f,
    // Texto livre enquanto edita: uma categoria por linha.
    categories: f.categories.join("\n"),
    questions: Array.from({ length: FEEDBACK_LIMITS.questions }, (_, i) => f.questions[i] ?? ""),
  });
  const [d, setD] = useState(() => toDraft(initial));
  useEffect(() => setD(toDraft(initial)), [initial]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  const [preview, setPreview] = useState<FeedbackValues>({ category: "", message: "", rating: null, answers: [] });

  type Draft = ReturnType<typeof toDraft>;
  const set = <K extends keyof Draft>(key: K, v: Draft[K]) => setD((x) => ({ ...x, [key]: v }));
  const bad = (f: string) => badField === f;
  const built: FeedbackForm = {
    ...d,
    categories: d.categories.split("\n").map((s) => s.trim()).filter(Boolean),
    questions: d.questions.map((s) => s.trim()).filter(Boolean),
  };
  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(initial));
  const link = `${window.location.origin}/${FEEDBACK_HASH}`;

  const save = async () => {
    setSaving(true);
    setError(null);
    setBadField(null);
    try {
      const res = await opsApi.saveFeedbackForm({ ...built });
      ctx.setState(res.state);
      ctx.toast(built.enabled ? "Formulário salvo e aberto." : "Formulário salvo (fechado).");
    } catch (e) {
      setError(opsErrorText(e));
      setBadField(invalidField(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {error ? <p className="ops-note ops-note--warn">{error}</p> : null}
      <div className="ops-grid ops-grid--2">
        <Panel title="Configurar" meta={d.enabled ? "aberto" : "fechado"}>
          <div className="ops-form">
            <div className="ops-form__full">
              <Switch on={d.enabled} onChange={(v) => set("enabled", v)} label="Receber feedback" />
            </div>
            <Field label="Título" full bad={bad("title")}>
              <TextIn value={d.title} onChange={(v) => set("title", v)} maxLength={FEEDBACK_LIMITS.title} />
            </Field>
            <Field label="Texto de abertura" full bad={bad("intro")}>
              <TextIn area value={d.intro} onChange={(v) => set("intro", v)} maxLength={FEEDBACK_LIMITS.intro} />
            </Field>
            <Field label="Categorias" hint={`Uma por linha, até ${FEEDBACK_LIMITS.categories}`} full bad={bad("categories")}>
              <TextIn area value={d.categories} onChange={(v) => set("categories", v)} />
            </Field>
            <Field label="Pergunta principal" full bad={bad("messageLabel")}>
              <TextIn value={d.messageLabel} onChange={(v) => set("messageLabel", v)} maxLength={FEEDBACK_LIMITS.messageLabel} />
            </Field>
            {d.questions.map((q, i) => (
              <Field key={i} label={`Pergunta extra ${i + 1}`} hint="Vazia = não aparece" full bad={bad("questions")}>
                <TextIn
                  value={q}
                  onChange={(v) => set("questions", d.questions.map((x, k) => (k === i ? v : x)))}
                  maxLength={FEEDBACK_LIMITS.question}
                />
              </Field>
            ))}
            <div className="ops-form__full">
              <Switch on={d.ratingEnabled} onChange={(v) => set("ratingEnabled", v)} label="Pedir nota de 1 a 5" />
            </div>
            <Field label="Pergunta da nota" full bad={bad("ratingLabel")}>
              <TextIn value={d.ratingLabel} onChange={(v) => set("ratingLabel", v)} maxLength={FEEDBACK_LIMITS.ratingLabel} />
            </Field>
            <Field label="Mensagem de agradecimento" full bad={bad("thanks")}>
              <TextIn value={d.thanks} onChange={(v) => set("thanks", v)} maxLength={FEEDBACK_LIMITS.thanks} />
            </Field>
            <Field label="Aviso para convidados" hint="Vazio = sem aviso" full bad={bad("guestNote")}>
              <TextIn value={d.guestNote} onChange={(v) => set("guestNote", v)} maxLength={FEEDBACK_LIMITS.guestNote} />
            </Field>
          </div>
          <div className="ops-fdb__foot">
            <button type="button" className="ops-btn ops-btn--ghost" disabled={!dirty || saving} onClick={() => setD(toDraft(initial))}>
              Descartar
            </button>
            <button type="button" className="ops-btn ops-btn--hot" disabled={(!dirty && rows.length > 0) || saving} onClick={() => void save()}>
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          </div>
        </Panel>
        <Panel title="Prévia" delay={60}>
          <div className="ops-fdb-preview">
            <h3 className="fdb__title">{d.title}</h3>
            {d.intro ? <p className="fdb__intro">{d.intro}</p> : null}
            <FeedbackFields form={built} values={preview} onChange={setPreview} />
            {d.guestNote ? <p className="fdb__note">{d.guestNote}</p> : null}
          </div>
          <div className="ops-fdb-link">
            <span className="ops-field__label">Link do formulário (para Discord, WhatsApp etc.)</span>
            <code>{link}</code>
            <button
              type="button"
              className="ops-btn ops-btn--ghost"
              onClick={() =>
                void navigator.clipboard.writeText(link).then(
                  () => ctx.toast("Link copiado."),
                  () => ctx.toast("Não deu para copiar.", true),
                )
              }
            >
              Copiar
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}
