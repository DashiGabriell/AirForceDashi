import { useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SETTINGS,
  FLARE_MODE_LABEL,
  avatarPublicPath,
  updateSettings,
  type FlareMode,
  type LocalProgress,
  type PlayerSettings,
} from "@afd/game-core";
import type { QualityProfile } from "@afd/shared-types";
import { gameAudio } from "./audio/GameAudio";
import type { HubId } from "./HubNav";
import { OpsEntry } from "./ops/OpsEntry";
import { MenuTop } from "./MenuTop";
import { LegalLink } from "./legal/LegalModal";

interface Props {
  progress: LocalProgress;
  onProgress: (p: LocalProgress) => void;
  onNavigate: (hub: HubId) => void;
  /** email null = convidado · online = API respondendo com sessão válida. */
  account: { email: string | null; online: boolean };
  onOpenAuth: (tab: "login" | "register") => void;
  onLogout: () => void;
}

type Cat = "audio" | "controls" | "graphics" | "gameplay" | "account";

/* ------------------------------------------------------------------ */
/* Ícones                                                              */
/* ------------------------------------------------------------------ */

const ICO = {
  master: "M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z",
  music: "M12 3v10.6A4 4 0 1 0 14 17V7h4V3z",
  combat: "M3 11.2h13l5 .8-5 .8H3zM3 11.2 1 8h3l2.4 3.2zM3 12.8 1 16h3l2.4-3.2z",
  sfx: "M7 2v11h3v9l7-12h-4l4-8z",
  mouse: "M12 2a6 6 0 0 0-6 6v8a6 6 0 0 0 12 0V8a6 6 0 0 0-6-6zm-1 2.1V9H8V8a4 4 0 0 1 3-3.9zM13 4.1A4 4 0 0 1 16 8v1h-3z",
  invert: "M7 3 3 7h3v7h2V7h3zm10 18 4-4h-3v-7h-2v7h-3z",
  shadow: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2v14a7 7 0 0 1 0-14z",
  aa: "M3 3h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4zM3 10h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4zM3 17h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4z",
  vsync: "M4 6h16v10H4zm2 2v6h12V8zM8 18h8v2H8z",
  blur: "M2 11h6v2H2zm4-4h8v2H6zm0 8h8v2H6zm10-4h6v2h-6z",
  flare: "M12 2 9 9H2l6 4.5L5.5 21 12 16.5 18.5 21 16 13.5 22 9h-7z",
  hud: "M3 5h18v14H3zm2 2v10h14V7zm2 2h4v2H7zm0 4h10v2H7z",
  dmg: "M5 4h14v4h-2V6H7v12h10v-2h2v4H5zm7 4 2 4h-1.5v4h-1v-4H10z",
  replay: "M12 4a8 8 0 1 1-7.75 10h2.07A6 6 0 1 0 8 7.76L10.24 10H4V3.76l2.6 2.6A7.97 7.97 0 0 1 12 4zm-2 5.5 6 2.5-6 2.5z",
  glitch: "M3 5h8v3H3zm10 0h8v3h-8zM6 10h12v3H6zm-3 5h6v3H3zm9 0h9v3h-9z",
  lang: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-3a15 15 0 0 0-1.3-3.9A8 8 0 0 1 18.9 8zM12 4c.9 1.2 1.6 2.6 2 4h-4c.4-1.4 1.1-2.8 2-4zM4.3 14a8 8 0 0 1 0-4h3.4a16 16 0 0 0 0 4zm.8 2h3a15 15 0 0 0 1.3 3.9A8 8 0 0 1 5.1 16zm3-8h-3a8 8 0 0 1 4.3-3.9A15 15 0 0 0 8.1 8zM12 20c-.9-1.2-1.6-2.6-2-4h4c-.4 1.4-1.1 2.8-2 4zm2.3-6H9.7a14 14 0 0 1 0-4h4.6a14 14 0 0 1 0 4zm.3 5.9A15 15 0 0 0 16 16h3a8 8 0 0 1-4.4 3.9zM16.3 14a16 16 0 0 0 0-4h3.4a8 8 0 0 1 0 4z",
  check: "m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 11-11-1.4-1.4z",
  cloud: "M19.4 10A7.5 7.5 0 0 0 5.3 8 6 6 0 0 0 6 20h13a5 5 0 0 0 .4-10z",
  device: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v13h10V5z",
};

function Ico({ d }: { d: string }) {
  return (
    <svg className="hg-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Controles                                                           */
/* ------------------------------------------------------------------ */

export function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`cx-switch${on ? " is-on" : ""}`}
      data-sfx="toggle"
      onClick={onToggle}
    >
      <span className="cx-switch__track">
        <span className="cx-switch__thumb" />
      </span>
      <span className="cx-switch__txt">{on ? "Ligado" : "Desligado"}</span>
    </button>
  );
}

export function Range({
  value,
  min,
  max,
  step = 1,
  label,
  display,
  disabled,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  display: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={`cx-range${disabled ? " is-off" : ""}`}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        style={{ ["--p" as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="cx-range__val">{display}</output>
    </div>
  );
}

export function Seg<T extends string>({
  value,
  options,
  label,
  onPick,
}: {
  value: T;
  options: readonly (readonly [T, string, string?])[];
  label: string;
  onPick: (v: T) => void;
}) {
  return (
    <div className="cx-seg" role="radiogroup" aria-label={label}>
      {options.map(([id, text, title]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={`cx-seg__btn${value === id ? " is-on" : ""}`}
          data-sfx="select"
          title={title}
          onClick={() => onPick(id)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Row({
  icon,
  label,
  desc,
  children,
}: {
  icon: string;
  label: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <div className="cx-row">
      <span className="cx-row__ico">
        <Ico d={icon} />
      </span>
      <span className="cx-row__text">
        <span className="cx-row__label">{label}</span>
        {desc ? <span className="cx-row__desc">{desc}</span> : null}
      </span>
      <span className="cx-row__ctl">{children}</span>
    </div>
  );
}

function Group({ title, children, delay = 0 }: { title: string; children: ReactNode; delay?: number }) {
  return (
    <section className="cx-group" style={{ animationDelay: `${delay}ms` }}>
      <h3 className="cx-group__title">{title}</h3>
      {children}
    </section>
  );
}

function Head({ kicker, title, sub }: { kicker: string; title: string; sub: string }) {
  return (
    <header className="car-head cx-head">
      <div>
        <p className="car-head__kicker">{kicker}</p>
        <h2 className="car-head__title">{title}</h2>
        <p className="cx-head__sub">{sub}</p>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Dados                                                               */
/* ------------------------------------------------------------------ */

const QUALITY: { id: QualityProfile; name: string; desc: string; tier: number }[] = [
  { id: "low", name: "Baixa", desc: "Máximo de FPS", tier: 1 },
  { id: "medium", name: "Média", desc: "Equilíbrio", tier: 2 },
  { id: "high", name: "Alta", desc: "Mais detalhe", tier: 3 },
  { id: "ultra", name: "Ultra", desc: "Cinemático", tier: 4 },
];

const BINDS = [
  [
    "Voo",
    [
      ["Pitch up · subir", ["W", "↑"]],
      ["Pitch down · descer", ["S", "↓"]],
      ["Bank left · esquerda", ["A", "←"]],
      ["Bank right · direita", ["D", "→"]],
      ["Afterburner", ["Shift", "RMB"]],
      ["Airbrake", ["E"]],
      ["Barrel roll", ["F"]],
    ],
  ],
  [
    "Combate",
    [
      ["Atirar · canhão segurando", ["V", "LMB"]],
      ["Trocar míssil / canhão", ["Wheel", "R"]],
      ["Flares / dump", ["X"]],
    ],
  ],
  [
    "Câmera",
    [
      ["Ciclar câmera", ["Espaço"]],
      ["Olhar para trás", ["C"]],
      ["Inspecionar jato · hold", ["Q"]],
      ["Look / free cam", ["Mouse"]],
      ["Zoom · segurando Q", ["Q", "Wheel"]],
    ],
  ],
  [
    "Free cam",
    [
      ["Subir", ["PgUp"]],
      ["Descer", ["PgDn", "Q"]],
      ["Boost", ["Shift"]],
    ],
  ],
  [
    "Sistema",
    [
      ["Pausar", ["Esc"]],
      ["Mute áudio", ["M"]],
    ],
  ],
  [
    "Tacmap · pausa",
    [
      ["Expandir / recolher", ["F"]],
      ["Zoom + / −", ["+", "−"]],
      ["Reset vista", ["0"]],
      ["Marcar NAV", ["RMB"]],
    ],
  ],
] as const;

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

export function Settings({
  progress,
  onProgress,
  onNavigate,
  account,
  onOpenAuth,
  onLogout,
}: Props) {
  const s = progress.settings;
  const registered = account.email !== null;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cat, setCat] = useState<Cat>("audio");
  /** Configurações ao abrir a tela: Cancelar volta para elas. */
  const initialRef = useRef<PlayerSettings>(s);
  const changed = JSON.stringify(s) !== JSON.stringify(initialRef.current);

  const patch = (partial: Parameters<typeof updateSettings>[1]) => {
    const next = updateSettings(progress, partial);
    onProgress(next);
    gameAudio.applyPlayerSettings(next.settings);
    void gameAudio.unlock();
  };

  const cancel = () => {
    if (changed) patch({ ...initialRef.current });
    onNavigate("menu");
  };

  const CATS: [Cat, string, string][] = [
    ["audio", "Áudio", "Volumes · mix"],
    ["controls", "Controles", "Mouse · atalhos"],
    ["graphics", "Gráficos", "Qualidade · efeitos"],
    ["gameplay", "Gameplay", "HUD · feedback"],
    ["account", "Conta", "Save · versão"],
  ];

  return (
    <>
      <MenuTop
        mode="hub"
        kicker="OPTIONS"
        title="Config"
        versionChip="v0.8.1"
        onBack={() => onNavigate("menu")}
        onNavigate={onNavigate}
      />

      <main className="cfg-shell cfx">
        <nav className="cfg-cats" aria-label="Categorias">
          {CATS.map(([id, label, hint], i) => (
            <button
              key={id}
              type="button"
              className={`cfg-cat${cat === id ? " is-on" : ""}`}
              data-sfx="select"
              onClick={() => setCat(id)}
            >
              <span className="cx-cat__n">0{i + 1}</span>
              <span className="cfg-cat__label">{label}</span>
              <span className="cfg-cat__hint">{hint}</span>
            </button>
          ))}
        </nav>

        <section className="cfg-panel-wrap" key={cat}>
          {/* ============================ ÁUDIO ============================ */}
          {cat === "audio" ? (
            <div className="cx-panel">
              <Head kicker="Config · 01" title="Áudio" sub="Mix do cockpit: saída geral, música e efeitos de interface." />
              <Group title="Mix geral">
                <Row icon={ICO.master} label="Volume master" desc="Saída geral do jogo">
                  <Range
                    label="Volume master"
                    value={Math.round(s.masterVolume * 100)}
                    min={0}
                    max={100}
                    display={`${Math.round(s.masterVolume * 100)}`}
                    onChange={(v) => patch({ masterVolume: v / 100 })}
                  />
                </Row>
                <Row icon={ICO.sfx} label="Efeitos de interface" desc="Selecionar · confirmar · negar">
                  <Range
                    label="Efeitos de interface"
                    value={Math.round(s.sfxVolume * 100)}
                    min={0}
                    max={100}
                    display={`${Math.round(s.sfxVolume * 100)}`}
                    onChange={(v) => patch({ sfxVolume: v / 100 })}
                  />
                </Row>
              </Group>
              <Group title="Música" delay={80}>
                <Row icon={ICO.music} label="Música do menu" desc="Tema dos hubs e telas">
                  <Range
                    label="Música do menu"
                    value={Math.round(s.musicVolume * 100)}
                    min={0}
                    max={100}
                    display={`${Math.round(s.musicVolume * 100)}`}
                    onChange={(v) => patch({ musicVolume: v / 100 })}
                  />
                </Row>
                <Row icon={ICO.combat} label="Música de combate" desc="Toca durante a partida">
                  <Switch
                    label="Música de combate"
                    on={s.fightMusicEnabled}
                    onToggle={() => patch({ fightMusicEnabled: !s.fightMusicEnabled })}
                  />
                </Row>
                <Row icon={ICO.combat} label="Volume de combate" desc={s.fightMusicEnabled ? "Tema de luta" : "Ative a música de combate"}>
                  <Range
                    label="Volume de combate"
                    value={Math.round(s.fightMusicVolume * 100)}
                    min={0}
                    max={100}
                    disabled={!s.fightMusicEnabled}
                    display={`${Math.round(s.fightMusicVolume * 100)}`}
                    onChange={(v) => patch({ fightMusicVolume: v / 100 })}
                  />
                </Row>
              </Group>
            </div>
          ) : null}

          {/* ============================ CONTROLES ============================ */}
          {cat === "controls" ? (
            <div className="cx-panel">
              <Head kicker="Config · 02" title="Controles" sub="Esquema completo de voo: teclado, mouse e câmera livre." />
              <Group title="Mouse">
                <Row icon={ICO.mouse} label="Sensibilidade" desc="Olhar · câmera livre · inspeção">
                  <Range
                    label="Sensibilidade do mouse"
                    value={Math.round(s.mouseSens * 100)}
                    min={35}
                    max={200}
                    display={s.mouseSens.toFixed(2).replace(".", ",")}
                    onChange={(v) => patch({ mouseSens: v / 100 })}
                  />
                </Row>
                <Row icon={ICO.invert} label="Inverter eixo Y" desc="Olhar com o mouse">
                  <Switch label="Inverter eixo Y" on={s.invertY} onToggle={() => patch({ invertY: !s.invertY })} />
                </Row>
                <Row
                  icon={ICO.mouse}
                  label="Mira no mouse"
                  desc={
                    s.mouseAim
                      ? "Armas apontam para o cursor (até 15° do nariz)"
                      : "Armas apontam para o nariz do jato"
                  }
                >
                  <Switch
                    label="Mira no mouse"
                    on={s.mouseAim}
                    onToggle={() => patch({ mouseAim: !s.mouseAim })}
                  />
                </Row>
              </Group>

              <section className="cx-group cx-keys" style={{ animationDelay: "80ms" }}>
                <h3 className="cx-group__title">
                  Atalhos
                  <span className="cx-badge">Layout fixo · remapear em breve</span>
                </h3>
                <div className="cfg-scheme">
                  <div className="cfg-scheme__board" aria-hidden="true">
                    <p className="cfg-scheme__board-label">COCKPIT LAYOUT</p>
                    <div className="cfg-kb">
                      <div className="cfg-kb__cluster cfg-kb__cluster--aux">
                        <span className="cfg-kb__key cfg-kb__key--sm">PgUp</span>
                        <span className="cfg-kb__key cfg-kb__key--sm">PgDn</span>
                      </div>
                      <div className="cfg-kb__cluster cfg-kb__cluster--wasd">
                        <span className="cfg-kb__key cfg-kb__key--ghost">Q</span>
                        <span className="cfg-kb__key is-hot">W</span>
                        <span className="cfg-kb__key">E</span>
                        <span className="cfg-kb__key is-hot">A</span>
                        <span className="cfg-kb__key is-hot">S</span>
                        <span className="cfg-kb__key is-hot">D</span>
                      </div>
                      <div className="cfg-kb__cluster cfg-kb__cluster--combat">
                        <span className="cfg-kb__key">C</span>
                        <span className="cfg-kb__key">F</span>
                        <span className="cfg-kb__key is-fire">V</span>
                      </div>
                      <div className="cfg-kb__cluster cfg-kb__cluster--wide">
                        <span className="cfg-kb__key cfg-kb__key--wide is-ab">SHIFT</span>
                        <span className="cfg-kb__key cfg-kb__key--space">SPACE</span>
                        <span className="cfg-kb__key cfg-kb__key--sm">ESC</span>
                      </div>
                      <div className="cfg-kb__mouse">
                        <div className="cfg-kb__mouse-body">
                          <span className="cfg-kb__mouse-btn is-lmb">LMB</span>
                          <span className="cfg-kb__mouse-btn is-rmb">RMB</span>
                        </div>
                        <span className="cfg-kb__mouse-wheel">SCROLL</span>
                      </div>
                    </div>
                    <ul className="cfg-scheme__legend">
                      <li>
                        <i className="is-hot" /> Manche · pitch / bank
                      </li>
                      <li>
                        <i className="is-fire" /> Disparo
                      </li>
                      <li>
                        <i className="is-ab" /> Pós-combustor
                      </li>
                    </ul>
                  </div>

                  <div className="cx-binds">
                    {BINDS.map(([group, binds]) => (
                      <section key={group} className="cx-bind-group">
                        <h4 className="cx-bind-group__title">{group}</h4>
                        <ul className="cx-bind-list">
                          {binds.map(([label, keys]) => (
                            <li key={label} className="cx-bind">
                              <span className="cx-bind__action">{label}</span>
                              <span className="cx-bind__keys">
                                {keys.map((k, i) => (
                                  <span key={k} className="cx-bind__k">
                                    {i > 0 ? <i>ou</i> : null}
                                    <kbd>{k}</kbd>
                                  </span>
                                ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          ) : null}

          {/* ============================ GRÁFICOS ============================ */}
          {cat === "graphics" ? (
            <div className="cx-panel">
              <Head kicker="Config · 03" title="Gráficos" sub="Escolha um preset e ajuste os detalhes do ensaio." />
              <Group title="Preset de qualidade">
                <div className="cx-presets" role="radiogroup" aria-label="Qualidade">
                  {QUALITY.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      role="radio"
                      aria-checked={s.quality === q.id}
                      className={`cx-preset${s.quality === q.id ? " is-on" : ""}`}
                      data-sfx="select"
                      onClick={() => patch({ quality: q.id })}
                    >
                      <span className="cx-preset__pips" aria-hidden>
                        {[1, 2, 3, 4].map((n) => (
                          <i key={n} className={n <= q.tier ? "is-on" : ""} />
                        ))}
                      </span>
                      <span className="cx-preset__name">{q.name}</span>
                      <span className="cx-preset__desc">{q.desc}</span>
                      {s.quality === q.id ? (
                        <span className="cx-preset__check">
                          <Ico d={ICO.check} />
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </Group>
              <Group title="Ajustes finos" delay={80}>
                <Row icon={ICO.shadow} label="Sombras" desc="Resolução das sombras do cenário">
                  <Seg
                    label="Sombras"
                    value={s.shadows}
                    options={[
                      ["off", "Off"],
                      ["medium", "Média"],
                      ["high", "Alta"],
                    ]}
                    onPick={(v) => patch({ shadows: v })}
                  />
                </Row>
                <Row icon={ICO.aa} label="Anti-aliasing" desc="Suaviza bordas serrilhadas">
                  <Seg
                    label="Anti-aliasing"
                    value={s.antiAliasing}
                    options={[
                      ["off", "Off"],
                      ["fxaa", "FXAA"],
                      ["taa", "TAA"],
                    ]}
                    onPick={(v) => patch({ antiAliasing: v })}
                  />
                </Row>
                <Row icon={ICO.vsync} label="VSync" desc="Sincroniza com o monitor · evita tearing">
                  <Switch label="VSync" on={s.vsync} onToggle={() => patch({ vsync: !s.vsync })} />
                </Row>
                <Row icon={ICO.blur} label="Motion blur" desc="Rastro de movimento em alta velocidade">
                  <Switch label="Motion blur" on={s.motionBlur} onToggle={() => patch({ motionBlur: !s.motionBlur })} />
                </Row>
              </Group>
            </div>
          ) : null}

          {/* ============================ GAMEPLAY ============================ */}
          {cat === "gameplay" ? (
            <div className="cx-panel">
              <Head kicker="Config · 04" title="Gameplay" sub="HUD e feedback, sem alterar o combate competitivo." />
              <Group title="Combate">
                <Row icon={ICO.flare} label="Flares" desc={FLARE_MODE_LABEL[s.flareMode]}>
                  <Seg
                    label="Modo de flares"
                    value={s.flareMode}
                    options={[
                      ["manual", "Manual", FLARE_MODE_LABEL.manual],
                      ["auto", "Auto", FLARE_MODE_LABEL.auto],
                      ["both", "Ambos", FLARE_MODE_LABEL.both],
                    ]}
                    onPick={(v) => patch({ flareMode: v as FlareMode })}
                  />
                </Row>
                <Row
                  icon={ICO.hud}
                  label="Mira AR-SOLO"
                  desc={
                    s.groundAim
                      ? "Mira no ponto de impacto do míssil no terreno"
                      : "Mira normal, na direção do nariz"
                  }
                >
                  <Switch
                    label="Mira AR-SOLO"
                    on={s.groundAim}
                    onToggle={() => patch({ groundAim: !s.groundAim })}
                  />
                </Row>
                <Row
                  icon={ICO.replay}
                  label="Killcam"
                  desc={
                    s.killcam
                      ? "Ao ser abatido, revê a baixa pela visão de quem atirou"
                      : "Vai direto para a espera do retorno"
                  }
                >
                  <Switch label="Killcam" on={s.killcam} onToggle={() => patch({ killcam: !s.killcam })} />
                </Row>
                <Row icon={ICO.dmg} label="Números de dano" desc="Mostra o dano causado no alvo">
                  <Switch
                    label="Números de dano"
                    on={s.damageNumbers}
                    onToggle={() => patch({ damageNumbers: !s.damageNumbers })}
                  />
                </Row>
              </Group>
              <Group title="Interface" delay={80}>
                <Row icon={ICO.hud} label="Opacidade do HUD" desc="Transparência dos instrumentos">
                  <Range
                    label="Opacidade do HUD"
                    value={s.hudOpacity}
                    min={40}
                    max={100}
                    display={`${s.hudOpacity}%`}
                    onChange={(v) => patch({ hudOpacity: v })}
                  />
                </Row>
                <Row icon={ICO.glitch} label="Glitch de entrada" desc="Efeito na transição de telas">
                  <Switch
                    label="Glitch de entrada"
                    on={s.screenGlitch}
                    onToggle={() => patch({ screenGlitch: !s.screenGlitch })}
                  />
                </Row>
                <Row icon={ICO.lang} label="Idioma" desc="Textos da interface">
                  <Seg
                    label="Idioma"
                    value={s.language}
                    options={[
                      ["pt-BR", "Português"],
                      ["en", "English"],
                    ]}
                    onPick={(v) => patch({ language: v })}
                  />
                </Row>
              </Group>
            </div>
          ) : null}

          {/* ============================ CONTA ============================ */}
          {cat === "account" ? (
            <div className="cx-panel">
              <Head kicker="Config · 05" title="Conta" sub="Identidade, sincronização e informações da build." />

              <article className="cx-id">
                <div className="cx-id__art" aria-hidden />
                <img className="cx-id__avatar" src={avatarPublicPath(progress.avatarId)} alt="" />
                <div className="cx-id__body">
                  <p className="car-head__kicker">{registered ? "Conta registrada" : "Piloto convidado"}</p>
                  <h3 className="cx-id__name">{progress.callsign.toUpperCase()}</h3>
                  <p className="cx-id__mail">{registered ? account.email : "Sem login · o progresso fica só neste aparelho"}</p>
                  <div className="cx-id__chips">
                    <span className={`cx-chip${account.online ? " is-ok" : " is-warn"}`}>
                      <Ico d={account.online ? ICO.cloud : ICO.device} />
                      {account.online ? "Sincronizado" : "Offline"}
                    </span>
                    <span className="cx-chip">
                      {account.online ? "Configurações no perfil" : "Configurações locais"}
                    </span>
                  </div>
                </div>
                <div className="cx-id__actions">
                  {registered ? (
                    confirmLogout ? (
                      <>
                        <button type="button" className="hg-cta cx-danger" data-sfx="confirm" onClick={onLogout}>
                          Confirmar saída
                        </button>
                        <button type="button" className="hg-ghost" data-sfx="select" onClick={() => setConfirmLogout(false)}>
                          Voltar
                        </button>
                      </>
                    ) : (
                      <button type="button" className="hg-ghost" data-sfx="select" onClick={() => setConfirmLogout(true)}>
                        Sair da conta
                      </button>
                    )
                  ) : (
                    <>
                      <button type="button" className="hg-cta" data-sfx="confirm" onClick={() => onOpenAuth("register")}>
                        Criar conta
                      </button>
                      <button type="button" className="hg-ghost" data-sfx="select" onClick={() => onOpenAuth("login")}>
                        Entrar
                      </button>
                    </>
                  )}
                  <button type="button" className="hg-ghost" data-sfx="select" onClick={() => onNavigate("profile")}>
                    Abrir perfil ›
                  </button>
                </div>
              </article>

              <OpsEntry online={account.online} />

              <p className="lgl-links">
                <LegalLink doc="terms">Termos de Uso</LegalLink>
                <LegalLink doc="privacy">Privacidade</LegalLink>
                <LegalLink doc="purchases">Compras e reembolso</LegalLink>
                <LegalLink doc="credits">Créditos</LegalLink>
              </p>

              {!registered ? (
                <p className="cx-note">
                  <Ico d={ICO.cloud} />
                  Crie uma conta para salvar progresso, compras e configurações na nuvem e jogar em qualquer aparelho.
                </p>
              ) : null}

              <Group title="Sistema" delay={80}>
                <dl className="cx-sys">
                  <div>
                    <dt>Build</dt>
                    <dd>v0.8.1-ensaio</dd>
                  </div>
                  <div>
                    <dt>Motor</dt>
                    <dd>Three · WebGL2</dd>
                  </div>
                  <div>
                    <dt>Plataforma</dt>
                    <dd>Web</dd>
                  </div>
                  <div>
                    <dt>Save</dt>
                    <dd>{account.online ? "Online" : "Offline"}</dd>
                  </div>
                </dl>
              </Group>
            </div>
          ) : null}
        </section>
      </main>

      <footer className="cfg-dock cx-dock">
        <div className="cx-dock__left">
          {confirmReset ? (
            <>
              <span className="cx-dock__ask">Restaurar tudo para o padrão?</span>
              <button
                type="button"
                className="hg-ghost cx-danger-ghost"
                data-sfx="confirm"
                onClick={() => {
                  patch({ ...DEFAULT_SETTINGS });
                  setConfirmReset(false);
                }}
              >
                Restaurar
              </button>
              <button type="button" className="hg-ghost" data-sfx="select" onClick={() => setConfirmReset(false)}>
                Não
              </button>
            </>
          ) : (
            <button type="button" className="hg-ghost" data-sfx="select" onClick={() => setConfirmReset(true)}>
              Restaurar padrão
            </button>
          )}
        </div>
        <p className={`cx-dock__status${changed ? " is-changed" : ""}`} aria-live="polite">
          <span className="cx-dock__dot" aria-hidden />
          {changed ? "Alterações aplicadas · Cancelar desfaz" : "Sem alterações"}
        </p>
        <div className="cfg-dock__right">
          <button type="button" className="hg-ghost cx-dock__btn" data-sfx="select" onClick={cancel}>
            Cancelar
          </button>
          <button type="button" className="hg-cta" data-sfx="confirm" onClick={() => onNavigate("menu")}>
            Aplicar
          </button>
        </div>
      </footer>
    </>
  );
}
