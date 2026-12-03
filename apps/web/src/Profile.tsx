import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  FLEET,
  aircraftIdOf,
  aircraftLabel,
  avatarIds,
  avatarLabel,
  avatarPublicPath,
  medalPublicPath,
  type LocalProgress,
} from "@afd/game-core";
import {
  CALLSIGN_MAX,
  MEDAL_CATALOG,
  isValidCallsign,
  normalizeCallsign,
  rankFromLevel,
  xpProgress,
} from "@afd/economy";
import {
  authErrorMessage,
  fetchMastery,
  fetchMedals,
  saveAvatarApi,
  saveCallsignApi,
  type MasteryRow,
  type MedalRow,
} from "./api/economyClient";
import { createJetPreview, type JetPreviewHandle } from "@afd/game-render";
import { Insignia } from "./Career";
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
/* Dados de exemplo (o servidor ainda não guarda estatísticas/histórico) */
/* ------------------------------------------------------------------ */

const DEMO_MODES = [
  { id: "cp", name: "CheckPoint", art: "/ui/brief/checkpoint.png", played: 98, best: "0:51", bestLabel: "Melhor tempo", clears: 74 },
  { id: "ad", name: "Anti-Drone", art: "/ui/brief/antidrone.png", played: 54, best: "2.480", bestLabel: "Recorde", clears: 39 },
  { id: "tvt", name: "Arena TvT", art: "/ui/brief/tvt.jpg", played: 12, best: "7", bestLabel: "Abates máx.", clears: 7 },
  { id: "free", name: "Voo Livre", art: "/ui/brief/voo_livre.jpg", played: 22, best: "6,4 h", bestLabel: "Em voo", clears: 0 },
];

const DEMO_COMBAT = { kills: 1842, streak: 14, missiles: 3210, hits: 1957, collisions: 41, flightH: 42 };

type Outcome = "win" | "clear" | "fail" | "free";
const DEMO_HISTORY: { mode: string; art: string; outcome: Outcome; detail: string; detailLabel: string; reward: number | null; ago: string; aircraft: string }[] = [
  { mode: "Arena TvT", art: "/ui/brief/tvt.jpg", outcome: "win", detail: "5 / 1", detailLabel: "K / D", reward: 320, ago: "há 25 min", aircraft: "F-22 Raptor" },
  { mode: "CheckPoint", art: "/ui/brief/checkpoint.png", outcome: "clear", detail: "0:54,2", detailLabel: "Tempo", reward: 180, ago: "há 1 h", aircraft: "F-22 Raptor" },
  { mode: "Anti-Drone", art: "/ui/brief/antidrone.png", outcome: "clear", detail: "2.110", detailLabel: "Pontos", reward: 220, ago: "há 2 h", aircraft: "F-16 Falcon" },
  { mode: "CheckPoint", art: "/ui/brief/checkpoint.png", outcome: "fail", detail: "—", detailLabel: "Tempo", reward: 0, ago: "há 3 h", aircraft: "F-16 Falcon" },
  { mode: "Arena TvT", art: "/ui/brief/tvt.jpg", outcome: "fail", detail: "2 / 4", detailLabel: "K / D", reward: 90, ago: "ontem", aircraft: "F-22 Raptor" },
  { mode: "Voo Livre", art: "/ui/brief/voo_livre.jpg", outcome: "free", detail: "12 min", detailLabel: "Duração", reward: null, ago: "ontem", aircraft: "F-15 Eagle" },
];

const OUTCOME_LABEL: Record<Outcome, string> = {
  win: "Vitória",
  clear: "Concluída",
  fail: "Falhou",
  free: "Livre",
};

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

function DemoTag() {
  return (
    <span className="car-demo" title="O servidor ainda não registra estes números: valores ilustrativos">
      Dados de exemplo
    </span>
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

function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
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
  const [medals, setMedals] = useState<MedalRow[] | null>(null);
  const [mastery, setMastery] = useState<MasteryRow[] | null>(null);
  const [medalSel, setMedalSel] = useState<string | null>(null);

  useEffect(() => {
    if (!apiOnline || !apiToken) return;
    let cancelled = false;
    fetchMedals(apiToken)
      .then((rows) => !cancelled && setMedals(rows))
      .catch(() => undefined);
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
  const rankIdx = Math.min(10, Math.floor((xp.level - 1) / 4));
  const nextRankLevel = rankIdx < 10 ? 1 + (rankIdx + 1) * 4 : null;
  const nextRank = nextRankLevel ? rankFromLevel(nextRankLevel) : null;
  const rankName = rank || xp.rank;
  const ownedCount = FLEET.filter((e) => progress.ownedAircraft.includes(e.aircraft)).length;
  const stagesUnlocked = progress.cpUnlocked + progress.adUnlocked + progress.atUnlocked + progress.tpUnlocked;
  const acMastery = mastery?.find((m) => m.aircraftId === aircraftIdOf(progress.aircraft)) ?? null;

  // Medalhas: conta quando online; sem conta, exemplo com as 5 primeiras.
  const medalsDemo = medals === null;
  const medalRows: MedalRow[] =
    medals ??
    MEDAL_CATALOG.map((m, i) => ({
      id: m.id,
      name: m.name,
      description: m.description,
      unlocked: i < 5,
      unlockedAt: null,
    }));
  const unlocked = medalRows.filter((m) => m.unlocked);
  const showcase = [...unlocked]
    .sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""))
    .slice(0, 3);
  const selMedal = medalRows.find((m) => m.id === medalSel) ?? unlocked[0] ?? medalRows[0] ?? null;

  const skinName =
    progress.skinId === "factory" ? "Default" : progress.skinId === "ghost" ? "Lake Dusk" : progress.skinId === "night" ? "Night Ops" : progress.skinId;
  const effectName = progress.effectId === "trail_off" ? "Sem rastro" : progress.effectId;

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
        credits={progress.credits}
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
              {t.id === "medals" ? (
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
                </div>

                <div className="pf-wallet">
                  <div className="pf-wallet__row">
                    <span>Créditos</span>
                    <strong>
                      <Cur c="cr" />
                      {fmt(progress.credits)}
                    </strong>
                  </div>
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
                      {unlocked.length}
                      <small>/{medalRows.length}</small>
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
                      <h3 className="pf-ac__name">{acLabel}</h3>
                      <p className="pf-ac__line">
                        {skinName} · {progress.emblemId} · {effectName}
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
                    {medalsDemo ? <DemoTag /> : null}
                  </div>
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
                            setMedalSel(m.id);
                            setTab("medals");
                          }}
                        >
                          <img src={medalPublicPath(m.id)} alt="" decoding="async" />
                          <strong>{m.name}</strong>
                        </button>
                      );
                    })}
                  </div>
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
                <SectionHead kicker="Perfil · Desempenho" title="Estatísticas" aside={<DemoTag />} />

                <div className="pf-stats pf-stats--5">
                  <BigStat label="Abates" value={fmt(DEMO_COMBAT.kills)} hint="todos os modos" delay={40} accent />
                  <BigStat label="Sequência máx." value={DEMO_COMBAT.streak} hint="abates sem cair" delay={80} />
                  <BigStat label="Mísseis" value={fmt(DEMO_COMBAT.missiles)} hint="disparados" delay={120} />
                  <BigStat
                    label="Precisão"
                    value={`${Math.round((DEMO_COMBAT.hits / DEMO_COMBAT.missiles) * 100)}%`}
                    hint={`${fmt(DEMO_COMBAT.hits)} acertos`}
                    delay={160}
                  />
                  <BigStat label="Tempo de voo" value={`${DEMO_COMBAT.flightH} h`} hint={`${DEMO_COMBAT.collisions} colisões`} delay={200} />
                </div>

                <p className="car-sub">Por modo</p>
                <div className="pf-modes">
                  {DEMO_MODES.map((m, i) => {
                    const rate = m.played > 0 ? Math.round((m.clears / m.played) * 100) : 0;
                    return (
                      <article key={m.id} className="pf-mode" style={{ animationDelay: `${120 + i * 60}ms` }}>
                        <div className="pf-mode__art" style={{ backgroundImage: `url(${m.art})` }} aria-hidden />
                        <div className="pf-mode__body">
                          <h3 className="pf-mode__name">{m.name}</h3>
                          <dl className="pf-mode__grid">
                            <div>
                              <dt>Partidas</dt>
                              <dd>{m.played}</dd>
                            </div>
                            <div>
                              <dt>{m.bestLabel}</dt>
                              <dd>{m.best}</dd>
                            </div>
                          </dl>
                          {m.id !== "free" ? (
                            <div className="pf-mode__rate">
                              <span className="pf-mode__bar">
                                <span style={{ width: `${rate}%` }} />
                              </span>
                              <span>{rate}% de sucesso</span>
                            </div>
                          ) : (
                            <p className="pf-mode__free">Modo livre · sem placar</p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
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
                    <>
                      {medalsDemo ? <DemoTag /> : null}
                      <span className="pf-count">
                        <strong>{unlocked.length}</strong>/{medalRows.length}
                        <span className="pf-count__bar">
                          <span style={{ width: `${(unlocked.length / Math.max(1, medalRows.length)) * 100}%` }} />
                        </span>
                      </span>
                    </>
                  }
                />

                <div className="pf-medals">
                  {selMedal ? (
                    <aside className={`pf-mdetail car-card${selMedal.unlocked ? "" : " is-locked"}`} key={selMedal.id}>
                      <div className="pf-mdetail__art">
                        <img src={medalPublicPath(selMedal.id)} alt="" decoding="async" />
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
                    {medalRows.map((m, i) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`pf-medal${m.unlocked ? "" : " is-locked"}${selMedal?.id === m.id ? " is-on" : ""}`}
                        style={{ animationDelay: `${i * 45}ms` }}
                        data-sfx="select"
                        onClick={() => setMedalSel(m.id)}
                      >
                        <span className="pf-medal__art">
                          <img src={medalPublicPath(m.id)} alt="" decoding="async" />
                          {!m.unlocked ? (
                            <span className="pf-medal__lock">
                              <LockIco />
                            </span>
                          ) : null}
                        </span>
                        <span className="pf-medal__name">{m.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* ============================ HISTÓRICO ============================ */}
          <div className={`hub-panel${tab === "history" ? " is-on" : ""}`} hidden={tab !== "history"}>
            {tab === "history" ? (
              <div className="car-main">
                <SectionHead kicker="Perfil · Registro de voo" title="Histórico" aside={<DemoTag />} />

                <div className="pf-stats pf-stats--3">
                  <BigStat
                    label="Últimas partidas"
                    value={DEMO_HISTORY.length}
                    hint={`${DEMO_HISTORY.filter((h) => h.outcome === "win" || h.outcome === "clear").length} com sucesso`}
                    delay={40}
                  />
                  <BigStat
                    label="Créditos ganhos"
                    value={
                      <>
                        <Cur c="cr" />
                        {fmt(DEMO_HISTORY.reduce((s, h) => s + (h.reward ?? 0), 0))}
                      </>
                    }
                    hint="nessas partidas"
                    delay={80}
                    accent
                  />
                  <BigStat label="Modo favorito" value="CheckPoint" hint="mais jogado" delay={120} />
                </div>

                <ol className="pf-log">
                  {DEMO_HISTORY.map((h, i) => (
                    <li key={i} className={`pf-log__row is-${h.outcome}`} style={{ animationDelay: `${160 + i * 50}ms` }}>
                      <span className="pf-log__art" style={{ backgroundImage: `url(${h.art})` }} aria-hidden />
                      <span className="pf-log__mode">
                        <strong>{h.mode}</strong>
                        <small>
                          {h.aircraft} · {h.ago}
                        </small>
                      </span>
                      <span className={`pf-log__res pf-log__res--${h.outcome}`}>{OUTCOME_LABEL[h.outcome]}</span>
                      <span className="pf-log__detail">
                        <small>{h.detailLabel}</small>
                        {h.detail}
                      </span>
                      <span className="pf-log__reward">
                        {h.reward === null ? (
                          "—"
                        ) : (
                          <>
                            <Cur c="cr" />+{fmt(h.reward)}
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}
