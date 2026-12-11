import { useCallback, useEffect, useRef, useState } from "react";
import { opsApi, opsErrorText, type AdminState } from "./api";
import { Overview } from "./Overview";
import { PlayerDetail } from "./PlayerDetail";
import { Prices } from "./Prices";
import { ShopItems } from "./ShopItems";
import { Skins } from "./Skins";
import { Cosmetics } from "./Cosmetics";
import { Bundles } from "./Bundles";
import { Passes } from "./Passes";
import { BannerPage } from "./Banner";
import { FeedbackPage } from "./Feedback";
import { InstagramPage } from "./Instagram";
import { Audit, Daily, Events, Mail, Missions, Players, Shop, type Ctx } from "./Sections";
import { Icon } from "./ui";
import { ApiError } from "../api/economyClient";

type Page = "overview" | "missions" | "seasons" | "events" | "shop" | "prices" | "items" | "skins" | "cosmetics" | "bundles" | "mail" | "daily" | "banner" | "feedback" | "instagram" | "players" | "audit";
type Route = { page: Page; playerId: string | null };

const ICO: Record<Page, string> = {
  overview: "M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z",
  missions: "M12 2 3 6v6c0 5 3.8 9.4 9 10 5.2-.6 9-5 9-10V6zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.7-4.7 1.4 1.4z",
  seasons: "M5 3h14v4l-4 4 4 4v6H5v-6l4-4-4-4zm2 2v1.2L11 10.2 15 6.2V5zm4 8.8-4 4V19h10v-1.2z",
  events: "M12 2 9.2 8.6 2 9.3l5.5 4.7L5.8 21 12 17.3 18.2 21l-1.7-7 5.5-4.7-7.2-.7z",
  shop: "M4 7h16l-1.5 12.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5zm4 0a4 4 0 0 1 8 0h-2a2 2 0 0 0-4 0z",
  prices: "M12 3v18M7 7.5h6.2a2.8 2.8 0 0 1 0 5.6H9.2a2.8 2.8 0 0 0 0 5.6H17",
  items: "M4 7h16l-1.3 12.1A2 2 0 0 1 16.7 21H7.3a2 2 0 0 1-2-1.9zm4 0V6a4 4 0 0 1 8 0v1h-2V6a2 2 0 0 0-4 0v1z",
  skins: "M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16.5A4.5 4.5 0 0 0 21 10.7C21 6.4 17 3 12 3zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z",
  cosmetics: "M3 3h18v18H3zm3 3v12h12V6zm2 2h8v8H8z",
  bundles: "M21 8.5 12 3 3 8.5v7L12 21l9-5.5zm-9-3.2 6.2 3.8L12 12.9 5.8 9.1zm-7 5.6 6 3.7v4.1l-6-3.7zm8 7.8v-4.1l6-3.7v4.1z",
  mail: "M3 5h18v14H3zm2 2v.5l7 4.5 7-4.5V7zm0 2.9V17h14V9.9l-7 4.5z",
  daily: "M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4",
  banner: "M3 4h18v6H3zm0 9h12v2H3zm0 4h8v2H3z",
  feedback: "M4 4h16v12H10l-5 4v-4H4z",
  instagram: "M4 4h16v16H4zm8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
  players: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm-8 9c0-4 3.6-7 8-7s8 3 8 7z",
  audit: "M6 2h9l5 5v15H6zm8 1.5V8h4.5M9 12h8M9 15h8M9 18h5",
};

const NAV: { group: string; items: [Page, string][] }[] = [
  { group: "Painel", items: [["overview", "Visão geral"]] },
  {
    group: "Conteúdo",
    items: [
      ["missions", "Missões"],
      ["seasons", "Passes"],
      ["events", "Eventos"],
      ["daily", "Retorno diário"],
      ["banner", "Faixa de aviso"],
    ],
  },
  {
    group: "Jogadores",
    items: [
      ["shop", "Loja rotativa"],
      ["prices", "Preços"],
      ["items", "Itens da loja"],
      ["skins", "Skins"],
      ["cosmetics", "Cosméticos"],
      ["bundles", "Pacotes"],
      ["mail", "Correio"],
      ["players", "Jogadores"],
      ["feedback", "Feedback"],
      ["instagram", "Instagram"],
    ],
  },
  { group: "Segurança", items: [["audit", "Auditoria"]] },
];

/** Página atual no hash (#missions, #players/<id>): F5 e voltar do navegador mantêm a tela. */
function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#/, "");
  if (h.startsWith("players/")) {
    const playerId = decodeURIComponent(h.slice("players/".length)).trim();
    if (playerId) return { page: "players", playerId };
  }
  const page = (h in ICO ? h : "overview") as Page;
  return { page, playerId: null };
}

type Gate =
  | { kind: "loading" }
  | { kind: "ready"; me: { playerId: string; callsign: string }; state: AdminState }
  | { kind: "denied"; reason: "login" | "forbidden" | "error"; text: string };

export function OpsApp() {
  const [gate, setGate] = useState<Gate>({ kind: "loading" });
  const [route, setRoute] = useState<Route>(routeFromHash);
  const page = route.page;
  const [toast, setToast] = useState<{ text: string; bad: boolean; n: number } | null>(null);
  const [mailTo, setMailTo] = useState<{ playerId: string; callsign: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [newFeedback, setNewFeedback] = useState(0);

  const boot = useCallback(async () => {
    setGate({ kind: "loading" });
    try {
      const me = await opsApi.me();
      const state = await opsApi.state();
      setGate({ kind: "ready", me, state });
    } catch (e) {
      const reason = e instanceof ApiError && e.status === 401 ? "login" : e instanceof ApiError && e.status === 403 ? "forbidden" : "error";
      setGate({ kind: "denied", reason, text: opsErrorText(e) });
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  // Selo no menu: quantos feedbacks esperam resposta.
  const ready = gate.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    opsApi.feedback("new").then(
      (p) => setNewFeedback(p.counts.new),
      () => undefined,
    );
  }, [ready]);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const go = (p: Page, playerId: string | null = null) => {
    const hash = playerId && p === "players" ? `players/${encodeURIComponent(playerId)}` : p;
    if (window.location.hash.replace(/^#/, "") !== hash) window.location.hash = hash;
    setRoute({ page: p, playerId: p === "players" ? playerId : null });
    window.scrollTo({ top: 0 });
  };

  if (gate.kind !== "ready") {
    return (
      <main className="ops-gate">
        <div className="ops-gate__card">
          <img src="/ui/logo.png" alt="" />
          <span className="ops-kicker" style={{ display: "block", marginTop: 14 }}>
            Air Force Dashi · operações
          </span>
          {gate.kind === "loading" ? (
            <>
              <h1 className="ops-title">Verificando acesso</h1>
              <p className="ops-sub">Conferindo sua credencial no servidor…</p>
              <div className="ops-spin" aria-label="Carregando" />
            </>
          ) : (
            <>
              <h1 className="ops-title">
                {gate.reason === "login" ? "Entre no jogo" : gate.reason === "forbidden" ? "Acesso restrito" : "Sem conexão"}
              </h1>
              <p className="ops-sub">
                {gate.reason === "login"
                  ? "O painel usa a sua sessão do jogo. Entre com a conta de administrador e volte aqui."
                  : gate.reason === "forbidden"
                    ? "Esta conta não tem permissão de operador. Peça acesso a um administrador."
                    : gate.text}
              </p>
              <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                <a className="ops-btn ops-btn--hot" href="/" style={{ textDecoration: "none" }}>
                  Ir para o jogo
                </a>
                {gate.reason === "error" ? (
                  <button type="button" className="ops-btn ops-btn--ghost" onClick={() => void boot()}>
                    Tentar de novo
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </main>
    );
  }

  const ctx: Ctx = {
    state: gate.state,
    setState: (state) => setGate((g) => (g.kind === "ready" ? { ...g, state } : g)),
    toast: (text, bad = false) => {
      window.clearTimeout(toastTimer.current);
      setToast((t) => ({ text, bad, n: (t?.n ?? 0) + 1 }));
      toastTimer.current = window.setTimeout(() => setToast(null), 3600);
    },
  };

  const rows = gate.state.rows;
  const counts: Partial<Record<Page, number>> = {
    feedback: newFeedback,
    missions: rows.mission_pool.filter((m) => m.active !== false).length,
    events: rows.events.filter((e) => e.active !== false && Date.parse(String(e.ends_at)) > Date.now()).length,
    shop: rows.shop_offers.filter((o) => o.active !== false && Date.parse(String(o.ends_at)) > Date.now()).length,
    skins: (rows.skins ?? []).filter((o) => o.active !== false).length,
    cosmetics: (rows.cosmetics ?? []).length,
    items:
      (gate.state.shopItems ?? []).filter((i) => i.effective.active).length +
      (rows.skins ?? []).filter((o) => o.active !== false).length +
      (rows.cosmetics ?? []).filter((o) => o.active !== false).length,
  };

  return (
    <div className="ops">
      <aside className="ops-side">
        <div className="ops-brand">
          <img src="/ui/logo.png" alt="" />
          <div>
            <span className="ops-brand__name">Air Force Dashi</span>
            <span className="ops-brand__sub">Painel de operações</span>
          </div>
        </div>
        <nav className="ops-nav" aria-label="Seções">
          {NAV.map((g) => (
            <div key={g.group} style={{ display: "contents" }}>
              <span className="ops-nav__group">{g.group}</span>
              {g.items.map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  className={`ops-nav__item${page === p ? " is-on" : ""}`}
                  aria-current={page === p ? "page" : undefined}
                  onClick={() => go(p)}
                >
                  <Icon d={ICO[p]} />
                  {label}
                  {counts[p] ? <span className="ops-nav__count">{counts[p]}</span> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div>
          <div className="ops-me">
            <span className="ops-me__dot" aria-hidden />
            <div>
              <span className="ops-me__name">{gate.me.callsign.toUpperCase()}</span>
              <span className="ops-me__role">Operador</span>
            </div>
          </div>
          <a className="ops-back" href="/" style={{ width: "100%" }}>
            ‹ Voltar ao jogo
          </a>
        </div>
      </aside>

      <main className="ops-main" key={route.playerId ? `player:${route.playerId}` : page}>
        {page !== "overview" && page !== "players" && page !== "audit" && page !== "instagram" ? (
          <p className="ops-note">
            Ao salvar, a mudança vale na hora para quem está neste servidor e em até 5 minutos para todos.
          </p>
        ) : null}
        {page === "overview" ? <Overview state={gate.state} onGo={go} /> : null}
        {page === "missions" ? <Missions ctx={ctx} /> : null}
        {page === "seasons" ? <Passes ctx={ctx} /> : null}
        {page === "events" ? <Events ctx={ctx} /> : null}
        {page === "shop" ? <Shop ctx={ctx} /> : null}
        {page === "prices" ? <Prices ctx={ctx} /> : null}
        {page === "items" ? <ShopItems ctx={ctx} /> : null}
        {page === "skins" ? <Skins ctx={ctx} /> : null}
        {page === "cosmetics" ? <Cosmetics ctx={ctx} /> : null}
        {page === "bundles" ? <Bundles ctx={ctx} /> : null}
        {page === "mail" ? <Mail ctx={ctx} composeTo={mailTo} onComposed={() => setMailTo(null)} /> : null}
        {page === "daily" ? <Daily ctx={ctx} /> : null}
        {page === "banner" ? <BannerPage ctx={ctx} /> : null}
        {page === "feedback" ? <FeedbackPage ctx={ctx} onNewCount={setNewFeedback} /> : null}
        {page === "instagram" ? <InstagramPage ctx={ctx} onOpen={(playerId) => go("players", playerId)} /> : null}
        {page === "players" ? (
          route.playerId ? (
            <PlayerDetail
              playerId={route.playerId}
              onBack={() => go("players")}
              onMail={(p) => {
                setMailTo(p);
                go("mail");
              }}
            />
          ) : (
            <Players
              onOpen={(playerId) => go("players", playerId)}
              onMail={(p) => {
                setMailTo(p);
                go("mail");
              }}
            />
          )
        ) : null}
        {page === "audit" ? <Audit /> : null}
      </main>

      {toast ? (
        <div className={`ops-toast${toast.bad ? " ops-toast--bad" : ""}`} role="status" key={toast.n}>
          <div>
            <span className="ops-toast__kicker">{toast.bad ? "Não deu certo" : "Feito"}</span>
            <span className="ops-toast__text">{toast.text}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
