/**
 * Emblema em camadas (página Cosméticos → Emblemas): biblioteca de formas,
 * desenho das camadas num canvas quadrado e conferência da arte.
 *
 * O emblema publicado é o PNG que sai daqui (1024 × 1024, fundo
 * transparente). As camadas vão junto (meta.layers) só para reeditar.
 *
 * Coordenadas de uma camada: centro (x, y) em fração do lado, de -0,5 a 0,5;
 * `scale` = largura da caixa da camada em fração do lado; `rotation` em graus.
 */
import { COSMETIC_MAX_FILE_BYTES, COSMETIC_THUMB_SIZE, EMBLEM_SPEC } from "@afd/economy";
import type { ImageCheck } from "./cosmeticImage";

// ── Biblioteca de formas (caixa 100 × 100) ──────────────────────────

export interface ShapeDef {
  id: string;
  label: string;
  /** Caminho SVG na caixa 100 × 100. */
  d: string;
  /** Desenha também espelhado (asas). */
  mirror?: boolean;
  /** Furos por par/ímpar (anel, caveira). */
  evenOdd?: boolean;
}

function starPath(points: number, outer: number, inner: number, cy = 50): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(" L")} Z`;
}

export const EMBLEM_SHAPES: ShapeDef[] = [
  { id: "shield", label: "Escudo", d: "M50 3 L93 15 V47 C93 73 75 89 50 97 C25 89 7 73 7 47 V15 Z" },
  { id: "shield_flat", label: "Escudo reto", d: "M8 6 H92 V42 C92 68 74 86 50 96 C26 86 8 68 8 42 Z" },
  { id: "shield_crest", label: "Brasão", d: "M50 3 C62 10 78 12 92 10 V50 C92 74 74 90 50 97 C26 90 8 74 8 50 V10 C22 12 38 10 50 3 Z" },
  { id: "circle", label: "Círculo", d: "M50 3 A47 47 0 1 1 50 97 A47 47 0 1 1 50 3 Z" },
  { id: "ring", label: "Anel", d: "M50 3 A47 47 0 1 1 50 97 A47 47 0 1 1 50 3 Z M50 17 A33 33 0 1 1 50 83 A33 33 0 1 1 50 17 Z", evenOdd: true },
  { id: "rounded", label: "Quadrado", d: "M20 6 H80 Q94 6 94 20 V80 Q94 94 80 94 H20 Q6 94 6 80 V20 Q6 6 20 6 Z" },
  { id: "hexagon", label: "Hexágono", d: "M50 3 L91 26.5 V73.5 L50 97 L9 73.5 V26.5 Z" },
  { id: "diamond", label: "Losango", d: "M50 3 L97 50 L50 97 L3 50 Z" },
  { id: "triangle", label: "Triângulo", d: "M50 6 L95 90 H5 Z" },
  { id: "star", label: "Estrela", d: starPath(5, 47, 19, 53) },
  { id: "star4", label: "Rosa dos ventos", d: starPath(4, 47, 12) },
  { id: "wings", label: "Asas", mirror: true, d: "M48 44 C40 36 26 30 4 30 C10 35 15 38 20 40 C12 41 7 43 4 46 C12 48 20 48 26 48 C20 51 15 54 12 58 C22 58 32 56 40 54 C36 58 34 61 33 64 C40 62 46 58 48 54 Z" },
  { id: "chevron", label: "Divisa", d: "M6 28 L50 56 L94 28 V48 L50 76 L6 48 Z" },
  { id: "chevron2", label: "Divisa dupla", d: "M6 14 L50 40 L94 14 V32 L50 58 L6 32 Z M6 44 L50 70 L94 44 V62 L50 88 L6 62 Z" },
  { id: "bolt", label: "Raio", d: "M60 2 L20 56 H46 L36 98 L82 40 H54 Z" },
  { id: "jet", label: "Caça", d: "M50 3 C53 8 54 16 54 30 L93 54 V62 L54 52 L53 78 L65 88 V95 L50 90 L35 95 V88 L47 78 L46 52 L7 62 V54 L46 30 C46 16 47 8 50 3 Z" },
  { id: "crosshair", label: "Mira", d: "M50 10 A40 40 0 1 1 50 90 A40 40 0 1 1 50 10 Z M50 19 A31 31 0 1 0 50 81 A31 31 0 1 0 50 19 Z M47 0 H53 V26 H47 Z M47 74 H53 V100 H47 Z M0 47 H26 V53 H0 Z M74 47 H100 V53 H74 Z" },
  { id: "banner", label: "Faixa", d: "M2 36 H98 L89 50 L98 64 H2 L11 50 Z" },
  { id: "crown", label: "Coroa", d: "M10 78 L6 26 L30 48 L50 14 L70 48 L94 26 L90 78 Z M10 84 H90 V94 H10 Z" },
  {
    id: "skull",
    label: "Caveira",
    evenOdd: true,
    d:
      "M50 6 C27 6 12 22 12 44 C12 58 19 67 28 72 V86 C28 90 31 93 35 93 H65 C69 93 72 90 72 86 V72 C81 67 88 58 88 44 C88 22 73 6 50 6 Z " +
      "M36 37 A10 10 0 1 1 36 57 A10 10 0 1 1 36 37 Z M64 37 A10 10 0 1 1 64 57 A10 10 0 1 1 64 37 Z M50 60 L44 72 H56 Z " +
      "M41 79 H44 V93 H41 Z M48.5 79 H51.5 V93 H48.5 Z M56 79 H59 V93 H56 Z",
  },
];
export const shapeById = (id: string): ShapeDef => EMBLEM_SHAPES.find((s) => s.id === id) ?? EMBLEM_SHAPES[0]!;

// ── Fontes do texto ─────────────────────────────────────────────────

export const EMBLEM_FONTS = [
  { id: "display", label: "Bebas (títulos)", css: (px: number) => `${px}px "Bebas Neue", Impact, sans-serif`, family: "Bebas Neue" },
  { id: "stencil", label: "Estêncil militar", css: (px: number) => `${px}px "Black Ops One", Impact, sans-serif`, family: "Black Ops One" },
  { id: "bold", label: "Barlow negrito", css: (px: number) => `700 ${px}px "Barlow", system-ui, sans-serif`, family: "Barlow" },
] as const;
export type EmblemFontId = (typeof EMBLEM_FONTS)[number]["id"];
const fontById = (id: string) => EMBLEM_FONTS.find((f) => f.id === id) ?? EMBLEM_FONTS[0];

/** Cores do jogo, à mão no editor. */
export const EMBLEM_PALETTE = ["#d11e24", "#f5f5f7", "#0e0e10", "#1b2433", "#f5c24b", "#2f6fdb", "#2e8b57", "#8c8c93", "#ff7a18", "#6a3fc1"];

// ── Camadas ─────────────────────────────────────────────────────────

interface LayerBase {
  id: string;
  /** Nome na lista de camadas. */
  name: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  flipX: boolean;
  hidden?: boolean;
}
export interface ShapeLayer extends LayerBase {
  type: "shape";
  shape: string;
  fill: string;
  /** Contorno (null = sem). */
  stroke: string | null;
  /** Espessura do contorno, na caixa 100 × 100 (0–12). */
  strokeWidth: number;
}
export interface TextLayer extends LayerBase {
  type: "text";
  text: string;
  font: EmblemFontId;
  fill: string;
  stroke: string | null;
  /** Espessura do contorno, em fração da altura da letra (0–0,2). */
  strokeWidth: number;
  /** Espaço entre letras, em fração da altura (0–0,5). */
  spacing: number;
}
export interface ImageLayer extends LayerBase {
  type: "image";
  /** data:image/png (reduzida a ≤ 512 px) — vai nas camadas para reeditar. */
  src: string;
  /** largura / altura. */
  aspect: number;
}
export type EmblemLayer = ShapeLayer | TextLayer | ImageLayer;

export const TEXT_MAX = 18;
export const IMAGE_LAYER_MAX = 512;
export const IMAGE_LAYER_MAX_BYTES = 280 * 1024;
export const IMAGE_LAYERS_MAX = 3;

const uid = () => Math.random().toString(36).slice(2, 9);
const base = (name: string): LayerBase => ({ id: uid(), name, x: 0, y: 0, scale: 0.6, rotation: 0, opacity: 1, flipX: false });

export function newShapeLayer(shape: string): ShapeLayer {
  return { ...base(shapeById(shape).label), type: "shape", shape, fill: "#d11e24", stroke: "#f5f5f7", strokeWidth: 4 };
}
export function newTextLayer(): TextLayer {
  return { ...base("Texto"), type: "text", text: "ESQUADRA", font: "display", fill: "#f5f5f7", stroke: "#0e0e10", strokeWidth: 0.06, spacing: 0.04, scale: 0.7 };
}
export function newImageLayer(src: string, aspect: number, name: string): ImageLayer {
  return { ...base(name.slice(0, 24) || "Imagem"), type: "image", src, aspect, scale: 0.5 };
}

/** Ponto de partida de um emblema novo: escudo + estrela. */
export function starterLayers(): EmblemLayer[] {
  const shield: ShapeLayer = { ...newShapeLayer("shield"), fill: "#1b2433", stroke: "#d11e24", strokeWidth: 5, scale: 0.86 };
  const star: ShapeLayer = { ...newShapeLayer("star"), fill: "#f5f5f7", stroke: null, strokeWidth: 0, scale: 0.38, y: -0.04 };
  return [shield, star];
}

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const color = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v : d);
const colorOrNull = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v : null);

/** Camadas guardadas (meta.layers) → camadas válidas do editor. */
export function parseLayers(raw: unknown): EmblemLayer[] {
  if (!Array.isArray(raw)) return [];
  const out: EmblemLayer[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const b: LayerBase = {
      id: uid(),
      name: typeof r.name === "string" ? r.name.slice(0, 24) : "Camada",
      x: num(r.x, -0.6, 0.6, 0),
      y: num(r.y, -0.6, 0.6, 0),
      scale: num(r.scale, 0.04, 1.6, 0.6),
      rotation: num(r.rotation, -180, 180, 0),
      opacity: num(r.opacity, 0.05, 1, 1),
      flipX: r.flipX === true,
      hidden: r.hidden === true,
    };
    if (r.type === "shape" && typeof r.shape === "string") {
      out.push({ ...b, type: "shape", shape: shapeById(r.shape).id, fill: color(r.fill, "#d11e24"), stroke: colorOrNull(r.stroke), strokeWidth: num(r.strokeWidth, 0, 12, 0) });
    } else if (r.type === "text" && typeof r.text === "string") {
      out.push({
        ...b,
        type: "text",
        text: r.text.slice(0, TEXT_MAX),
        font: fontById(String(r.font)).id,
        fill: color(r.fill, "#f5f5f7"),
        stroke: colorOrNull(r.stroke),
        strokeWidth: num(r.strokeWidth, 0, 0.2, 0),
        spacing: num(r.spacing, 0, 0.5, 0),
      });
    } else if (r.type === "image" && typeof r.src === "string" && r.src.startsWith("data:image/")) {
      out.push({ ...b, type: "image", src: r.src, aspect: num(r.aspect, 0.1, 10, 1) });
    }
  }
  return out;
}

/** Camadas para guardar (sem o id interno do editor). */
export function serializeLayers(layers: EmblemLayer[]): Record<string, unknown>[] {
  return layers.map(({ id: _id, ...rest }) => {
    const r: Record<string, unknown> = { ...rest };
    for (const k of ["x", "y", "scale", "rotation", "opacity", "strokeWidth", "spacing", "aspect"]) {
      if (typeof r[k] === "number") r[k] = Math.round((r[k] as number) * 10000) / 10000;
    }
    return r;
  });
}

// ── Recursos (imagens próprias e fontes) ────────────────────────────

const images = new Map<string, HTMLImageElement>();

function loadImage(src: string): Promise<HTMLImageElement> {
  const hit = images.get(src);
  if (hit?.complete && hit.naturalWidth) return Promise.resolve(hit);
  return new Promise((resolve, reject) => {
    const img = hit ?? new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    if (!hit) {
      images.set(src, img);
      img.src = src;
    }
  });
}

/** Espera as fontes e imagens que as camadas usam (desenho sai completo). */
export async function ensureAssets(layers: EmblemLayer[]): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const l of layers) {
    if (l.type === "image") jobs.push(loadImage(l.src).catch(() => null));
    if (l.type === "text") jobs.push(document.fonts.load(fontById(l.font).css(64), l.text || "A").catch(() => null));
  }
  await Promise.all(jobs);
}

// ── Desenho ─────────────────────────────────────────────────────────

const shapePaths = new Map<string, Path2D>();
function shapePath(id: string): Path2D {
  let p = shapePaths.get(id);
  if (!p) {
    const def = shapeById(id);
    p = new Path2D(def.d);
    if (def.mirror) {
      const m = new Path2D();
      m.addPath(p);
      m.addPath(p, new DOMMatrix([-1, 0, 0, 1, 100, 0]));
      p = m;
    }
    shapePaths.set(id, p);
  }
  return p;
}

function textMetrics(g: CanvasRenderingContext2D, l: TextLayer, px: number): number {
  g.font = fontById(l.font).css(px);
  const chars = [...(l.text || " ")];
  const gap = l.spacing * px;
  return chars.reduce((w, c) => w + g.measureText(c).width, 0) + gap * Math.max(0, chars.length - 1);
}

/** Altura da letra em px para uma camada de texto num canvas de lado `size`. */
const textPx = (l: TextLayer, size: number) => l.scale * size * 0.34;

/** Caixa da camada (largura, altura) em px, sem rotação. */
export function layerBox(g: CanvasRenderingContext2D, l: EmblemLayer, size: number): { w: number; h: number } {
  if (l.type === "shape") return { w: l.scale * size, h: l.scale * size };
  if (l.type === "image") return { w: l.scale * size, h: (l.scale * size) / l.aspect };
  const px = textPx(l, size);
  return { w: textMetrics(g, l, px), h: px };
}

function placeLayer(g: CanvasRenderingContext2D, l: EmblemLayer, size: number): void {
  g.translate(size / 2 + l.x * size, size / 2 + l.y * size);
  g.rotate((l.rotation * Math.PI) / 180);
  if (l.flipX) g.scale(-1, 1);
}

function drawLayer(g: CanvasRenderingContext2D, l: EmblemLayer, size: number): void {
  g.save();
  g.globalAlpha = l.opacity;
  placeLayer(g, l, size);
  if (l.type === "shape") {
    const k = (l.scale * size) / 100;
    g.scale(k, k);
    g.translate(-50, -50);
    const p = shapePath(l.shape);
    const rule: CanvasFillRule = shapeById(l.shape).evenOdd ? "evenodd" : "nonzero";
    // Contorno por fora: traço duplo atrás do preenchimento.
    if (l.stroke && l.strokeWidth > 0) {
      g.lineJoin = "round";
      g.lineCap = "round";
      g.lineWidth = l.strokeWidth * 2;
      g.strokeStyle = l.stroke;
      g.stroke(p);
    }
    g.fillStyle = l.fill;
    g.fill(p, rule);
  } else if (l.type === "text") {
    const px = textPx(l, size);
    const w = textMetrics(g, l, px);
    g.font = fontById(l.font).css(px);
    g.textBaseline = "middle";
    g.textAlign = "left";
    const gap = l.spacing * px;
    const chars = [...l.text];
    const pass = (stroke: boolean) => {
      let x = -w / 2;
      for (const c of chars) {
        if (stroke) g.strokeText(c, x, px * 0.04);
        else g.fillText(c, x, px * 0.04);
        x += g.measureText(c).width + gap;
      }
    };
    if (l.stroke && l.strokeWidth > 0) {
      g.lineJoin = "round";
      g.lineWidth = l.strokeWidth * px * 2;
      g.strokeStyle = l.stroke;
      pass(true);
    }
    g.fillStyle = l.fill;
    pass(false);
  } else {
    const img = images.get(l.src);
    if (img?.complete && img.naturalWidth) {
      const w = l.scale * size;
      const h = w / l.aspect;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, -w / 2, -h / 2, w, h);
    }
  }
  g.restore();
}

/** Desenha o emblema inteiro (fundo transparente) num canvas de lado `size`. */
export function drawEmblem(g: CanvasRenderingContext2D, layers: EmblemLayer[], size: number): void {
  g.clearRect(0, 0, size, size);
  for (const l of layers) if (!l.hidden) drawLayer(g, l, size);
}

/** Camada no ponto (px do canvas de lado `size`), a de cima primeiro. */
export function hitLayer(g: CanvasRenderingContext2D, layers: EmblemLayer[], size: number, px: number, py: number): EmblemLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i]!;
    if (l.hidden) continue;
    const { w, h } = layerBox(g, l, size);
    const dx = px - (size / 2 + l.x * size);
    const dy = py - (size / 2 + l.y * size);
    const a = (-l.rotation * Math.PI) / 180;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    const pad = size * 0.01;
    if (Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad) return l;
  }
  return null;
}

/** Contorno de seleção da camada (caixa girada), em px do canvas. */
export function drawSelection(g: CanvasRenderingContext2D, l: EmblemLayer, size: number, scaleToView: number): void {
  const { w, h } = layerBox(g, l, size);
  g.save();
  g.translate((size / 2 + l.x * size) * scaleToView, (size / 2 + l.y * size) * scaleToView);
  g.rotate((l.rotation * Math.PI) / 180);
  g.setLineDash([5, 4]);
  g.lineWidth = 1.5;
  g.strokeStyle = "rgba(242, 46, 41, 0.95)";
  g.strokeRect((-w / 2) * scaleToView - 3, (-h / 2) * scaleToView - 3, w * scaleToView + 6, h * scaleToView + 6);
  g.restore();
}

// ── Exportar e conferir ─────────────────────────────────────────────

export interface EmblemExport {
  ok: boolean;
  checks: ImageCheck[];
  image?: string;
  thumb?: string;
  bytes?: number;
}

async function toDataUrl(c: HTMLCanvasElement): Promise<{ url: string; bytes: number }> {
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  if (!blob) throw new Error("png");
  const url = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error("read"));
    fr.readAsDataURL(blob);
  });
  return { url, bytes: blob.size };
}

/**
 * Gera o PNG 1024 e a miniatura e confere a arte: vazio (erro), desenho
 * cortado na borda (aviso), texto pequeno demais para o cartão (aviso).
 */
export async function exportEmblem(layers: EmblemLayer[]): Promise<EmblemExport> {
  await ensureAssets(layers);
  const S = EMBLEM_SPEC.size;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d")!;
  drawEmblem(g, layers, S);

  const checks: ImageCheck[] = [];
  const visible = layers.filter((l) => !l.hidden);
  // Varredura do alpha em 256 px: vazio e encostando na borda.
  const probe = document.createElement("canvas");
  probe.width = 256;
  probe.height = 256;
  const pg = probe.getContext("2d", { willReadFrequently: true })!;
  pg.drawImage(c, 0, 0, 256, 256);
  const a = pg.getImageData(0, 0, 256, 256).data;
  let solid = 0;
  let edge = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      if (a[(y * 256 + x) * 4 + 3]! > 24) {
        solid++;
        if (x < 3 || y < 3 || x > 252 || y > 252) edge++;
      }
    }
  }
  if (!visible.length || solid < 256 * 256 * 0.01) {
    checks.push({ level: "error", text: "O emblema está vazio (ou quase): adicione formas, texto ou imagem." });
  } else {
    checks.push({ level: "ok", text: `Emblema com ${visible.length} ${visible.length === 1 ? "camada visível" : "camadas visíveis"}, fundo transparente.` });
  }
  if (edge > 0) checks.push({ level: "warn", text: "Parte do desenho encosta na borda e fica cortada. Diminua ou afaste do canto." });
  const tiny = visible.filter((l) => l.type === "text" && l.text.trim() && textPx(l, 64) < 7);
  if (tiny.length) checks.push({ level: "warn", text: "Texto pequeno demais: no cartão do piloto (64 px) não dá para ler. Aumente o tamanho." });
  const emptyText = visible.filter((l) => l.type === "text" && !l.text.trim());
  if (emptyText.length) checks.push({ level: "warn", text: "Há camada de texto vazia." });

  const main = await toDataUrl(c);
  if (main.bytes > COSMETIC_MAX_FILE_BYTES) {
    checks.push({ level: "error", text: `O PNG final passou de ${COSMETIC_MAX_FILE_BYTES / 1048576} MB. Use imagens próprias menores.` });
  }
  const t = document.createElement("canvas");
  t.width = COSMETIC_THUMB_SIZE;
  t.height = COSMETIC_THUMB_SIZE;
  const tg = t.getContext("2d")!;
  tg.imageSmoothingQuality = "high";
  tg.drawImage(c, 0, 0, COSMETIC_THUMB_SIZE, COSMETIC_THUMB_SIZE);
  const thumb = await toDataUrl(t);
  const ok = !checks.some((x) => x.level === "error");
  return { ok, checks, image: main.url, thumb: thumb.url, bytes: main.bytes };
}

/**
 * Imagem própria para uma camada: PNG/WebP/JPG reduzido a ≤ 512 px, guardado
 * como PNG (mantém a transparência). Recusa o que ficar pesado demais.
 */
export async function readLayerImage(file: File): Promise<{ src: string; aspect: number; hasAlpha: boolean }> {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type)) throw new Error("type");
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, IMAGE_LAYER_MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const d = g.getImageData(0, 0, w, h).data;
  let hasAlpha = false;
  for (let i = 3; i < d.length; i += 16) {
    if (d[i]! < 250) {
      hasAlpha = true;
      break;
    }
  }
  const out = await toDataUrl(c);
  if (out.bytes > IMAGE_LAYER_MAX_BYTES) throw new Error("heavy");
  return { src: out.url, aspect: w / h, hasAlpha };
}
