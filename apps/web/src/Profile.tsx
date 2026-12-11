import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  FLEET,
  aircraftIdOf,
  aircraftLabel,
  avatarIds,
  avatarLabel,
  avatarPublicPath,
  medalPublicPath,
  JET_EMBLEMS,
  type LocalProgress,
} from "@afd/game-core";
import {
  CALLSIGN_MAX,
  isValidCallsign,
  normalizeCallsign,
  LEVELS_PER_RANK,
  RANKS,
  rankFromLevel,
  xpProgress,
  type ModeRecord,
  type PlayerRecord,
  type SortieRecord,
} from "@afd/economy";
import { FramedAvatar } from "./FramedAvatar";
import { InstagramField } from "./InstagramField";
import { frameLook, publishedEmblem, setMyFrameId, useEmblems, useFrames, useMyFrameId } from "./api/publishedCosmetics";
import {
  authErrorMessage,
  equipItemApi,
  fetchShop,
  unequipKindApi,
  fetchMastery,
  fetchMedals,
  fetchRecord,
  loadErrorMessage,
  saveAvatarApi,
  saveCallsignApi,
  type MasteryRow,
  type MedalRow,
  type Remote,
} from "./api/economyClient";
import { createJetPreview, type JetPreviewHandle } from "@afd/game-render";
import { CHECKPOINT_ROUTES, isCheckpointRouteId } from "@afd/shared-types";
import { Insignia, RemoteGate } from "./Career";
import type { HubId } from "./HubNav";
import { MenuTop } from "./MenuTop";

type Tab = "overview" | "stats" | "medals" | "history";

interface Props {
  progress: LocalProgress;
  rank: string;
  apiOnline: boolean;
  apiToken: string | null;
  dashiCoins?: number;
  onProgress: (p: LocalProgress) => void;
  onNavigate: (hub: HubId) => void;
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

/* ------------------------------------------------------------------ */
/* Peças                                                               */
/* ------------------------------------------------------------------ */

function SectionHead({ kicker, title, aside }: { kicker: string; title: string; aside?: ReactNode }) {
  return (
    <header className="car-head">
      <div>
        <p className="car-head__kicker">{kicker}</p>
        <h2 className="car-head__title">{title}</h2>
      </div>
      {aside ? <div className="car-head__aside">{aside}</div> : null}
    </header>
  );
}

function Cur({ c }: { c: "cr" | "dc" }) {
  return <img className="car-cr" src={`/ui/currency/icon_${c}.png`} alt="" />;
}

function LockIco() {
  return (
    <svg className="hg-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10zm2 0h6V7a3 3 0 0 0-6 0z" />
    </svg>
  );
}

function BigStat({
  label,
  value,
  hint,
  delay,
  accent,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  delay: number;
  accent?: boolean;
}) {
  return (
    <article className={`pf-stat${accent ? " is-accent" : ""}`} style={{ animationDelay: `${delay}ms` }}>
      <span className="pf-stat__label">{label}</span>
      <strong className="pf-stat__value">{value}</strong>
      {hint ? <span className="pf-stat__hint">{hint}</span> : null}
    </article>
  );
}

const MEDAL_GROUPS: { id: NonNullable<MedalRow["category"]>; label: string }[] = [
  { id: "missions", label: "Missões" },
  { id: "combat", label: "Combate" },
  { id: "career", label: "Carreira" },
  { id: "fleet", label: "Frota" },
  { id: "routine", label: "Rotina" },
];

/** Arte da medalha; as conquistadas ganham um reflexo recortado no formato do PNG. */
function MedalArt({ medal, shine }: { medal: MedalRow; shine: boolean }) {
  const src = medalPublicPath(medal.art ?? medal.id);
  return (
    <span className={`pf-art${medal.tier ? ` pf-art--${medal.tier}` : ""}`}>
      <img src={src} alt="" decoding="async" />
      {shine ? (
        <span className="pf-art__shine" aria-hidden style={{ maskImage: `url(${src})`, WebkitMaskImage: `url(${src})` }} />
      ) : null}
    </span>
  );
}

function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

const MODE_META: Record<string, { name: string; art: string }> = {
  checkpoint: { name: "CheckPoint", art: "/ui/brief/checkpoint.png" },
  antidrone: { name: "Anti-Drone", art: "/ui/brief/antidrone.png" },
  attack: { name: "Ataque", art: "/ui/brief/ataque.jpg" },
  targetpractice: { name: "Tiro ao alvo", art: "/ui/brief/tiro_alvo.png" },
  tvt: { name: "Team vs Team", art: "/ui/brief/tvt.jpg" },
  freeflight: { name: "Voo livre", art: "/ui/brief/voo_livre.jpg" },
};

const WORLD_ART: Record<string, string> = {
  pacific: "/ui/maps/pacific.jpg",
  arena: "/ui/maps/arena.jpg",
  metropolitan: "/ui/maps/metropolitan.jpg",
  "sao-paulo": "/ui/maps/sao-paulo.jpg",
};

const WORLD_NAME: Record<string, string> = {
  pacific: "Pacífico",
  arena: "Arena",
  metropolitan: "Metropolitan",
  "sao-paulo": "São Paulo",
};

const RESULT_META: Record<SortieRecord["result"], { label: string; tone: string }> = {
  win: { label: "Vitória", tone: "is-win" },
  loss: { label: "Derrota", tone: "is-fail" },
  draw: { label: "Empate", tone: "" },
  clear: { label: "Concluída", tone: "is-clear" },
  fail: { label: "Falhou", tone: "is-fail" },
  free: { label: "Voo", tone: "is-free" },
  abandon: { label: "Abandono", tone: "is-fail" },
};

function fmtFlight(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} h ${String(rem).padStart(2, "0")}` : `${h} h`;
}

function worldOf(mapId: string | null): string | null {
  if (!mapId) return null;
  if (isCheckpointRouteId(mapId)) return CHECKPOINT_ROUTES[mapId].map;
  return WORLD_ART[mapId] ? mapId : null;
}

function placeLabel(mapId: string | null): string | null {
  if (!mapId) return null;
  if (isCheckpointRouteId(mapId)) return CHECKPOINT_ROUTES[mapId].name;
  return WORLD_NAME[mapId] ?? null;
}

function historyArt(mapId: string | null, mode: string): string {
  const world = worldOf(mapId);
  if (world && WORLD_ART[world]) return WORLD_ART[world]!;
  return MODE_META[mode]?.art ?? "/ui/maps/pacific.jpg";
}

function sortieDetail(row: SortieRecord): { value: string; label: string } {
  if (row.mode === "tvt") return { value: `${fmt(row.kills)} / ${fmt(row.deaths)}`, label: "A / M" };
  if (row.kills > 0) return { value: fmt(row.kills), label: "Abates" };
  return { value: fmtFlight(row.durationSec), label: "No ar" };
}

function ModeCard({ mode, delay }: { mode: ModeRecord; delay: number }) {
  const meta = MODE_META[mode.mode] ?? { name: mode.mode, art: "/ui/maps/pacific.jpg" };
  const pct = Math.round((mode.wins / Math.max(1, mode.matches)) * 100);
  return (
    <article className="pf-mode" style={{ animationDelay: `${delay}ms` }}>
      <div className="pf-mode__art" style={{ backgroundImage: `url(${meta.art})` }} />
      <div className="pf-mode__body">
        <h3 className="pf-mode__name">{meta.name}</h3>
        {mode.mode === "freeflight" ? (
          <>
            <dl className="pf-mode__grid">
              <div>
                <dt>Voos</dt>
                <dd>{fmt(mode.matches)}</dd>
              </div>
              <div>
                <dt>No ar</dt>
                <dd>{fmtFlight(mode.flightSec)}</dd>
              </div>
            </dl>
            <p className="pf-mode__free">Sem vitória — só o voo</p>
          </>
        ) : (
          <>
            <dl className="pf-mode__grid">
              <div>
                <dt>Partidas</dt>
                <dd>{fmt(mode.matches)}</dd>
              </div>
              <div>
                <dt>Vitórias</dt>
                <dd>{fmt(mode.wins)}</dd>
              </div>
              <div>
                <dt>Abates</dt>
                <dd>{fmt(mode.kills)}</dd>
              </div>
              <div>
                <dt>No ar</dt>
                <dd>{fmtFlight(mode.flightSec)}</dd>
              </div>
            </dl>
            <div className="pf-mode__rate">
              {pct}% vitórias
              <span className="pf-mode__bar">
                <span style={{ width: `${pct}%` }} />
              </span>
            </div>
          </>
        )}
      </div>
    </article>
  );
}

function HistoryRow({ row, delay }: { row: SortieRecord; delay: number }) {
  const meta = MODE_META[row.mode] ?? { name: row.mode, art: "/ui/maps/pacific.jpg" };
  const res = RESULT_META[row.result];
  const detail = sortieDetail(row);
  const bits = [row.level != null ? `Nível ${row.level}` : null, placeLabel(row.mapId), fmtDate(row.at)].filter(
    (b): b is string => !!b,
  );
  return (
    <li className={`pf-log__row${res.tone ? ` ${res.tone}` : ""}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="pf-log__art" style={{ backgroundImage: `url(${historyArt(row.mapId, row.mode)})` }} />
      <div className="pf-log__mode">
        <strong>{meta.name}</strong>
        <small>{bits.join(" · ")}</small>
      </div>
      <span className="pf-log__res">{res.label}</span>
      <span className="pf-log__detail">
        {detail.value}
        <small>{detail.label}</small>
      </span>
      <span className="pf-log__reward">{row.xp > 0 ? `+${fmt(row.xp)} XP` : "—"}</span>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Perfil                                                              */
/* ------------------------------------------------------------------ */

export function Profile({
  progress,
  rank,
  apiOnline,
  apiToken,
  dashiCoins = 0,
  onProgress,
  onNavigate,
}: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [ownedFrames, setOwnedFrames] = useState<string[] | null>(null);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [frameBusy, setFrameBusy] = useState(false);
  const publishedFrames = useFrames();
  useEmblems();
  const myFrameId = useMyFrameId();

  // Molduras que o piloto tem (inventário da loja).
  useEffect(() => {
    if (!apiOnline || !apiToken) {
      setOwnedFrames(null);
      return;
    }
    let cancelled = false;
    fetchShop(apiToken)
      .then((items) => {
        if (!cancelled) setOwnedFrames(items.filter((i) => i.kind === "frame" && i.owned).map((i) => i.id));
      })
      .catch(() => {
        if (!cancelled) setOwnedFrames([]);
      });
    return () => {
      cancelled = true;
    };
  }, [apiOnline, apiToken]);
  const [medals, setMedals] = useState<Remote<MedalRow[]>>(
    apiOnline && apiToken ? { status: "loading" } : { status: "signedout" },
  );
  const [medalsRetry, setMedalsRetry] = useState(0);
  const [mastery, setMastery] = useState<MasteryRow[] | null>(null);
  const [medalSel, setMedalSel] = useState<string | null>(null);
  const [medalGroup, setMedalGroup] = useState<MedalRow["category"] | "all">("all");
  const [record, setRecord] = useState<Remote<PlayerRecord>>(
    apiOnline && apiToken ? { status: "loading" } : { status: "signedout" },
  );
  const [recordRetry, setRecordRetry] = useState(0);

  useEffect(() => {
    if (!apiOnline || !apiToken) {
      setMedals({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setMedals((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchMedals(apiToken)
      .then((rows) => {
        if (!cancelled) setMedals({ status: "ready", data: rows });
      })
      .catch((e: unknown) => {
        if (!cancelled) setMedals({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [apiOnline, apiToken, medalsRetry]);

  useEffect(() => {
    if (!apiOnline || !apiToken) {
      setRecord({ status: "signedout" });
      return;
    }
    let cancelled = false;
    setRecord((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    fetchRecord(apiToken)
      .then((data) => {
        if (!cancelled) setRecord({ status: "ready", data });
      })
      .catch((e: unknown) => {
        if (!cancelled) setRecord({ status: "error", message: loadErrorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [apiOnline, apiToken, recordRetry]);

  useEffect(() => {
    if (!apiOnline || !apiToken) return;
    let cancelled = false;
    fetchMastery(apiToken)
      .then((rows) => !cancelled && setMastery(rows))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [apiOnline, apiToken]);

  function startEdit() {
    setDraft(progress.callsign);
    setNameError(null);
    setEditing(true);
  }

  /** Troca na hora; online, grava na conta e desfaz se o servidor recusar. */
  async function chooseAvatar(id: number) {
    const before = progress;
    setAvatarError(null);
    onProgress({ ...progress, avatarId: id });
    if (!apiOnline || !apiToken) return;
    try {
      await saveAvatarApi(apiToken, id);
    } catch {
      onProgress(before);
      setAvatarError("Não foi possível salvar o avatar. Tente novamente.");
    }
  }

  /** Troca a moldura na hora; desfaz se o servidor recusar. */
  async function chooseFrame(id: string | null) {
    if (!apiToken || frameBusy) return;
    const before = myFrameId;
    setFrameError(null);
    setFrameBusy(true);
    setMyFrameId(id);
    try {
      if (id) await equipItemApi(apiToken, id);
      else await unequipKindApi(apiToken, "frame");
    } catch {
      setMyFrameId(before);
      setFrameError("Não foi possível trocar a moldura. Tente novamente.");
    } finally {
      setFrameBusy(false);
    }
  }

  async function saveCallsign(e: FormEvent) {
    e.preventDefault();
    const wanted = normalizeCallsign(draft);
    if (!isValidCallsign(wanted)) {
      setNameError("Callsign: 3 a 16 caracteres (letras, números, _ ou -).");
      return;
    }
    if (wanted === progress.callsign) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setNameError(null);
    try {
      // Online: a conta é a fonte da verdade. Offline: só o progresso local.
      const saved = apiOnline && apiToken ? await saveCallsignApi(apiToken, wanted) : wanted;
      onProgress({ ...progress, callsign: saved });
      setEditing(false);
    } catch (err) {
      setNameError(authErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const jetCanvasRef = useRef<HTMLCanvasElement>(null);
  const jetPreviewRef = useRef<JetPreviewHandle | null>(null);

  useEffect(() => {
    if (tab !== "overview") {
      jetPreviewRef.current?.dispose();
      jetPreviewRef.current = null;
      return;
    }
    const canvas = jetCanvasRef.current;
    if (!canvas) return;
    const preview = createJetPreview(canvas, progress.aircraft, progress.skinId);
    jetPreviewRef.current = preview;
    return () => {
      preview.dispose();
      if (jetPreviewRef.current === preview) jetPreviewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    const preview = jetPreviewRef.current;
    if (!preview || tab !== "overview") return;
    preview.setAircraft(progress.aircraft);
    preview.setSkin(progress.skinId);
  }, [tab, progress.aircraft, progress.skinId]);

  // ---- dados reais ----
  const callsign = progress.callsign.toUpperCase();
  const avatar = avatarPublicPath(progress.avatarId);
  const acLabel = aircraftLabel(progress.aircraft);
  const xp = xpProgress(progress.xp);
  const xpPct = Math.min(100, (xp.into / Math.max(1, xp.need)) * 100);
  const rankIdx = Math.min(RANKS.length - 1, Math.floor((xp.level - 1) / LEVELS_PER_RANK));
  const nextRankLevel = rankIdx < RANKS.length - 1 ? 1 + (rankIdx + 1) * LEVELS_PER_RANK : null;
  const nextRank = nextRankLevel ? rankFromLevel(nextRankLevel) : null;
  const rankName = rank || xp.rank;
  const ownedCount = FLEET.filter((e) => progress.ownedAircraft.includes(e.aircraft)).length;
  const stagesUnlocked = progress.cpUnlocked + progress.adUnlocked + progress.atUnlocked + progress.tpUnlocked;
  const acMastery = mastery?.find((m) => m.aircraftId === aircraftIdOf(progress.aircraft)) ?? null;

  // Medalhas: só as da conta, vindas do servidor.
  const medalsReady = medals.status === "ready";
  const medalRows: MedalRow[] = medals.status === "ready" ? medals.data : [];
  const retryMedals = () => setMedalsRetry((n) => n + 1);
  const unlocked = medalRows.filter((m) => m.unlocked);
  const showcase = [...unlocked]
    .sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""))
    .slice(0, 3);
  const shownMedals =
    medalGroup === "all" ? medalRows : medalRows.filter((m) => m.category === medalGroup);
  const selMedal =
    shownMedals.find((m) => m.id === medalSel) ??
    shownMedals.find((m) => m.unlocked) ??
    shownMedals[0] ??
    null;

  const skinName =
    progress.skinId === "factory" ? "Default" : progress.skinId === "ghost" ? "Lake Dusk" : progress.skinId === "night" ? "Night Ops" : progress.skinId;
  const effectName = progress.effectId === "trail_off" ? "Sem rastro" : progress.effectId;
  const emblemPub = publishedEmblem(progress.emblemId);
  const emblemName = JET_EMBLEMS.find((e) => e.id === progress.emblemId)?.label ?? emblemPub?.name ?? progress.emblemId;

  const TABS: { id: Tab; label: string }[] = [
    { id: "overview", label: "Visão geral" },
    { id: "stats", label: "Estatísticas" },
    { id: "medals", label: "Medalhas" },
    { id: "history", label: "Histórico" },
  ];

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="OPERATOR"
        title="Perfil"
        dashiCoins={dashiCoins}
        onBack={() => onNavigate("menu")}
        onNavigate={onNavigate}
      />

      <main className="hub-shell prof">
        <nav className="hub-side" aria-label="Seções do perfil">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`hub-side__item${tab === t.id ? " is-on" : ""}`}
              data-sfx="select"
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === "medals" && medalsReady ? (
                <span className="hg-side-hint">
                  {unlocked.length}/{medalRows.length}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <section className="hub-main">
          {/* ============================ VISÃO GERAL ============================ */}
          <div className={`hub-panel${tab === "overview" ? " is-on" : ""}`} hidden={tab !== "overview"}>
            <div className="car-main">
              <article className="pf-hero">
                <div className="pf-hero__art" aria-hidden />
                <div className="pf-portrait">
                  <div className="pf-portrait__frame">
                    <img src={avatar} alt={`Avatar ${callsign}`} decoding="async" />
                    <span className="pf-portrait__lv">
                      <small>Nível</small>
                      {xp.level}
                    </span>
                  </div>
                  <div className="pf-avatars" role="radiogroup" aria-label="Escolher avatar">
                    {avatarIds().map((id) => {
                      const on = id === progress.avatarId;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          title={avatarLabel(id)}
                          className={`pf-avatars__item${on ? " is-on" : ""}`}
                          data-sfx="select"
                          onClick={() => {
                            if (!on) void chooseAvatar(id);
                          }}
                        >
                          <img src={avatarPublicPath(id)} alt={avatarLabel(id)} decoding="async" />
                        </button>
                      );
                    })}
                  </div>
                  {avatarError ? (
                    <p className="pf-error" role="alert">
                      {avatarError}
                    </p>
                  ) : null}
                  {apiOnline && apiToken ? (
                    <div className="pf-frames">
                      <span className="pf-frames__label">Moldura</span>
                      <div className="pf-frames__list" role="radiogroup" aria-label="Escolher moldura">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={!frameLook(myFrameId)}
                          title="Sem moldura"
                          className={`pf-frames__item${!frameLook(myFrameId) ? " is-on" : ""}`}
                          data-sfx="select"
                          disabled={frameBusy}
                          onClick={() => {
                            if (frameLook(myFrameId)) void chooseFrame(null);
                          }}
                        >
                          <img className="pf-frames__avatar" src={avatar} alt="" decoding="async" />
                        </button>
                        {(ownedFrames ?? [])
                          .filter((id) => publishedFrames.has(id))
                          .map((id) => {
                            const on = id === myFrameId;
                            const f = publishedFrames.get(id)!;
                            return (
                              <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                title={f.name}
                                className={`pf-frames__item${on ? " is-on" : ""}`}
                                data-sfx="select"
                                disabled={frameBusy}
                                onClick={() => {
                                  if (!on) void chooseFrame(id);
                                }}
                              >
                                <FramedAvatar className="pf-frames__avatar" src={avatar} frame={frameLook(id)} />
                              </button>
                            );
                          })}
                      </div>
                      {ownedFrames && !ownedFrames.some((id) => publishedFrames.has(id)) ? (
                        <p className="pf-frames__hint">
                          Nenhuma moldura ainda.{" "}
                          <button type="button" className="pf-frames__link" onClick={() => onNavigate("shop")}>
                            Ver na loja
                          </button>
                        </p>
                      ) : null}
                      {frameError ? (
                        <p className="pf-error" role="alert">
                          {frameError}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="pf-id">
                  <p className="pf-id__kicker">
                    <span className="pf-id__clan">[AFD]</span> Piloto ativo
                  </p>
                  {editing ? (
                    <form className="pf-edit" onSubmit={saveCallsign}>
                      <label className="pf-edit__label" htmlFor="profile-callsign">
                        Novo callsign
                      </label>
                      <div className="pf-edit__row">
                        <input
                          id="profile-callsign"
                          className="pf-edit__input"
                          value={draft}
                          maxLength={CALLSIGN_MAX}
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                          disabled={saving}
                          onChange={(ev) => setDraft(ev.target.value)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Escape") setEditing(false);
                          }}
                        />
                        <button type="submit" className="hg-cta pf-edit__save" data-sfx="select" disabled={saving}>
                          {saving ? "Salvando…" : "Salvar"}
                        </button>
                        <button type="button" className="hg-ghost" disabled={saving} onClick={() => setEditing(false)}>
                          Cancelar
                        </button>
                      </div>
                      {nameError ? (
                        <p className="pf-error" role="alert">
                          {nameError}
                        </p>
                      ) : (
                        <p className="pf-edit__hint">3 a 16 caracteres: letras, números, _ ou -</p>
                      )}
                    </form>
                  ) : (
                    <div className="pf-id__name-row">
                      <h2 className="pf-id__name">{callsign}</h2>
                      <button type="button" className="pf-id__edit" data-sfx="select" onClick={startEdit} title="Editar callsign">
                        <svg className="hg-ico" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M4 17.2V20h2.8l8.3-8.3-2.8-2.8zM19.7 7.3a1 1 0 0 0 0-1.4l-1.6-1.6a1 1 0 0 0-1.4 0l-1.3 1.3 2.8 2.8z" />
                        </svg>
                        Editar
                      </button>
                    </div>
                  )}

                  <div className="pf-rank">
                    <Insignia index={rankIdx} className="pf-rank__ins" />
                    <div className="pf-rank__body">
                      <span className="pf-rank__name">{rankName}</span>
                      <span className="pf-rank__sub">
                        Nível {xp.level}
                        {nextRank ? ` · ${nextRank} no nível ${nextRankLevel}` : " · patente máxima"}
                      </span>
                    </div>
                  </div>
                  <div className="pf-xp">
                    <div className="car-xpbar">
                      <span style={{ width: `${xpPct}%` }} />
                    </div>
                    <p className="pf-xp__line">
                      <strong>{fmt(xp.into)}</strong> / {fmt(xp.need)} XP para o nível {xp.level + 1}
                    </p>
                  </div>
                  {apiOnline && apiToken ? <InstagramField token={apiToken} /> : null}
                </div>

                <div className="pf-wallet">
                  <div className="pf-wallet__row pf-wallet__row--dc">
                    <span>Dashi Coins</span>
                    <strong>
                      <Cur c="dc" />
                      {fmt(dashiCoins)}
                    </strong>
                  </div>
                  <div className="pf-wallet__row pf-wallet__row--medal">
                    <span>Medalhas</span>
                    <strong>
                      {medalsReady ? (
                        <>
                          {unlocked.length}
                          <small>/{medalRows.length}</small>
                        </>
                      ) : (
                        "—"
                      )}
                    </strong>
                  </div>
                </div>
              </article>

              <div className="pf-stats">
                <BigStat label="Patente" value={rankName} hint={`Nível ${xp.level}`} delay={80} accent />
                <BigStat label="XP total" value={fmt(progress.xp)} hint="acumulado na carreira" delay={120} />
                <BigStat label="Aeronaves" value={`${ownedCount}/${FLEET.length}`} hint="no seu hangar" delay={160} />
                <BigStat label="Fases liberadas" value={stagesUnlocked} hint="entre todos os modos" delay={200} />
              </div>

              <div className="pf-duo">
                <section className="pf-ac car-card">
                  <p className="car-sub pf-sub">Aeronave principal</p>
                  <div className="pf-ac__stage">
                    <canvas ref={jetCanvasRef} className="pf-ac__canvas" aria-label={`Miniatura 3D ${acLabel}`} />
                  </div>
                  <div className="pf-ac__meta">
                    <div>
                      <h3 className="pf-ac__name">
                        {acLabel}
                        {emblemPub ? <img className="pf-ac__emblem" src={emblemPub.thumb} alt={`Emblema ${emblemPub.name}`} decoding="async" draggable={false} /> : null}
                      </h3>
                      <p className="pf-ac__line">
                        {skinName} · {emblemName} · {effectName}
                      </p>
                    </div>
                    <div className="pf-ac__tags">
                      <span className="pf-chip pf-chip--on">Em uso</span>
                      {acMastery ? <span className="pf-chip pf-chip--gold">Mastery {acMastery.level}</span> : null}
                    </div>
                    <button type="button" className="hg-ghost" data-sfx="select" onClick={() => onNavigate("hangar")}>
                      Abrir hangar ›
                    </button>
                  </div>
                </section>

                <section className="pf-show car-card">
                  <div className="pf-show__head">
                    <p className="car-sub pf-sub">Vitrine de medalhas</p>
                  </div>
                  {!medalsReady ? (
                    <RemoteGate state={medals} what="suas medalhas" onRetry={retryMedals}>
                      {() => null}
                    </RemoteGate>
                  ) : (
                  <div className="pf-show__grid">
                    {[0, 1, 2].map((i) => {
                      const m = showcase[i];
                      if (!m) {
                        return (
                          <div key={i} className="pf-show__slot is-empty">
                            <span>+</span>
                            <small>Slot livre</small>
                          </div>
                        );
                      }
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className="pf-show__slot"
                          data-sfx="select"
                          title={m.description}
                          onClick={() => {
                            setMedalGroup("all");
                            setMedalSel(m.id);
                            setTab("medals");
                          }}
                        >
                          <MedalArt medal={m} shine={false} />
                          <strong>{m.name}</strong>
                        </button>
                      );
                    })}
                  </div>
                  )}
                  <button type="button" className="pf-link" data-sfx="select" onClick={() => setTab("medals")}>
                    Ver coleção completa ›
                  </button>
                </section>
              </div>
            </div>
          </div>

          {/* ============================ ESTATÍSTICAS ============================ */}
          <div className={`hub-panel${tab === "stats" ? " is-on" : ""}`} hidden={tab !== "stats"}>
            {tab === "stats" ? (
              <div className="car-main">
                <SectionHead kicker="Perfil · Desempenho" title="Estatísticas" />
                <RemoteGate state={record} what="suas estatísticas" onRetry={() => setRecordRetry((n) => n + 1)}>
                  {(data) =>
                    data.career.matches === 0 ? (
                      <p className="car-empty car-card">
                        Nenhum voo registrado ainda. Termine uma partida para ver abates, mísseis, tempo de
                        voo e o resultado de cada modo.
                      </p>
                    ) : (
                      <>
                        <div className="pf-stats">
                          <BigStat label="Abates" value={fmt(data.career.kills)} hint="em todas as partidas" delay={80} />
                          <BigStat label="Mísseis" value={fmt(data.career.missiles)} hint="disparados" delay={120} />
                          <BigStat
                            label="Tempo de voo"
                            value={fmtFlight(data.career.flightSec)}
                            hint="no ar"
                            delay={160}
                            accent
                          />
                          <BigStat
                            label="Vitórias"
                            value={fmt(data.career.wins)}
                            hint={`${fmt(data.career.matches)} partidas`}
                            delay={200}
                          />
                        </div>
                        <div className="pf-modes">
                          {data.career.modes.map((mode, i) => (
                            <ModeCard key={mode.mode} mode={mode} delay={80 + i * 60} />
                          ))}
                        </div>
                      </>
                    )
                  }
                </RemoteGate>
              </div>
            ) : null}
          </div>

          {/* ============================ MEDALHAS ============================ */}
          <div className={`hub-panel${tab === "medals" ? " is-on" : ""}`} hidden={tab !== "medals"}>
            {tab === "medals" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Perfil · Conquistas"
                  title="Medalhas"
                  aside={
                    medalsReady ? (
                      <span className="pf-count">
                        <strong>{unlocked.length}</strong>/{medalRows.length}
                        <span className="pf-count__bar">
                          <span style={{ width: `${(unlocked.length / Math.max(1, medalRows.length)) * 100}%` }} />
                        </span>
                      </span>
                    ) : undefined
                  }
                />

                {!medalsReady ? (
                  <RemoteGate state={medals} what="suas medalhas" onRetry={retryMedals}>
                    {() => null}
                  </RemoteGate>
                ) : medalRows.length === 0 ? (
                  <p className="car-empty car-card">Nenhuma medalha cadastrada ainda.</p>
                ) : (
                <>
                {medalRows.some((m) => m.category) ? (
                  <div className="hg-filter pf-filter" role="group" aria-label="Categoria">
                    {[{ id: "all" as const, label: "Todas" }, ...MEDAL_GROUPS].map((g) => {
                      const rows = g.id === "all" ? medalRows : medalRows.filter((m) => m.category === g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`hg-filter__btn${medalGroup === g.id ? " is-on" : ""}`}
                          aria-pressed={medalGroup === g.id}
                          data-sfx="select"
                          onClick={() => setMedalGroup(g.id)}
                        >
                          {g.label}
                          <small>
                            {rows.filter((m) => m.unlocked).length}/{rows.length}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <div className="pf-medals">
                  {selMedal ? (
                    <aside className={`pf-mdetail car-card${selMedal.unlocked ? "" : " is-locked"}`} key={selMedal.id}>
                      <div className="pf-mdetail__art">
                        <MedalArt medal={selMedal} shine={selMedal.unlocked} />
                      </div>
                      <p className="pf-mdetail__state">
                        {selMedal.unlocked ? (
                          fmtDate(selMedal.unlockedAt) ? `Conquistada em ${fmtDate(selMedal.unlockedAt)}` : "Conquistada"
                        ) : (
                          <>
                            <LockIco /> Bloqueada
                          </>
                        )}
                      </p>
                      <h3 className="pf-mdetail__name">{selMedal.name}</h3>
                      <p className="pf-mdetail__desc">{selMedal.description}</p>
                    </aside>
                  ) : null}

                  <div className="pf-mgrid">
                    {shownMedals.map((m, i) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`pf-medal${m.unlocked ? "" : " is-locked"}${selMedal?.id === m.id ? " is-on" : ""}`}
                        style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}
                        data-sfx="select"
                        onClick={() => setMedalSel(m.id)}
                      >
                        <span className="pf-medal__art">
                          <MedalArt medal={m} shine={m.unlocked} />
                          {!m.unlocked ? (
                            <span className="pf-medal__lock">
                              <LockIco />
                            </span>
                          ) : null}
                        </span>
                        <span className="pf-medal__name">{m.name}</span>
                        <span className="pf-medal__meta">
                          {m.unlocked ? (fmtDate(m.unlockedAt) ?? "Conquistada") : "Bloqueada"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                </>
                )}
              </div>
            ) : null}
          </div>

          {/* ============================ HISTÓRICO ============================ */}
          <div className={`hub-panel${tab === "history" ? " is-on" : ""}`} hidden={tab !== "history"}>
            {tab === "history" ? (
              <div className="car-main">
                <SectionHead
                  kicker="Perfil · Registro de voo"
                  title="Histórico"
                  aside={
                    record.status === "ready" && record.data.history.length > 0 ? (
                      <span className="pf-count">
                        <strong>{record.data.history.length}</strong>
                        {record.data.career.matches > record.data.history.length ? " recentes" : " partidas"}
                      </span>
                    ) : undefined
                  }
                />
                <RemoteGate state={record} what="seu histórico" onRetry={() => setRecordRetry((n) => n + 1)}>
                  {(data) =>
                    data.history.length === 0 ? (
                      <p className="car-empty car-card">
                        Nenhuma partida registrada ainda. O histórico desta conta aparece aqui quando uma
                        partida termina.
                      </p>
                    ) : (
                      <ul className="pf-log">
                        {data.history.map((row, i) => (
                          <HistoryRow key={row.matchId} row={row} delay={Math.min(i, 12) * 35} />
                        ))}
                      </ul>
                    )
                  }
                </RemoteGate>
              </div>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}
