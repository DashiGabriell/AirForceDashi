/**
 * Cliente do estúdio de skins (skins/server.py, Python local). O estúdio pinta
 * a textura; o painel só mostra, ajusta e publica. Sem IA: tudo é composição
 * por geometria e matemática de cor.
 *
 * Endereço: VITE_SKINS_URL ou http://127.0.0.1:8790 (python skins/server.py).
 */

export const SKINS_URL = (import.meta.env.VITE_SKINS_URL as string | undefined) ?? "http://127.0.0.1:8790";

export type SkinFinish = "matte" | "satin" | "gloss" | "metallic";
export type TemplateId = "estampa" | "dividida" | "base_logo" | "faixa" | "gabarito";
export type VersionStatus = "pending" | "approved" | "rejected";
export type ProjectStatus = "draft" | "confirmed" | "published" | "archived";

export interface StudioAircraft {
  id: number;
  key: string;
  name: string;
  available: boolean;
  ready: boolean;
}

export interface SkinParams {
  template: TemplateId;
  seed: number;
  base: string;
  detail: number;
  keep_canopy: boolean;
  /** Acabamento no jogo (ausente em versões antigas = acetinado). */
  finish?: SkinFinish;
  pattern: {
    enabled: boolean;
    scale: number;
    rotation: number;
    offset: [number, number];
    opacity: number;
    recolor: boolean;
    mirror: boolean;
  };
  belly: { enabled: boolean; color: string };
  stripe: { enabled: boolean; color: string; width: number };
  logo: {
    enabled: boolean;
    spots: string[];
    scale: number;
    offset: [number, number];
    rotation: number;
    remove_bg: boolean;
    /** Arquivo de logo do projeto (logo-N.png); null/ausente = a própria imagem da skin. */
    image?: string | null;
  };
  number: { enabled: boolean; text: string; color: string; spots: string[]; scale: number; offset: [number, number] };
  palette?: string[];
}

export interface SkinVersion {
  n: number;
  params: SkinParams;
  origin: "auto" | "ajuste" | "variacao";
  note: string;
  status: VersionStatus;
  created_at: string;
  seconds: number;
  texture: string;
  thumb: string;
}

export interface SkinProject {
  id: string;
  aircraft: string;
  aircraft_id: number;
  aircraft_name: string;
  name: string;
  image: string;
  reference: string | null;
  /** Imagens enviadas só para o logo (independentes da imagem da skin). */
  logos?: SkinLogo[];
  is_sheet: boolean;
  palette: string[];
  status: ProjectStatus;
  confirmed_version: number | null;
  published: { skin_id: string; at: string; version: number } | null;
  created_at: string;
  updated_at: string;
  versions: SkinVersion[];
}

export interface SkinLogo {
  file: string;
  has_alpha: boolean;
  created_at: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  aircraft: string;
  aircraft_id: number;
  aircraft_name: string;
  status: ProjectStatus;
  versions: number;
  thumb: string | null;
  published: SkinProject["published"];
  updated_at: string;
}

export class StudioError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly detail = "",
  ) {
    super(code);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${SKINS_URL}${path}`, {
    method: init.method ?? "GET",
    ...(init.body !== undefined
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) }
      : {}),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  if (!res.ok) throw new StudioError(data.error ?? `http_${res.status}`, res.status, data.detail ?? "");
  return data as T;
}

/** URL absoluta de um arquivo servido pelo estúdio. */
export const studioFile = (path: string) => `${SKINS_URL}${path}`;
export const versionFile = (p: SkinProject, file: string) => studioFile(`/files/${p.id}/${file}`);

export const studio = {
  health: () => call<{ ok: true; version: string }>("/health"),
  aircraft: () =>
    call<{ aircraft: StudioAircraft[]; templates: Record<TemplateId, string>; spots: Record<string, string> }>("/aircraft"),
  template: (key: string) =>
    call<{ size: [number, number]; px_per_m: number; files: { gabarito: string; base_fabrica: string; contorno: string } }>(
      `/aircraft/${key}/template`,
    ),
  spots: (key: string) => call<{ spots: Record<string, number> }>(`/aircraft/${key}/spots`),
  projects: () => call<{ projects: ProjectSummary[] }>("/projects"),
  project: (id: string) => call<{ project: SkinProject }>(`/projects/${id}`),
  create: (body: { aircraft: string; name: string; image: string; reference?: string | null; logo?: string | null; template?: string }) =>
    call<{ project: SkinProject }>("/projects", { method: "POST", body }),
  adjust: (id: string, params: Partial<SkinParams>, from?: number, note?: string) =>
    call<{ project: SkinProject; version: SkinVersion }>(`/projects/${id}/versions`, {
      method: "POST",
      body: { params, from, note },
    }),
  addLogo: (id: string, image: string) =>
    call<{ project: SkinProject; logo: SkinLogo }>(`/projects/${id}/logos`, { method: "POST", body: { image } }),
  variation: (id: string, from?: number) =>
    call<{ project: SkinProject; version: SkinVersion }>(`/projects/${id}/variation`, { method: "POST", body: { from } }),
  setStatus: (id: string, n: number, status: VersionStatus, note = "") =>
    call<{ project: SkinProject }>(`/projects/${id}/versions/${n}/status`, { method: "POST", body: { status, note } }),
  confirm: (id: string, version: number, name?: string) =>
    call<{ project: SkinProject }>(`/projects/${id}/confirm`, { method: "POST", body: { version, name } }),
  published: (id: string, skinId: string) =>
    call<{ project: SkinProject }>(`/projects/${id}/published`, { method: "POST", body: { skin_id: skinId } }),
  archive: (id: string) => call<{ ok: true; project: SkinProject }>(`/projects/${id}`, { method: "DELETE" }),
};

export function studioErrorText(e: unknown): string {
  if (e instanceof StudioError) {
    if (e.code === "not_a_sheet") return `A imagem não tem a proporção do gabarito. ${e.detail}`.trim();
    if (e.code === "version_not_approved") return "Aprove a versão antes de confirmar.";
    if (e.code === "not_confirmed") return "Confirme uma versão antes de publicar.";
    if (e.code === "project_archived") return "Este projeto foi arquivado.";
    if (e.code === "invalid_image") return "Imagem inválida. Use PNG, JPG ou WebP.";
    if (e.code === "image_too_small") return "Imagem pequena demais.";
    if (e.code === "image_too_large") return "Imagem grande demais.";
    if (e.code === "invalid_logo") return "A imagem do logo não existe mais neste projeto. Escolha outra.";
    if (e.code === "too_many_logos") return "Limite de 12 imagens de logo por projeto.";
    if (e.code === "body_too_large") return "Arquivo grande demais para o estúdio.";
    if (e.code === "model_missing") return "O modelo 3D desta aeronave não foi encontrado.";
    if (e.code === "unknown_aircraft" || e.code === "not_found" || e.code === "project_not_found") return "Não encontrado no estúdio.";
    return e.detail || `Erro do estúdio (${e.code}).`;
  }
  if (e instanceof TypeError) return "Estúdio de skins fora do ar. Rode: python skins/server.py";
  return "Algo deu errado no estúdio.";
}

/** Arquivo do disco → data URL (o estúdio recebe a imagem em base64). */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read_failed"));
    r.readAsDataURL(file);
  });
}

/** Baixa um arquivo do estúdio e devolve em base64 (para enviar à API). */
export async function fetchAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new StudioError(`http_${res.status}`, res.status);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read_failed"));
    r.readAsDataURL(blob);
  });
}
