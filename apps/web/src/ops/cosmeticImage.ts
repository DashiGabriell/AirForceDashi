/**
 * Conferência e preparo da imagem de moldura/decalque no painel, antes do
 * envio. Segue as especificações de @afd/economy (cosmetics.ts) — a API
 * confere de novo o que importa (PNG RGBA, proporção, tamanho).
 *
 * - Lê o arquivo, mede, analisa a transparência e a margem.
 * - Gera o PNG final no tamanho certo (reduz o que vier maior; encaixa sem
 *   distorcer o que vier fora da proporção, com aviso) e a miniatura.
 * - Moldura: confere o miolo transparente e pode tingir arte em cinza.
 */
import {
  COSMETIC_MAX_FILE_BYTES,
  COSMETIC_THUMB_SIZE,
  DECAL_SPEC,
  cosmeticTarget,
  type CosmeticKind,
  type DecalSlotId,
} from "@afd/economy";

export type CheckLevel = "ok" | "warn" | "error";
export interface ImageCheck {
  level: CheckLevel;
  text: string;
}

/** Medidas da arte original (independe do tipo/ponto escolhido). */
export interface SourceArt {
  fileName: string;
  fileBytes: number;
  width: number;
  height: number;
  bitmap: ImageBitmap;
  /** Algum pixel com transparência. */
  hasAlpha: boolean;
  /** Nenhum pixel visível. */
  empty: boolean;
  /** Caixa do conteúdo visível, em fração da imagem (0..1). */
  box: { left: number; top: number; right: number; bottom: number };
  /** Pixels visíveis praticamente sem cor (arte para tingir). */
  grayscale: boolean;
  /** Fração transparente no miolo: círculo ou quadrado central (lado/diâmetro = fração do lado). */
  centerClear: (fraction: number, shape?: "round" | "square") => number;
}

export interface PreparedArt {
  checks: ImageCheck[];
  ok: boolean;
  /** PNG final (data URL), já no tamanho enviado. */
  image?: string;
  thumb?: string;
  width?: number;
  height?: number;
  bytes?: number;
}

const ANALYZE_MAX = 512;
const VISIBLE = 16;

export async function readArt(file: File): Promise<SourceArt> {
  if (file.type !== "image/png" && !/\.png$/i.test(file.name)) throw new Error("not_png");
  const bitmap = await createImageBitmap(file, { premultiplyAlpha: "none", colorSpaceConversion: "default" });
  const scale = Math.min(1, ANALYZE_MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const cv = new OffscreenCanvas(w, h);
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;

  let hasAlpha = false;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let visible = 0;
  let colored = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = px[i + 3]!;
      if (a < 250) hasAlpha = true;
      if (a < VISIBLE) continue;
      visible++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const r = px[i]!;
      const gg = px[i + 1]!;
      const b = px[i + 2]!;
      if (Math.max(r, gg, b) - Math.min(r, gg, b) > 24) colored++;
    }
  }
  const empty = visible === 0;
  const box = empty
    ? { left: 0, top: 0, right: 0, bottom: 0 }
    : { left: minX / w, top: minY / h, right: (w - 1 - maxX) / w, bottom: (h - 1 - maxY) / h };

  // Miolo onde o retrato fica: círculo (furo redondo) ou quadrado (furo quadrado).
  const centerClear = (fraction: number, shape: "round" | "square" = "round") => {
    const r = (Math.min(w, h) * fraction) / 2;
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    let clear = 0;
    let total = 0;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
        if (shape === "round" ? (x - cx) ** 2 + (y - cy) ** 2 > r * r : Math.abs(x - cx) > r || Math.abs(y - cy) > r) continue;
        total++;
        if (px[(y * w + x) * 4 + 3]! < VISIBLE) clear++;
      }
    }
    return total ? clear / total : 0;
  };

  return {
    fileName: file.name,
    fileBytes: file.size,
    width: bitmap.width,
    height: bitmap.height,
    bitmap,
    hasAlpha,
    empty,
    box,
    grayscale: !empty && colored / visible < 0.02,
    centerClear,
  };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Confere a arte para o tipo/ponto e gera os PNGs. `opening` (moldura) é a
 * abertura do retrato; `tint` (moldura em cinza) é a cor aplicada.
 */
export async function prepareArt(
  src: SourceArt,
  kind: CosmeticKind,
  opts: { slot?: DecalSlotId; opening?: number; shape?: "round" | "square"; tint?: string | null; tintable?: boolean } = {},
): Promise<PreparedArt> {
  const checks: ImageCheck[] = [];
  const t = cosmeticTarget(kind, opts.slot);
  const want = t.width / t.height;
  const ratio = src.width / src.height;
  const ratioOk = Math.abs(ratio - want) <= want * 0.01;
  const short = Math.min(src.width, src.height);
  const err = (text: string) => checks.push({ level: "error", text });
  const warn = (text: string) => checks.push({ level: "warn", text });
  const ok = (text: string) => checks.push({ level: "ok", text });

  // Fundo transparente de verdade.
  if (src.empty) err("A imagem está toda transparente: não há nada para mostrar.");
  else if (!src.hasAlpha) err("Sem transparência: o fundo veio pintado (branco, preto ou o \"xadrez\" desenhado). Exporte o PNG com fundo transparente.");
  else ok("Fundo transparente (canal alpha).");

  // Tamanho e proporção.
  const sizeTxt = `${src.width} × ${src.height}`;
  if (short < t.minShort) err(`${sizeTxt} é pequena demais: o menor lado precisa de pelo menos ${t.minShort} px (ideal ${t.width} × ${t.height}).`);
  else if (!ratioOk) warn(`${sizeTxt} não está na proporção ${t.width === t.height ? "1:1" : "2:1"}: o painel encaixa sem distorcer, com sobra transparente. Ideal: ${t.width} × ${t.height}.`);
  else if (src.width > t.width) ok(`${sizeTxt}: maior que o ideal, o painel reduz para ${t.width} × ${t.height}.`);
  else if (src.width < t.width) warn(`${sizeTxt}: aceita, mas abaixo do ideal (${t.width} × ${t.height}). Pode perder nitidez de perto.`);
  else ok(`${sizeTxt}: tamanho ideal.`);

  if (kind === "decal" && !src.empty) {
    const m = Math.min(src.box.left, src.box.right, src.box.top, src.box.bottom);
    if (m < DECAL_SPEC.margin * 0.6) warn(`Margem de ${pct(m)}: o desenho encosta na borda e pode ficar cortado. Deixe ~5% de borda transparente.`);
    else ok(`Margem transparente de ${pct(m)} (pedido: ~5%).`);
    if (opts.tintable) {
      if (src.grayscale) ok("Arte em branco/tons de cinza: pode ser tingida.");
      else err("Marcado para recolorir, mas a arte tem cores. Para recolorir, mande em branco/tons de cinza; ou desmarque a opção.");
    }
  }

  if (kind === "frame" && !src.empty) {
    const opening = opts.opening ?? 0.72;
    const shape = opts.shape ?? "round";
    const clear = src.centerClear(opening * 0.9, shape);
    if (clear < 0.97)
      err(
        `O miolo não está transparente (${pct(clear)} livre) para um furo ${shape === "round" ? "redondo" : "quadrado"}: o retrato do piloto fica ali. Apague o centro, ajuste a abertura ou troque o formato do furo.`,
      );
    else ok("Miolo transparente: o retrato aparece inteiro.");
    if (opts.tint && !src.grayscale) err("Cor escolhida, mas a arte tem cores. Para tingir, mande a moldura em branco/tons de cinza; ou tire a cor.");
  }

  if (checks.some((c) => c.level === "error")) return { checks, ok: false };

  // PNG final: tamanho certo, nunca maior que o ideal.
  let outW: number;
  let outH: number;
  if (ratioOk) {
    if (src.width >= t.width) {
      outW = t.width;
      outH = t.height;
    } else {
      // Fecha a proporção exata a partir do lado menor (nunca abaixo do mínimo).
      outH = want >= 1 ? src.height : Math.round(src.width / want);
      outW = Math.round(outH * want);
      if (outW > t.width || outH > t.height) {
        outW = t.width;
        outH = t.height;
      }
    }
  } else {
    // Encaixa (contain) na proporção certa, no maior tamanho que a arte sustenta.
    const k = Math.min(1, Math.max(src.width / t.width, src.height / t.height));
    outW = Math.max(t.minShort * (want >= 1 ? want : 1), Math.round(t.width * k));
    outH = Math.round(outW / want);
    if (outW > t.width) {
      outW = t.width;
      outH = t.height;
    }
  }
  const cv = new OffscreenCanvas(outW, outH);
  const g = cv.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  const s = Math.min(outW / src.width, outH / src.height);
  const dw = ratioOk ? outW : Math.round(src.width * s);
  const dh = ratioOk ? outH : Math.round(src.height * s);
  g.drawImage(src.bitmap, Math.round((outW - dw) / 2), Math.round((outH - dh) / 2), dw, dh);
  if (kind === "frame" && opts.tint) tintCanvas(g, outW, outH, opts.tint);

  const blob = await cv.convertToBlob({ type: "image/png" });
  if (blob.size > COSMETIC_MAX_FILE_BYTES) {
    checks.push({
      level: "error",
      text: `O PNG final ficou com ${(blob.size / 1048576).toFixed(1)} MB (máx. ${COSMETIC_MAX_FILE_BYTES / 1048576} MB). Use cores chapadas, sem ruído/textura fina.`,
    });
    return { checks, ok: false };
  }

  const tk = COSMETIC_THUMB_SIZE / Math.max(outW, outH);
  const tw = Math.max(1, Math.round(outW * tk));
  const th = Math.max(1, Math.round(outH * tk));
  const tc = new OffscreenCanvas(tw, th);
  const tg = tc.getContext("2d")!;
  tg.imageSmoothingQuality = "high";
  tg.drawImage(cv, 0, 0, tw, th);
  const thumbBlob = await tc.convertToBlob({ type: "image/png" });

  return {
    checks,
    ok: true,
    image: await blobToDataUrl(blob),
    thumb: await blobToDataUrl(thumbBlob),
    width: outW,
    height: outH,
    bytes: blob.size,
  };
}

/** Formato do furo sugerido pela arte: quadrado se o miolo quadrado estiver livre. */
export function detectFrameShape(src: SourceArt, opening: number): "round" | "square" {
  return src.centerClear(opening * 0.9, "square") >= 0.97 ? "square" : "round";
}

/** Multiplica a arte (em cinza) pela cor: branco vira a cor, preto continua preto. */
function tintCanvas(g: OffscreenCanvasRenderingContext2D, w: number, h: number, hex: string): void {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return;
  const n = parseInt(m[1]!, 16);
  const cr = (n >> 16) & 255;
  const cg = (n >> 8) & 255;
  const cb = n & 255;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (d[i]! * 0.299 + d[i + 1]! * 0.587 + d[i + 2]! * 0.114) / 255;
    d[i] = Math.round(cr * l);
    d[i + 1] = Math.round(cg * l);
    d[i + 2] = Math.round(cb * l);
  }
  g.putImageData(img, 0, 0);
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}
