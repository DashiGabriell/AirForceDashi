/**
 * Editor de emblema em camadas (Cosméticos → Emblemas).
 *
 * À esquerda o emblema no tamanho de trabalho: clicar seleciona a camada,
 * arrastar move (encaixa no centro), setas ajustam fino. À direita os dados
 * do item, a lista de camadas (formas da biblioteca, texto e imagem própria)
 * e as propriedades da camada escolhida. Embaixo, a prévia nos tamanhos reais
 * (cartão do piloto, placar e cauda do avião) e a conferência da arte.
 *
 * Publicar gera o PNG 1024 transparente + miniatura (mesma rota das molduras)
 * e guarda as camadas para reeditar depois.
 */
import { COSMETIC_ID_PREFIX, EMBLEM_SPEC } from "@afd/economy";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { invalidField, opsApi, opsErrorText, type Row } from "./api";
import type { ImageCheck } from "./cosmeticImage";
import {
  EMBLEM_FONTS,
  EMBLEM_PALETTE,
  EMBLEM_SHAPES,
  IMAGE_LAYERS_MAX,
  TEXT_MAX,
  drawEmblem,
  drawSelection,
  ensureAssets,
  exportEmblem,
  hitLayer,
  newImageLayer,
  newShapeLayer,
  newTextLayer,
  parseLayers,
  readLayerImage,
  serializeLayers,
  shapeById,
  starterLayers,
  type EmblemExport,
  type EmblemFontId,
  type EmblemLayer,
} from "./emblemArt";
import type { Ctx } from "./Sections";
import { Drawer, Field, FieldGroup, NumIn, Select, Switch, TextIn, priceSuggestionHint } from "./ui";

const RARITY: [string, string][] = [
  ["common", "Comum"],
  ["rare", "Rara"],
  ["epic", "Épica"],
  ["legendary", "Lendária"],
];
const PREFIX = COSMETIC_ID_PREFIX.emblem;
/** Resolução interna do canvas de trabalho (o CSS mostra na metade). */
const WORK = 840;
const SNAP = 0.012;

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

// ── Histórico (desfazer / refazer) ──────────────────────────────────

interface History {
  past: EmblemLayer[][];
  now: EmblemLayer[];
  future: EmblemLayer[][];
  /** Última alteração "contínua" (slider, arrasto): junta numa só entrada. */
  key: string | null;
  at: number;
}

function useLayerHistory(initial: () => EmblemLayer[]) {
  const [h, setH] = useState<History>(() => ({ past: [], now: initial(), future: [], key: null, at: 0 }));
  const commit = useCallback((next: EmblemLayer[], key: string | null = null) => {
    setH((cur) => {
      const t = performance.now();
      if (key && cur.key === key && t - cur.at < 900) return { ...cur, now: next, at: t };
      return { past: [...cur.past.slice(-60), cur.now], now: next, future: [], key, at: t };
    });
  }, []);
  const undo = useCallback(() => {
    setH((cur) => (cur.past.length ? { past: cur.past.slice(0, -1), now: cur.past[cur.past.length - 1]!, future: [cur.now, ...cur.future], key: null, at: 0 } : cur));
  }, []);
  const redo = useCallback(() => {
    setH((cur) => (cur.future.length ? { past: [...cur.past, cur.now], now: cur.future[0]!, future: cur.future.slice(1), key: null, at: 0 } : cur));
  }, []);
  return { layers: h.now, commit, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0, edited: h.past.length > 0 };
}

// ── Peças de interface ──────────────────────────────────────────────

function ColorPick({ value, onChange, allowNone, label }: { value: string | null; onChange: (v: string | null) => void; allowNone?: boolean; label: string }) {
  return (
    <div className="emb-colors" role="group" aria-label={label}>
      {allowNone ? (
        <button type="button" className={`emb-swatch emb-swatch--none${value == null ? " is-on" : ""}`} title="Sem" aria-label="Sem" aria-pressed={value == null} onClick={() => onChange(null)} />
      ) : null}
      {EMBLEM_PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          className={`emb-swatch${value?.toLowerCase() === c ? " is-on" : ""}`}
          style={{ background: c }}
          title={c.toUpperCase()}
          aria-label={c.toUpperCase()}
          aria-pressed={value?.toLowerCase() === c}
          onClick={() => onChange(c)}
        />
      ))}
      <label className={`emb-swatch emb-swatch--pick${value && !EMBLEM_PALETTE.includes(value.toLowerCase()) ? " is-on" : ""}`} title="Outra cor">
        <span style={{ background: value ?? "#ffffff" }} />
        <input type="color" value={value ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: outra cor`} />
      </label>
    </div>
  );
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="sk-slider emb-slider">
      <span className="ops-field__label">
        {label} <b>{fmt(value)}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** O emblema desenhado num canvas pequeno (prévias). */
function EmblemThumb({ layers, size, tick }: { layers: EmblemLayer[]; size: number; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const px = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
    c.width = px;
    c.height = px;
    drawEmblem(c.getContext("2d")!, layers, px);
  }, [layers, size, tick]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden />;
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

const layerLabel = (l: EmblemLayer) => (l.type === "text" ? `“${l.text || "…"}”` : l.name);
const layerKind = (l: EmblemLayer) => (l.type === "shape" ? "Forma" : l.type === "text" ? "Texto" : "Imagem");

// ── Editor ──────────────────────────────────────────────────────────

export function EmblemEditor({ ctx, row, onClose }: { ctx: Ctx; row: Row | null; onClose: () => void }) {
  const meta0 = (row?.meta && typeof row.meta === "object" ? row.meta : {}) as Row;
  const [d, setD] = useState<Row>(() => ({
    id: row ? String(row.id) : "",
    name: row ? String(row.name) : "",
    rarity: row ? String(row.rarity) : "common",
    cost_dc: row ? Number(row.cost_dc) : 120,
    active: row ? row.active !== false : true,
  }));
  const set = (k: string, v: unknown) => setD((r) => ({ ...r, [k]: v }));
  const [idTouched, setIdTouched] = useState(false);
  const { layers, commit, undo, redo, canUndo, canRedo, edited } = useLayerHistory(() => {
    const saved = parseLayers(meta0.layers);
    return saved.length || row ? saved : starterLayers();
  });
  const [selId, setSelId] = useState<string | null>(() => null);
  const [library, setLibrary] = useState(false);
  const [tick, setTick] = useState(0);
  const [snap, setSnap] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [art, setArt] = useState<EmblemExport | null>(null);
  const [checking, setChecking] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [noAlpha, setNoAlpha] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<string | null>(null);
  const drag = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);

  const sel = layers.find((l) => l.id === selId) ?? null;
  const idSuffix = row ? String(row.id).slice(PREFIX.length) : idTouched ? String(d.id) : slug(String(d.name));
  const fullId = row ? String(row.id) : `${PREFIX}${idSuffix}`;
  // Emblema publicado sem mexer nas camadas: não sobe imagem (versão fica).
  const artChanged = !row || edited;

  // Fontes e imagens prontas → redesenha.
  useEffect(() => {
    let live = true;
    void ensureAssets(layers).then(() => live && setTick((t) => t + 1));
    return () => {
      live = false;
    };
  }, [layers]);

  // Canvas de trabalho.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    drawEmblem(g, layers, WORK);
    if (sel && !sel.hidden) drawSelection(g, sel, WORK, 1);
    if (drag.current && (snap.x || snap.y)) {
      g.save();
      g.strokeStyle = "rgba(125, 255, 160, 0.8)";
      g.lineWidth = 1;
      g.setLineDash([6, 6]);
      g.beginPath();
      if (snap.x) {
        g.moveTo(WORK / 2, 0);
        g.lineTo(WORK / 2, WORK);
      }
      if (snap.y) {
        g.moveTo(0, WORK / 2);
        g.lineTo(WORK, WORK / 2);
      }
      g.stroke();
      g.restore();
    }
  }, [layers, sel, tick, snap]);

  // Conferência (gera o PNG) com pequena espera.
  useEffect(() => {
    let live = true;
    setChecking(true);
    const t = window.setTimeout(() => {
      exportEmblem(layers)
        .then((r) => live && setArt(r))
        .catch(() => live && setArt({ ok: false, checks: [{ level: "error", text: "Não foi possível gerar a imagem do emblema." }] }))
        .finally(() => live && setChecking(false));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [layers]);

  const patch = (id: string, p: Partial<EmblemLayer>, key?: string) =>
    commit(
      layers.map((l) => (l.id === id ? ({ ...l, ...p } as EmblemLayer) : l)),
      key ? `${id}:${key}` : null,
    );
  const add = (l: EmblemLayer) => {
    commit([...layers, l]);
    setSelId(l.id);
  };
  const remove = (id: string) => {
    commit(layers.filter((l) => l.id !== id));
    if (selId === id) setSelId(null);
  };
  const move = (id: string, dir: 1 | -1) => {
    const i = layers.findIndex((l) => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= layers.length) return;
    const next = [...layers];
    [next[i], next[j]] = [next[j]!, next[i]!];
    commit(next);
  };
  const duplicate = (id: string) => {
    const l = layers.find((x) => x.id === id);
    if (!l) return;
    const copy = { ...l, id: Math.random().toString(36).slice(2, 9), x: l.x + 0.03, y: l.y + 0.03 } as EmblemLayer;
    const i = layers.indexOf(l);
    commit([...layers.slice(0, i + 1), copy, ...layers.slice(i + 1)]);
    setSelId(copy.id);
  };

  // Atalhos: desfazer/refazer (fora de campos de texto), setas e Delete no canvas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const onCanvasKey = (e: React.KeyboardEvent) => {
    if (!sel) return;
    const step = e.shiftKey ? 0.02 : 0.004;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const dxy = dirs[e.key];
    if (dxy) {
      e.preventDefault();
      patch(sel.id, { x: Math.max(-0.6, Math.min(0.6, sel.x + dxy[0])), y: Math.max(-0.6, Math.min(0.6, sel.y + dxy[1])) }, "nudge");
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(sel.id);
    }
  };

  const toWork = (e: RPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * WORK, y: ((e.clientY - r.top) / r.height) * WORK };
  };
  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    const p = toWork(e);
    const g = e.currentTarget.getContext("2d")!;
    const hit = hitLayer(g, layers, WORK, p.x, p.y);
    setSelId(hit?.id ?? null);
    if (hit) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: hit.id, px: p.x, py: p.y, x: hit.x, y: hit.y };
    }
  };
  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const dg = drag.current;
    if (!dg) return;
    const p = toWork(e);
    let x = dg.x + (p.x - dg.px) / WORK;
    let y = dg.y + (p.y - dg.py) / WORK;
    const sx = Math.abs(x) < SNAP && !e.altKey;
    const sy = Math.abs(y) < SNAP && !e.altKey;
    if (sx) x = 0;
    if (sy) y = 0;
    setSnap({ x: sx, y: sy });
    patch(dg.id, { x: Math.max(-0.6, Math.min(0.6, x)), y: Math.max(-0.6, Math.min(0.6, y)) }, "drag");
  };
  const onUp = () => {
    drag.current = null;
    setSnap({ x: false, y: false });
  };

  const imageCount = layers.filter((l) => l.type === "image").length;
  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setImgError(null);
    try {
      const img = await readLayerImage(file);
      const target = replaceRef.current;
      replaceRef.current = null;
      let id: string;
      if (target) {
        patch(target, { src: img.src, aspect: img.aspect } as Partial<EmblemLayer>);
        id = target;
      } else {
        const l = newImageLayer(img.src, img.aspect, file.name.replace(/\.[a-z0-9]+$/i, ""));
        add(l);
        id = l.id;
      }
      setNoAlpha((s) => {
        const n = new Set(s);
        if (img.hasAlpha) n.delete(id);
        else n.add(id);
        return n;
      });
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      setImgError(
        why === "type"
          ? `“${file.name}” não é PNG, WebP ou JPG.`
          : why === "heavy"
            ? `“${file.name}” ficou pesada demais mesmo reduzida a 512 px. Use uma imagem mais simples (cores chapadas).`
            : `Não foi possível abrir “${file.name}”.`,
      );
    }
  };

  const canSave = !saving && !checking && (!artChanged || !!art?.ok) && /^[a-z0-9][a-z0-9_-]{1,47}$/.test(idSuffix);

  const save = async () => {
    if (!canSave) {
      setError(
        checking
          ? "Aguarde a conferência do emblema."
          : artChanged && !art?.ok
            ? "Corrija os itens marcados com ✕ na conferência."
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
        kind: "emblem",
        name: d.name,
        rarity: d.rarity,
        cost_dc: d.cost_dc,
        active: d.active,
        meta: { layers: serializeLayers(layers) },
      };
      const res = await opsApi.saveCosmetic(body, artChanged && art?.ok ? { image: art.image!, thumb: art.thumb! } : {});
      ctx.setState(res.state);
      ctx.toast(`Emblema "${String(d.name)}" ${row ? "salvo" : "publicado"} (v${Number(res.row.version ?? 1)}).`);
      onClose();
    } catch (err) {
      const f = invalidField(err);
      setBad(f);
      setError(opsErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  const shapeOptions = useMemo(() => EMBLEM_SHAPES.map((s) => [s.id, s.label] as [string, string]), []);
  const reversed = [...layers].reverse();

  return (
    <Drawer
      wide
      kicker={`Cosméticos · Emblema${row ? ` · ${fullId}` : ""}`}
      title={String(d.name || "Novo emblema")}
      saving={saving}
      error={error}
      saveLabel={row ? "Salvar" : "Publicar na loja"}
      onClose={onClose}
      onSave={() => void save()}
    >
      <div className="emb-editor">
        {/* ── Palco ─────────────────────────────────────────── */}
        <div className="emb-stage">
          <div className="emb-stage__head">
            <span className="ops-field__label">Emblema · {EMBLEM_SPEC.size} × {EMBLEM_SPEC.size}</span>
            <div className="emb-stage__tools">
              <button type="button" className="ops-btn ops-btn--sm ops-btn--ghost" onClick={undo} disabled={!canUndo} title="Desfazer (Ctrl+Z)">
                Desfazer
              </button>
              <button type="button" className="ops-btn ops-btn--sm ops-btn--ghost" onClick={redo} disabled={!canRedo} title="Refazer (Ctrl+Shift+Z)">
                Refazer
              </button>
            </div>
          </div>
          <div className="emb-canvas">
            <canvas
              ref={canvasRef}
              width={WORK}
              height={WORK}
              tabIndex={0}
              aria-label="Emblema: clique para escolher a camada, arraste para mover, setas para ajustar"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onKeyDown={onCanvasKey}
            />
            <span className="emb-canvas__safe" aria-hidden />
          </div>
          <p className="ops-field__hint">
            Clique numa camada para escolher e arraste para mover (encaixa no centro; segure Alt para não encaixar). Setas ajustam fino, Shift + setas anda mais, Delete apaga. Círculo tracejado: área que aparece bem no
            cartão redondo.
          </p>

          <span className="ops-field__label">Prévia no jogo</span>
          <div className="emb-previews">
            <figure>
              <div className="emb-prev emb-prev--card">
                <EmblemThumb layers={layers} size={64} tick={tick} />
              </div>
              <figcaption>Cartão (64 px)</figcaption>
            </figure>
            <figure>
              <div className="emb-prev emb-prev--row">
                <EmblemThumb layers={layers} size={28} tick={tick} />
                <span>PILOTO_01</span>
              </div>
              <figcaption>Placar (28 px)</figcaption>
            </figure>
            {(["dark", "light"] as const).map((tone) => (
              <figure key={tone}>
                <div className={`emb-prev emb-tail emb-tail--${tone}`}>
                  <EmblemThumb layers={layers} size={70} tick={tick} />
                </div>
                <figcaption>Cauda ({tone === "dark" ? "pintura escura" : "pintura clara"})</figcaption>
              </figure>
            ))}
          </div>
          {checking ? <span className="ops-field__hint">Conferindo o emblema…</span> : null}
          {art ? <Checks checks={art.checks} /> : null}
          {art?.ok && artChanged ? (
            <span className="ops-field__hint">
              Vai subir: PNG {EMBLEM_SPEC.size} × {EMBLEM_SPEC.size}, {((art.bytes ?? 0) / 1024).toFixed(0)} KB{row ? ` — vira a versão ${Number(row.version ?? 1) + 1}.` : "."}
            </span>
          ) : row && !artChanged ? (
            <span className="ops-field__hint">Sem mudança no desenho: salvar mantém a imagem e a versão {Number(row.version ?? 1)}.</span>
          ) : null}
        </div>

        {/* ── Lado direito ──────────────────────────────────── */}
        <div className="emb-side">
          <div className="ops-form">
            <Field label="Nome na loja" bad={bad === "name"} hint="2 a 40 caracteres.">
              <TextIn value={d.name} maxLength={40} onChange={(v) => set("name", v)} />
            </Field>
            <Field label="Identificador" bad={bad === "id"} hint={row ? "Não muda depois de criado." : `Fica ${PREFIX}${idSuffix || "…"} — letras minúsculas, números, _ ou -.`}>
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
            <Field label="Preço (Dashi Coin)" bad={bad === "cost_dc"} hint={priceSuggestionHint("emblem", String(d.rarity))}>
              <NumIn value={d.cost_dc} min={0} max={100000} onChange={(v) => set("cost_dc", v === "" ? "" : Math.round(v))} />
            </Field>
            <FieldGroup label="Na loja" hint="Fora da loja: some da vitrine. Quem já comprou continua com o emblema.">
              <Switch on={d.active !== false} onChange={(v) => set("active", v)} label={d.active !== false ? "À venda" : "Fora da loja"} />
            </FieldGroup>
          </div>

          {/* Camadas */}
          <section className={`emb-layers${bad === "layers" ? " is-bad" : ""}`} aria-label="Camadas">
            <div className="emb-layers__head">
              <span className="ops-field__label">
                Camadas <b>{layers.length}</b>/{EMBLEM_SPEC.maxLayers}
              </span>
              <div className="emb-layers__add">
                <button type="button" className={`ops-btn ops-btn--sm${library ? " ops-btn--hot" : ""}`} disabled={layers.length >= EMBLEM_SPEC.maxLayers} onClick={() => setLibrary((v) => !v)}>
                  + Forma
                </button>
                <button type="button" className="ops-btn ops-btn--sm" disabled={layers.length >= EMBLEM_SPEC.maxLayers} onClick={() => add(newTextLayer())}>
                  + Texto
                </button>
                <button
                  type="button"
                  className="ops-btn ops-btn--sm"
                  disabled={layers.length >= EMBLEM_SPEC.maxLayers || imageCount >= IMAGE_LAYERS_MAX}
                  title={imageCount >= IMAGE_LAYERS_MAX ? `Até ${IMAGE_LAYERS_MAX} imagens próprias por emblema.` : "PNG transparente, até 512 px"}
                  onClick={() => {
                    replaceRef.current = null;
                    fileRef.current?.click();
                  }}
                >
                  + Imagem
                </button>
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/webp,image/jpeg"
              hidden
              onChange={(e) => {
                void pickImage(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {imgError ? <Checks checks={[{ level: "error", text: imgError }]} /> : null}

            {library ? (
              <div className="emb-library" role="listbox" aria-label="Biblioteca de formas">
                {EMBLEM_SHAPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="emb-library__item"
                    title={s.label}
                    onClick={() => {
                      add(newShapeLayer(s.id));
                      setLibrary(false);
                    }}
                  >
                    <svg viewBox="0 0 100 100" aria-hidden>
                      <path d={s.d} fillRule={s.evenOdd ? "evenodd" : "nonzero"} />
                      {s.mirror ? <path d={s.d} transform="matrix(-1 0 0 1 100 0)" /> : null}
                    </svg>
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {layers.length === 0 ? (
              <p className="ops-field__hint">Nenhuma camada. Comece com uma forma (escudo, círculo…) e depois o símbolo e o texto.</p>
            ) : (
              <ol className="emb-list">
                {reversed.map((l, i) => {
                  const idx = layers.length - 1 - i;
                  return (
                    <li key={l.id} className={`emb-list__item${l.id === selId ? " is-on" : ""}${l.hidden ? " is-hidden" : ""}`}>
                      <button type="button" className="emb-list__pick" onClick={() => setSelId(l.id)} aria-pressed={l.id === selId}>
                        <span className="emb-list__kind">{layerKind(l)}</span>
                        <span className="emb-list__name">{layerLabel(l)}</span>
                        {noAlpha.has(l.id) ? <span className="emb-list__warn" title="Imagem sem fundo transparente">!</span> : null}
                      </button>
                      <div className="emb-list__tools">
                        <button type="button" className="emb-tool" title={l.hidden ? "Mostrar" : "Esconder"} aria-label={l.hidden ? "Mostrar" : "Esconder"} onClick={() => patch(l.id, { hidden: !l.hidden })}>
                          {l.hidden ? "◌" : "●"}
                        </button>
                        <button type="button" className="emb-tool" title="Subir" aria-label="Subir" disabled={idx === layers.length - 1} onClick={() => move(l.id, 1)}>
                          ▲
                        </button>
                        <button type="button" className="emb-tool" title="Descer" aria-label="Descer" disabled={idx === 0} onClick={() => move(l.id, -1)}>
                          ▼
                        </button>
                        <button
                          type="button"
                          className="emb-tool"
                          title="Duplicar"
                          aria-label="Duplicar"
                          disabled={layers.length >= EMBLEM_SPEC.maxLayers || (l.type === "image" && imageCount >= IMAGE_LAYERS_MAX)}
                          onClick={() => duplicate(l.id)}
                        >
                          ⧉
                        </button>
                        <button type="button" className="emb-tool emb-tool--danger" title="Apagar" aria-label="Apagar" onClick={() => remove(l.id)}>
                          ✕
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Propriedades da camada */}
          {sel ? (
            <section className="emb-props" aria-label="Propriedades da camada">
              <span className="ops-field__label">
                {layerKind(sel)} · {layerLabel(sel)}
              </span>

              {sel.type === "shape" ? (
                <>
                  <Field label="Forma">
                    <Select value={sel.shape} onChange={(v) => patch(sel.id, { shape: v, name: shapeById(v).label })} options={shapeOptions} />
                  </Field>
                  <FieldGroup label="Cor">
                    <ColorPick label="Cor" value={sel.fill} onChange={(v) => v && patch(sel.id, { fill: v }, "fill")} />
                  </FieldGroup>
                  <FieldGroup label="Contorno">
                    <ColorPick label="Contorno" allowNone value={sel.stroke} onChange={(v) => patch(sel.id, { stroke: v, strokeWidth: v && sel.strokeWidth === 0 ? 4 : sel.strokeWidth }, "stroke")} />
                  </FieldGroup>
                  {sel.stroke ? <Slider label="Espessura do contorno" value={sel.strokeWidth} min={0} max={12} step={0.5} fmt={(v) => v.toFixed(1)} onChange={(v) => patch(sel.id, { strokeWidth: v }, "sw")} /> : null}
                </>
              ) : null}

              {sel.type === "text" ? (
                <>
                  <Field label="Texto" hint={`Até ${TEXT_MAX} caracteres. Curto lê melhor no cartão.`}>
                    <TextIn value={sel.text} maxLength={TEXT_MAX} onChange={(v) => patch(sel.id, { text: v }, "text")} />
                  </Field>
                  <Field label="Fonte">
                    <Select value={sel.font} onChange={(v) => patch(sel.id, { font: v as EmblemFontId })} options={EMBLEM_FONTS.map((f) => [f.id, f.label] as [EmblemFontId, string])} />
                  </Field>
                  <FieldGroup label="Cor">
                    <ColorPick label="Cor" value={sel.fill} onChange={(v) => v && patch(sel.id, { fill: v }, "fill")} />
                  </FieldGroup>
                  <FieldGroup label="Contorno">
                    <ColorPick label="Contorno" allowNone value={sel.stroke} onChange={(v) => patch(sel.id, { stroke: v, strokeWidth: v && sel.strokeWidth === 0 ? 0.06 : sel.strokeWidth }, "stroke")} />
                  </FieldGroup>
                  {sel.stroke ? <Slider label="Espessura do contorno" value={sel.strokeWidth} min={0} max={0.2} step={0.005} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch(sel.id, { strokeWidth: v }, "sw")} /> : null}
                  <Slider label="Espaço entre letras" value={sel.spacing} min={0} max={0.5} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch(sel.id, { spacing: v }, "sp")} />
                </>
              ) : null}

              {sel.type === "image" ? (
                <>
                  {noAlpha.has(sel.id) ? (
                    <Checks checks={[{ level: "warn", text: "Esta imagem não tem fundo transparente: vai aparecer como um bloco retangular. Prefira PNG transparente." }]} />
                  ) : null}
                  <button
                    type="button"
                    className="ops-btn ops-btn--sm"
                    onClick={() => {
                      replaceRef.current = sel.id;
                      fileRef.current?.click();
                    }}
                  >
                    Trocar imagem
                  </button>
                  <span className="ops-field__hint">PNG transparente de preferência. O painel reduz para até 512 px.</span>
                </>
              ) : null}

              <div className="emb-props__grid">
                <Slider label="Tamanho" value={sel.scale} min={0.04} max={1.4} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch(sel.id, { scale: v }, "scale")} />
                <Slider label="Rotação" value={sel.rotation} min={-180} max={180} step={1} fmt={(v) => `${Math.round(v)}°`} onChange={(v) => patch(sel.id, { rotation: v }, "rot")} />
                <Slider label="Horizontal" value={sel.x} min={-0.6} max={0.6} step={0.002} fmt={(v) => `${Math.round(v * 100)}`} onChange={(v) => patch(sel.id, { x: v }, "x")} />
                <Slider label="Vertical" value={sel.y} min={-0.6} max={0.6} step={0.002} fmt={(v) => `${Math.round(-v * 100)}`} onChange={(v) => patch(sel.id, { y: v }, "y")} />
                <Slider label="Opacidade" value={sel.opacity} min={0.05} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch(sel.id, { opacity: v }, "op")} />
              </div>
              <div className="emb-props__row">
                <button type="button" className="ops-btn ops-btn--sm ops-btn--ghost" onClick={() => patch(sel.id, { x: 0, y: 0 })}>
                  Centralizar
                </button>
                <button type="button" className="ops-btn ops-btn--sm ops-btn--ghost" onClick={() => patch(sel.id, { rotation: 0 })}>
                  Zerar rotação
                </button>
                <button type="button" className={`ops-btn ops-btn--sm ops-btn--ghost${sel.flipX ? " is-on" : ""}`} aria-pressed={sel.flipX} onClick={() => patch(sel.id, { flipX: !sel.flipX })}>
                  Espelhar
                </button>
              </div>
            </section>
          ) : (
            <p className="ops-field__hint emb-props__empty">Escolha uma camada (na lista ou clicando no emblema) para mudar cor, tamanho e posição.</p>
          )}
        </div>
      </div>
    </Drawer>
  );
}
