import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  AIRBASE,
  ARENA_HALF,
  ARENA_MARGIN,
  MapId,
  METRO_CIRCLE_R,
  SP_HALF,
  SP_MARGIN,
  SP_PLACES,
  WORLD_SIZE,
  buildPlaces,
  nearestPlace,
  FLARE_MODE_LABEL,
  type FlareMode,
  type MapId as MapIdValue,
  type PlayerSettings,
  type PlaceOfInterest,
} from "@afd/game-core";
import type { QualityProfile } from "@afd/shared-types";
import { gameAudio, type UiSfxRole } from "./audio/GameAudio";
import { placeLabel } from "./placeLabel";
import { Range, Seg, Switch } from "./Settings";

export interface PauseJetMark {
  x: number;
  z: number;
  /** Heading in degrees (0 = north / −Z). */
  headingDeg: number;
}

export interface NavWaypointMark {
  x: number;
  z: number;
}

interface Props {
  onResume: () => void;
  onMenu: () => void;
  /** Nome do modo em PT (ex.: "ATAQUE", "VOO LIVRE"). */
  modeLabel?: string;
  /** Nível da missão, quando houver. */
  level?: number | null;
  /** Partida em rede: o mundo não congela durante a pausa. */
  live?: boolean;
  jet?: PauseJetMark | null;
  settings: PlayerSettings;
  onSettingsChange: (partial: Partial<PlayerSettings>) => void;
  /** Nav pin set from expanded tacmap (RMB). */
  navWaypoint?: NavWaypointMark | null;
  onNavWaypointChange?: (wp: NavWaypointMark | null) => void;
  /** Map shown on the tacmap. Defaults to Pacific Islands. */
  mapId?: MapIdValue | undefined;
  /** Ataque: alvos ainda de pé, marcados no mapa. */
  strikeTargets?: StrikeMark[] | null;
}

/** Alvo do Ataque no mapa tático. */
export interface StrikeMark {
  x: number;
  z: number;
  kind: "aa" | "ship" | "truck" | "building";
}

const STRIKE_LABEL: Record<StrikeMark["kind"], string> = {
  aa: "Antiaérea",
  ship: "Navio",
  truck: "Comboio",
  building: "Alvo",
};

/** Per-map tacmap setup: bitmap, world extent and overlays. */
interface PauseMapView {
  worldSize: number;
  /** Bitmap do mapa; null = mapa só de mar (Arena). */
  img: string | null;
  title: string;
  /** Limite da área de jogo, em % do lado (desenhado tracejado). */
  zoneInsetPct?: number;
  /** Grid labels on the expanded map, km from the center. */
  tickKm: number[];
  /** Range rings around the jet, km. */
  ringsKm: [number, number];
  /** Pacific airbase runway drawn over the bitmap. */
  airbase: boolean;
  places: () => PlaceOfInterest[];
  nearRadius: number;
  scaleSteps: number[];
}

const PAUSE_MAP_PACIFIC: PauseMapView = {
  worldSize: WORLD_SIZE,
  img: "/maps/pacific_islands/map.png?v=3",
  title: "Pacific Islands",
  tickKm: [-6, -4, -2, 0, 2, 4, 6],
  ringsKm: [5, 10],
  airbase: true,
  places: buildPlaces,
  nearRadius: 4500,
  scaleSteps: [500, 1000, 2000, 5000],
};

const PAUSE_MAP_METROPOLITAN: PauseMapView = {
  worldSize: METRO_CIRCLE_R * 2,
  img: "/maps/metropolitan/map.png?v=1",
  title: "Metropolitan",
  tickKm: [-24, -16, -8, 0, 8, 16, 24],
  ringsKm: [10, 20],
  airbase: false,
  places: () => [],
  nearRadius: 4500,
  scaleSteps: [1000, 2000, 5000, 10000],
};

const PAUSE_MAP_ARENA: PauseMapView = {
  worldSize: ARENA_HALF * 2,
  img: null,
  title: "Arena",
  zoneInsetPct: (ARENA_MARGIN / (ARENA_HALF * 2)) * 100,
  tickKm: [-12, -6, 0, 6, 12],
  ringsKm: [5, 10],
  airbase: false,
  places: () => [],
  nearRadius: 4500,
  scaleSteps: [1000, 2000, 5000, 10000],
};

const PAUSE_MAP_SAO_PAULO: PauseMapView = {
  worldSize: SP_HALF * 2,
  img: "/maps/sao-paulo/map.png?v=1",
  title: "São Paulo",
  zoneInsetPct: (SP_MARGIN / (SP_HALF * 2)) * 100,
  tickKm: [-20, -10, 0, 10, 20],
  ringsKm: [5, 10],
  airbase: false,
  places: () => SP_PLACES,
  nearRadius: 3500,
  scaleSteps: [1000, 2000, 5000, 10000],
};

function pauseMapView(mapId: MapIdValue | undefined): PauseMapView {
  if (mapId === MapId.METROPOLITAN) return PAUSE_MAP_METROPOLITAN;
  if (mapId === MapId.SAO_PAULO) return PAUSE_MAP_SAO_PAULO;
  if (mapId === MapId.ARENA) return PAUSE_MAP_ARENA;
  return PAUSE_MAP_PACIFIC;
}

const ZOOM_MIN = 1;
const ZOOM_MAX = 5;
const ZOOM_STEP = 0.35;
/** Visual ocean skirt (must match `--map-ocean-pad` in CSS). */
const OCEAN_PAD_INLINE = 0.22;
const OCEAN_PAD_EXPANDED = 0.48;
/** Virtual pan room (can exceed visual ocean — dark frame shows through). */
const PAN_PAD_INLINE = 0.55;
const PAN_PAD_EXPANDED = 1.35;
/** Extra pan slack beyond the virtual pad (fraction of frame). */
const PAN_EDGE_SLACK = 0.45;
/** Cursor→pan gain (expanded feels snappier). */
const PAN_GAIN_INLINE = 1.15;
const PAN_GAIN_EXPANDED = 1.45;

function punch(el: HTMLElement): void {
  el.classList.remove("is-punch");
  void el.offsetWidth;
  el.classList.add("is-punch");
}

function worldToMapPct(
  x: number,
  z: number,
  ws: number,
): { left: number; top: number } {
  const half = ws * 0.5;
  const u = (x + half) / ws;
  const v = (z + half) / ws;
  return {
    left: Math.min(100, Math.max(0, u * 100)),
    top: Math.min(100, Math.max(0, v * 100)),
  };
}

function formatCoord(n: number): string {
  const sign = n >= 0 ? "+" : "−";
  return `${sign}${Math.abs(n).toFixed(0)} m`;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Square content (islands map) side in CSS px before zoom. */
function contentSide(
  frame: { clientWidth: number; clientHeight: number },
  expanded: boolean,
): number {
  return expanded
    ? Math.max(frame.clientWidth, frame.clientHeight)
    : frame.clientWidth;
}

/** Virtual layer side used for pan limits (larger than visual ocean). */
function layerSide(
  frame: { clientWidth: number; clientHeight: number },
  expanded: boolean,
): number {
  const pad = expanded ? PAN_PAD_EXPANDED : PAN_PAD_INLINE;
  return contentSide(frame, expanded) * (1 + 2 * pad);
}

function panLimits(
  zoom: number,
  frameW: number,
  frameH: number,
  layerPx: number,
): { limitX: number; limitY: number } {
  if (layerPx <= 0 || frameW <= 0 || frameH <= 0) {
    return { limitX: 0, limitY: 0 };
  }
  const halfScaled = layerPx * zoom * 0.5;
  const slackX = frameW * PAN_EDGE_SLACK;
  const slackY = frameH * PAN_EDGE_SLACK;
  return {
    limitX: Math.max(0, halfScaled - frameW * 0.5) + slackX,
    limitY: Math.max(0, halfScaled - frameH * 0.5) + slackY,
  };
}

function clampPan(
  panX: number,
  panY: number,
  zoom: number,
  frameW: number,
  frameH: number,
  layerPx: number,
): { x: number; y: number } {
  const { limitX, limitY } = panLimits(zoom, frameW, frameH, layerPx);
  return {
    x: clamp(panX, -limitX, limitX),
    y: clamp(panY, -limitY, limitY),
  };
}

function layerTransform(
  expanded: boolean,
  pan: { x: number; y: number },
  zoom: number,
): string {
  // translate3d keeps the layer on the GPU compositor (no paint thrash).
  return expanded
    ? `translate3d(-50%, -50%, 0) translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`
    : `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`;
}

function headingNorm(deg: number): number {
  return Math.floor(((deg % 360) + 360) % 360);
}

function pad3(deg: number): string {
  return String(headingNorm(deg)).padStart(3, "0");
}

/** Distância (km) e rumo (0 = norte / −Z) do jato até um ponto. */
function legTo(
  from: { x: number; z: number },
  to: { x: number; z: number },
): { km: number; brg: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return {
    km: Math.hypot(dx, dz) / 1000,
    brg: (Math.atan2(dx, -dz) * 180) / Math.PI,
  };
}

/** Ordem de prioridade dos rótulos no mapa (menor = mostra primeiro). */
const POI_LABEL_RANK: Record<PlaceOfInterest["kind"], number> = {
  AIRPORT: 1,
  CITY: 2,
  SUBURB: 3,
  FARM: 4,
};
const POI_LABEL_TOP = "Dashi AFB";

/**
 * Rótulos que cabem sem colidir, em px de tela. O rótulo não escala com o
 * zoom (scale 1/zoom), então só a distância entre os pontos cresce: ao
 * aproximar, os vizinhos se separam e voltam a aparecer.
 */
function declutterLabels(
  places: PlaceOfInterest[],
  pxPerM: number,
): Set<string> {
  const order = [...places].sort((a, b) => {
    const ra = a.name === POI_LABEL_TOP ? 0 : POI_LABEL_RANK[a.kind];
    const rb = b.name === POI_LABEL_TOP ? 0 : POI_LABEL_RANK[b.kind];
    return ra - rb;
  });
  const boxes: Array<{ l: number; r: number; t: number; b: number }> = [];
  const out = new Set<string>();
  const GAP = 4;
  for (const p of order) {
    // Rótulo mono 9px em caixa alta, acima do ponto (ver .pause-map__poi-label).
    const w = placeLabel(p.name).length * 6.6 + 18;
    const cx = p.x * pxPerM;
    const cy = p.z * pxPerM;
    const box = { l: cx - w / 2, r: cx + w / 2, t: cy - 30, b: cy - 6 };
    const hit = boxes.some(
      (o) =>
        box.l < o.r + GAP && o.l < box.r + GAP && box.t < o.b + GAP && o.t < box.b + GAP,
    );
    if (hit) continue;
    boxes.push(box);
    out.add(p.name);
  }
  return out;
}

const POI_KIND_LABEL: Record<PlaceOfInterest["kind"], string> = {
  AIRPORT: "Base aérea",
  CITY: "Ponto de interesse",
  FARM: "Instalação",
  SUBURB: "Setor",
};

/** Ícones do trilho de zoom (traço fino, herdam a cor do botão). */
function RailIcon({ name }: { name: "plus" | "minus" | "jet" | "fit" | "expand" | "collapse" | "clear" }) {
  const p = {
    plus: "M8 3v10M3 8h10",
    minus: "M3 8h10",
    jet: "M8 1v4M8 11v4M1 8h4M11 8h4M8 6.2a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 1 0 0-3.6",
    fit: "M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4",
    expand: "M9.5 2H14v4.5M14 2L9.5 6.5M6.5 14H2V9.5M2 14l4.5-4.5",
    collapse: "M14 6.5H9.5V2M9.5 6.5L14 2M2 9.5h4.5V14M6.5 9.5L2 14",
    clear: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  }[name];
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path d={p} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

function screenToWorldOnMap(
  frame: HTMLDivElement,
  clientX: number,
  clientY: number,
  zoom: number,
  pan: { x: number; y: number },
  expanded: boolean,
  ws: number,
): NavWaypointMark {
  const rect = frame.getBoundingClientRect();
  const cSide = contentSide(
    { clientWidth: rect.width, clientHeight: rect.height },
    expanded,
  );
  const mx = clientX - rect.left - rect.width * 0.5;
  const my = clientY - rect.top - rect.height * 0.5;
  const lx = (mx - pan.x) / zoom;
  const ly = (my - pan.y) / zoom;
  const u = clamp(0.5 + lx / cSide, 0, 1);
  const v = clamp(0.5 + ly / cSide, 0, 1);
  const half = ws * 0.5;
  return {
    x: u * ws - half,
    z: v * ws - half,
  };
}

/** Runway, taxi and aprons in world metres, drawn over the bitmap. */
function ChartOverlay() {
  const HALF = WORLD_SIZE * 0.5;
  const ax = AIRBASE.x;
  const az = AIRBASE.z;
  const rw = AIRBASE.runwayLength;
  const rh = AIRBASE.runwayWidth;
  const taxiZ = az + AIRBASE.taxiOffset;
  return (
    <svg
      className="pause-map__chart"
      viewBox={`${-HALF} ${-HALF} ${WORLD_SIZE} ${WORLD_SIZE}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <rect
        x={ax - 450}
        y={taxiZ + 40}
        width={900}
        height={220}
        className="pause-map__apron"
      />
      <rect
        x={ax + 260}
        y={taxiZ + 20}
        width={520}
        height={180}
        className="pause-map__apron"
      />
      <rect
        x={ax - rw * 0.5}
        y={az - rh * 0.5}
        width={rw}
        height={rh}
        className="pause-map__runway"
      />
      <line
        x1={ax - rw * 0.46}
        y1={az}
        x2={ax + rw * 0.46}
        y2={az}
        className="pause-map__centerline"
      />
      <rect
        x={ax - (rw - 200) * 0.5}
        y={taxiZ - AIRBASE.taxiWidth * 0.5}
        width={rw - 200}
        height={AIRBASE.taxiWidth}
        className="pause-map__taxi"
      />
    </svg>
  );
}

function GridTicks({
  zoom,
  ws,
  ticks,
}: {
  zoom: number;
  ws: number;
  ticks: number[];
}) {
  return (
    <div className="pause-map__ticks" aria-hidden>
      {ticks.map((km) => {
        const pct = ((km * 1000 + ws * 0.5) / ws) * 100;
        return (
          <span
            key={km}
            className="pause-map__tick"
            style={{
              left: `${pct}%`,
              transform: `translate(-50%, 0) scale(${1 / zoom})`,
            }}
          >
            {km > 0 ? `+${km}` : km}
          </span>
        );
      })}
    </div>
  );
}

function RangeRing({
  km,
  left,
  top,
  zoom,
  ws,
}: {
  km: number;
  left: number;
  top: number;
  zoom: number;
  ws: number;
}) {
  const pct = ((km * 1000) / ws) * 100;
  return (
    <span
      className="pause-map__ring"
      style={{
        left: `${left}%`,
        top: `${top}%`,
        width: `${pct}%`,
        height: `${pct}%`,
      }}
    >
      <span
        className="pause-map__ring-label"
        style={{ transform: `translate(-50%, -130%) scale(${1 / zoom})` }}
      >
        {km} km
      </span>
    </span>
  );
}

function ScaleBar({
  frameRef,
  zoom,
  expanded,
  ws,
  steps,
}: {
  frameRef: RefObject<HTMLDivElement | null>;
  zoom: number;
  expanded: boolean;
  ws: number;
  steps: number[];
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  // useEffect (não layout): a ref do quadro (pai) só é ligada depois dos
  // layout effects dos filhos — com layout effect ela ainda era null.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frameRef, expanded]);

  const side = expanded ? Math.max(box.w, box.h) : box.w;
  if (side <= 0) return null;
  const mPerPx = ws / (side * zoom);
  const barM = steps.reduce((best, m) =>
    Math.abs(m / mPerPx - 96) < Math.abs(best / mPerPx - 96) ? m : best,
  );
  const barPx = Math.max(36, barM / mPerPx);
  const label = barM >= 1000 ? `${barM / 1000} km` : `${barM} m`;
  return (
    <div className="pause-map__scale" aria-hidden>
      <span className="pause-map__scale-bar" style={{ width: barPx }} />
      <span className="pause-map__scale-label">{label}</span>
    </div>
  );
}

interface TacMapProps {
  expanded: boolean;
  frameRef: RefObject<HTMLDivElement | null>;
  layerRef: RefObject<HTMLDivElement | null>;
  zoom: number;
  pan: { x: number; y: number };
  view: PauseMapView;
  places: PlaceOfInterest[];
  jet: PauseJetMark | null | undefined;
  jetPct: { left: number; top: number } | null;
  hoverPoi: string | null;
  setHoverPoi: Dispatch<SetStateAction<string | null>>;
  nearName: string | null;
  visibleKm: number;
  onDoubleClick: (ev: React.MouseEvent<HTMLDivElement>) => void;
  bumpZoom: (dir: 1 | -1) => void;
  focusJet: (z?: number) => void;
  resetView: () => void;
  onToggleExpand: () => void;
  navWaypoint?: NavWaypointMark | null;
  onMarkNav?: (clientX: number, clientY: number) => void;
  onClearNav?: () => void;
  toolbarExtra?: ReactNode;
  strikeTargets?: StrikeMark[] | null;
}

function TacMap({
  expanded,
  frameRef,
  layerRef,
  zoom,
  pan,
  view,
  places,
  jet,
  jetPct,
  hoverPoi,
  setHoverPoi,
  nearName,
  visibleKm,
  onDoubleClick,
  bumpZoom,
  focusJet,
  resetView,
  onToggleExpand,
  navWaypoint = null,
  onMarkNav,
  onClearNav,
  toolbarExtra,
  strikeTargets = null,
}: TacMapProps) {
  const showPoiLabels = zoom >= 1.8 || expanded;
  const [mapSide, setMapSide] = useState(0);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const read = () => setMapSide(contentSide(el, expanded));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frameRef, expanded]);
  const labeled = useMemo(
    () =>
      showPoiLabels && mapSide > 0
        ? declutterLabels(places, (mapSide * zoom) / view.worldSize)
        : new Set<string>(),
    [showPoiLabels, mapSide, zoom, places, view.worldSize],
  );
  const navPct = navWaypoint
    ? worldToMapPct(navWaypoint.x, navWaypoint.z, view.worldSize)
    : null;
  const navLeg = jet && navWaypoint ? legTo(jet, navWaypoint) : null;
  const nearLabel = hoverPoi ?? nearName;
  const zoomFrac = (zoom - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN);

  const legend = (
    <ul className="pz-legend" aria-label="Legenda do mapa">
      <li className="pz-leg pz-leg--jet">Você</li>
      {navWaypoint || (expanded && onMarkNav) ? (
        <li className="pz-leg pz-leg--nav">Waypoint</li>
      ) : null}
      {places.length > 0 ? (
        <>
          <li className="pz-leg pz-leg--airport">Base aérea</li>
          <li className="pz-leg pz-leg--city">Ponto</li>
          <li className="pz-leg pz-leg--farm">Instalação</li>
          <li className="pz-leg pz-leg--suburb">Setor</li>
        </>
      ) : null}
    </ul>
  );

  return (
    <section
      className={`pause-map pz-map${expanded ? " pause-map--expanded" : ""}`}
      aria-label={expanded ? "Mapa tático em tela cheia" : "Mapa tático"}
    >
      <header className="pz-map__head">
        <div className="pz-map__id">
          <span className="pz-map__kicker">
            {expanded ? "Mapa tático · tela cheia" : "Mapa tático"}
          </span>
          <span className="pz-map__title">{view.title}</span>
        </div>
        <div className="pz-map__chips">
          <span className="pz-chip">
            <em>VISTA</em>
            {visibleKm.toFixed(1)} km
          </span>
          <span className="pz-chip">
            <em>ZOOM</em>×{zoom.toFixed(1)}
          </span>
        </div>
        {toolbarExtra ? <div className="pz-map__actions">{toolbarExtra}</div> : null}
      </header>

      <div
        ref={frameRef}
        className={`pause-map__frame${
          zoom > 1.01 || expanded ? " is-zoomed" : ""
        }${expanded ? " pause-map__frame--expanded" : ""}`}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => {
          if (!expanded || !onMarkNav) return;
          e.preventDefault();
          onMarkNav(e.clientX, e.clientY);
        }}
      >
        <div ref={layerRef} className="pause-map__layer">
          <div
            className={`pause-map__content${view.img ? "" : " pause-map__content--sea"}`}
          >
            {view.img ? (
              <img
                className="pause-map__img"
                src={view.img}
                alt={`Mapa ${view.title}`}
                decoding="async"
                draggable={false}
              />
            ) : null}
            {view.zoneInsetPct != null ? (
              <span
                className="pz-zone"
                style={{ inset: `${view.zoneInsetPct}%` }}
                aria-hidden
              />
            ) : null}
            {view.airbase ? <ChartOverlay /> : null}
            {expanded ? (
              <GridTicks zoom={zoom} ws={view.worldSize} ticks={view.tickKm} />
            ) : null}
            {jetPct ? (
              <>
                <RangeRing
                  km={view.ringsKm[0]}
                  left={jetPct.left}
                  top={jetPct.top}
                  zoom={zoom}
                  ws={view.worldSize}
                />
                {expanded || zoom >= 2 ? (
                  <RangeRing
                    km={view.ringsKm[1]}
                    left={jetPct.left}
                    top={jetPct.top}
                    zoom={zoom}
                    ws={view.worldSize}
                  />
                ) : null}
              </>
            ) : null}
            <div className="pause-map__grid" aria-hidden />
            {places.map((p) => {
              const pct = worldToMapPct(p.x, p.z, view.worldSize);
              const kind = p.kind.toLowerCase();
              const label = placeLabel(p.name);
              return (
                <button
                  key={p.name}
                  type="button"
                  className={`pause-map__poi pause-map__poi--${kind}${
                    hoverPoi === p.name ? " is-hot" : ""
                  }`}
                  style={{
                    left: `${pct.left}%`,
                    top: `${pct.top}%`,
                    transform: `translate(-50%, -50%) scale(${1 / zoom})`,
                  }}
                  title={`${label} · ${POI_KIND_LABEL[p.kind]}`}
                  aria-label={`${label}, ${POI_KIND_LABEL[p.kind]}`}
                  onMouseEnter={() => setHoverPoi(p.name)}
                  onMouseLeave={() => setHoverPoi(null)}
                  onFocus={() => setHoverPoi(p.name)}
                  onBlur={() => setHoverPoi(null)}
                >
                  {labeled.has(p.name) || hoverPoi === p.name ? (
                    <span className="pause-map__poi-label">{label}</span>
                  ) : null}
                </button>
              );
            })}
            {(strikeTargets ?? []).map((t, i) => {
              const pct = worldToMapPct(t.x, t.z, view.worldSize);
              return (
                <span
                  key={`strike-${i}`}
                  className={`pause-map__strike pause-map__strike--${t.kind}`}
                  style={{
                    left: `${pct.left}%`,
                    top: `${pct.top}%`,
                    transform: `translate(-50%, -50%) rotate(45deg) scale(${1 / zoom})`,
                  }}
                  title={STRIKE_LABEL[t.kind]}
                />
              );
            })}
            {navPct ? (
              <span
                className="pause-map__nav"
                style={{
                  left: `${navPct.left}%`,
                  top: `${navPct.top}%`,
                  transform: `translate(-50%, -50%) scale(${1 / zoom})`,
                }}
                title="Waypoint"
              />
            ) : null}
            {jetPct ? (
              <span
                className="pause-map__jet"
                style={{
                  left: `${jetPct.left}%`,
                  top: `${jetPct.top}%`,
                  transform: `translate(-50%, -50%) rotate(${
                    jet?.headingDeg ?? 0
                  }deg) scale(${1 / zoom})`,
                }}
                title="Sua posição"
              >
                <span className="pause-map__jet-ring" aria-hidden />
                <span className="pause-map__jet-nose" aria-hidden />
              </span>
            ) : null}
          </div>
        </div>

        <div className="pz-vignette" aria-hidden />
        <div className="pause-map__compass" aria-hidden>
          <span className="pause-map__rose-n">N</span>
          {expanded ? (
            <>
              <span className="pause-map__rose-e">L</span>
              <span className="pause-map__rose-s">S</span>
              <span className="pause-map__rose-w">O</span>
            </>
          ) : null}
        </div>
        <ScaleBar
          frameRef={frameRef}
          zoom={zoom}
          expanded={expanded}
          ws={view.worldSize}
          steps={view.scaleSteps}
        />

        <div
          className="pause-map__zoom pz-rail"
          role="group"
          aria-label="Controles do mapa"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="pause-map__zbtn pz-rail__btn"
            data-sfx="select"
            aria-label="Aproximar"
            title="Aproximar (+)"
            disabled={zoom >= ZOOM_MAX - 0.01}
            onClick={() => bumpZoom(1)}
          >
            <RailIcon name="plus" />
          </button>
          <span className="pz-rail__gauge" aria-hidden>
            <i style={{ height: `${Math.round(zoomFrac * 100)}%` }} />
          </span>
          <button
            type="button"
            className="pause-map__zbtn pz-rail__btn"
            data-sfx="select"
            aria-label="Afastar"
            title="Afastar (−)"
            disabled={zoom <= ZOOM_MIN + 0.01}
            onClick={() => bumpZoom(-1)}
          >
            <RailIcon name="minus" />
          </button>
          <span className="pz-rail__sep" aria-hidden />
          <button
            type="button"
            className="pause-map__zbtn pz-rail__btn"
            data-sfx="select"
            aria-label="Centrar no jato"
            title="Centrar no jato (duplo-clique)"
            disabled={!jet}
            onClick={() => focusJet(2.6)}
          >
            <RailIcon name="jet" />
          </button>
          <button
            type="button"
            className="pause-map__zbtn pz-rail__btn"
            data-sfx="select"
            aria-label="Enquadrar o mapa inteiro"
            title="Enquadrar tudo (0)"
            disabled={zoom <= 1.01 && Math.abs(pan.x) < 1 && Math.abs(pan.y) < 1}
            onClick={resetView}
          >
            <RailIcon name="fit" />
          </button>
          <button
            type="button"
            className={`pause-map__zbtn pz-rail__btn${expanded ? " is-on" : ""}`}
            data-sfx="select"
            aria-label={expanded ? "Recolher mapa" : "Mapa em tela cheia"}
            aria-pressed={expanded}
            title={expanded ? "Recolher (F)" : "Tela cheia (F)"}
            onClick={onToggleExpand}
          >
            <RailIcon name={expanded ? "collapse" : "expand"} />
          </button>
          {navWaypoint && onClearNav ? (
            <button
              type="button"
              className="pause-map__zbtn pz-rail__btn pz-rail__btn--nav"
              data-sfx="deny"
              aria-label="Remover waypoint"
              title="Remover waypoint"
              onClick={onClearNav}
            >
              <RailIcon name="clear" />
            </button>
          ) : null}
        </div>
      </div>

      <footer className="pz-map__foot">
        <div className="pz-map__ro">
          {jet ? (
            <>
              <div className="pz-ro">
                <span className="pz-ro__k">Posição</span>
                <span className="pz-ro__v">
                  {formatCoord(jet.x)} · {formatCoord(jet.z)}
                </span>
              </div>
              <div className="pz-ro">
                <span className="pz-ro__k">Rumo</span>
                <span className="pz-ro__v">{pad3(jet.headingDeg)}°</span>
              </div>
              <div className="pz-ro pz-ro--grow">
                <span className="pz-ro__k">
                  {hoverPoi ? "Sob o cursor" : "Mais próximo"}
                </span>
                <span className="pz-ro__v">
                  {nearLabel ? placeLabel(nearLabel) : "—"}
                </span>
              </div>
              {navLeg ? (
                <div className="pz-ro pz-ro--nav">
                  <span className="pz-ro__k">Waypoint</span>
                  <span className="pz-ro__v">
                    {navLeg.km.toFixed(1)} km · {pad3(navLeg.brg)}°
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="pz-ro pz-ro--grow">
              <span className="pz-ro__k">Posição</span>
              <span className="pz-ro__v">Indisponível</span>
            </div>
          )}
        </div>
        {legend}
        {expanded ? (
          <p className="pz-map__hint">
            <kbd>Arrastar</kbd> mover <kbd>Roda</kbd> zoom
            {onMarkNav ? (
              <>
                {" "}
                <kbd>Botão direito</kbd> marcar waypoint
              </>
            ) : null}{" "}
            <kbd>Esc</kbd> recolher
          </p>
        ) : null}
      </footer>
    </section>
  );
}

export const PauseMenu = memo(function PauseMenu({
  onResume,
  onMenu,
  modeLabel,
  level = null,
  live = false,
  jet,
  settings,
  onSettingsChange,
  navWaypoint = null,
  onNavWaypointChange,
  mapId,
  strikeTargets = null,
}: Props) {
  const [abandonOpen, setAbandonOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverPoi, setHoverPoi] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(() => gameAudio.isUiArmed);

  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const expandedRef = useRef(mapExpanded);
  const draggingRef = useRef(false);
  const sizeBeforeToggleRef = useRef(0);
  const rafPaintRef = useRef(0);
  expandedRef.current = mapExpanded;
  // Never clobber live drag pan with stale React state.
  if (!draggingRef.current) {
    zoomRef.current = zoom;
    panRef.current = pan;
  }

  const dragRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    limitX: number;
    limitY: number;
    gain: number;
  } | null>(null);

  const view = pauseMapView(mapId);
  const places = useMemo(() => view.places(), [view]);
  const jetPct = jet ? worldToMapPct(jet.x, jet.z, view.worldSize) : null;
  const near = jet
    ? nearestPlace(jet.x, jet.z, places, view.nearRadius)
    : null;
  const visibleKm = view.worldSize / 1000 / zoom;

  const paintLayer = useCallback(
    (nextPan: { x: number; y: number }, nextZoom: number) => {
      const layer = layerRef.current;
      if (!layer) return;
      layer.style.transform = layerTransform(
        expandedRef.current,
        nextPan,
        nextZoom,
      );
    },
    [],
  );

  const schedulePaint = useCallback(() => {
    if (rafPaintRef.current) return;
    rafPaintRef.current = requestAnimationFrame(() => {
      rafPaintRef.current = 0;
      paintLayer(panRef.current, zoomRef.current);
    });
  }, [paintLayer]);

  // Transform is painted imperatively so drag never fights React style diffs.
  useLayoutEffect(() => {
    if (draggingRef.current) return;
    paintLayer(pan, zoom);
  }, [pan, zoom, mapExpanded, paintLayer]);

  const applyView = useCallback(
    (
      nextZoom: number,
      nextPan: { x: number; y: number },
      opts?: { commit?: boolean; paint?: boolean },
    ) => {
      const frame = frameRef.current;
      const expanded = expandedRef.current;
      const z = clamp(nextZoom, ZOOM_MIN, ZOOM_MAX);
      const p = frame
        ? clampPan(
            nextPan.x,
            nextPan.y,
            z,
            frame.clientWidth,
            frame.clientHeight,
            layerSide(frame, expanded),
          )
        : { x: 0, y: 0 };
      zoomRef.current = z;
      panRef.current = p;
      if (opts?.paint !== false) paintLayer(p, z);
      if (opts?.commit !== false) {
        setZoom((prev) => (prev === z ? prev : z));
        setPan((prev) =>
          prev.x === p.x && prev.y === p.y ? prev : p,
        );
      }
      return p;
    },
    [paintLayer],
  );

  const focusJet = useCallback(
    (nextZoom = Math.max(zoomRef.current, 2.4)) => {
      const frame = frameRef.current;
      if (!frame || !jetPct) {
        applyView(nextZoom, { x: 0, y: 0 });
        return;
      }
      const size = contentSide(frame, expandedRef.current);
      const z = clamp(nextZoom, ZOOM_MIN, ZOOM_MAX);
      const ox = ((jetPct.left - 50) / 100) * size;
      const oy = ((jetPct.top - 50) / 100) * size;
      applyView(z, { x: -ox * z, y: -oy * z });
    },
    [applyView, jetPct],
  );

  const resetView = useCallback(() => {
    applyView(1, { x: 0, y: 0 });
  }, [applyView]);

  const bumpZoom = useCallback(
    (dir: 1 | -1) => {
      const prev = zoomRef.current;
      const next = clamp(prev + dir * ZOOM_STEP, ZOOM_MIN, ZOOM_MAX);
      if (next === prev) return;
      if (jetPct && next > prev) {
        focusJet(next);
        return;
      }
      const scale = next / prev;
      applyView(next, {
        x: panRef.current.x * scale,
        y: panRef.current.y * scale,
      });
    },
    [applyView, focusJet, jetPct],
  );

  const toggleExpand = useCallback(() => {
    sizeBeforeToggleRef.current = frameRef.current
      ? layerSide(frameRef.current, expandedRef.current)
      : 0;
    setMapExpanded((v) => !v);
  }, []);

  useEffect(() => {
    const prev = sizeBeforeToggleRef.current;
    const id = requestAnimationFrame(() => {
      const frame = frameRef.current;
      const next = frame ? layerSide(frame, mapExpanded) : 0;
      if (prev > 0 && next > 0 && Math.abs(next - prev) > 2) {
        const r = next / prev;
        applyView(zoomRef.current, {
          x: panRef.current.x * r,
          y: panRef.current.y * r,
        });
      } else {
        applyView(zoomRef.current, panRef.current);
      }
      sizeBeforeToggleRef.current = next;
    });
    return () => cancelAnimationFrame(id);
  }, [mapExpanded, applyView]);

  // Native pan/zoom listeners — zero React work while dragging.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const t = ev.target as Element | null;
      if (t?.closest?.(".pause-map__zoom, .pause-map__zbtn, .pause-map__poi")) {
        return;
      }
      const expanded = expandedRef.current;
      const z = zoomRef.current;
      const { limitX, limitY } = panLimits(
        z,
        frame.clientWidth,
        frame.clientHeight,
        layerSide(frame, expanded),
      );
      draggingRef.current = true;
      frame.classList.add("is-dragging");
      frame.setPointerCapture(ev.pointerId);
      dragRef.current = {
        pointerId: ev.pointerId,
        lastX: ev.clientX,
        lastY: ev.clientY,
        limitX,
        limitY,
        gain: expanded ? PAN_GAIN_EXPANDED : PAN_GAIN_INLINE,
      };
    };

    const onPointerMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== ev.pointerId) return;
      const dx = (ev.clientX - drag.lastX) * drag.gain;
      const dy = (ev.clientY - drag.lastY) * drag.gain;
      drag.lastX = ev.clientX;
      drag.lastY = ev.clientY;
      panRef.current = {
        x: clamp(panRef.current.x + dx, -drag.limitX, drag.limitX),
        y: clamp(panRef.current.y + dy, -drag.limitY, drag.limitY),
      };
      schedulePaint();
    };

    const endDrag = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== ev.pointerId) return;
      dragRef.current = null;
      draggingRef.current = false;
      frame.classList.remove("is-dragging");
      if (rafPaintRef.current) {
        cancelAnimationFrame(rafPaintRef.current);
        rafPaintRef.current = 0;
      }
      paintLayer(panRef.current, zoomRef.current);
      setPan({ ...panRef.current });
      setZoom(zoomRef.current);
      try {
        frame.releasePointerCapture(ev.pointerId);
      } catch {
        /* already released */
      }
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const rect = frame.getBoundingClientRect();
      const mx = ev.clientX - rect.left - rect.width / 2;
      const my = ev.clientY - rect.top - rect.height / 2;
      const prev = zoomRef.current;
      const factor = ev.deltaY < 0 ? 1.14 : 1 / 1.14;
      const next = clamp(prev * factor, ZOOM_MIN, ZOOM_MAX);
      if (Math.abs(next - prev) < 0.001) return;
      const wx = (mx - panRef.current.x) / prev;
      const wy = (my - panRef.current.y) / prev;
      applyView(next, {
        x: mx - wx * next,
        y: my - wy * next,
      });
    };

    frame.addEventListener("pointerdown", onPointerDown);
    frame.addEventListener("pointermove", onPointerMove);
    frame.addEventListener("pointerup", endDrag);
    frame.addEventListener("pointercancel", endDrag);
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      frame.removeEventListener("pointerdown", onPointerDown);
      frame.removeEventListener("pointermove", onPointerMove);
      frame.removeEventListener("pointerup", endDrag);
      frame.removeEventListener("pointercancel", endDrag);
      frame.removeEventListener("wheel", onWheel);
      if (rafPaintRef.current) {
        cancelAnimationFrame(rafPaintRef.current);
        rafPaintRef.current = 0;
      }
    };
  }, [applyView, mapExpanded, paintLayer, schedulePaint]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const onPointerDownSfx = (ev: PointerEvent) => {
      const target = (ev.target as Element | null)?.closest?.(
        "[data-sfx]",
      ) as HTMLElement | null;
      if (!target || !root.contains(target)) return;

      let role = (target.getAttribute("data-sfx") || "select") as UiSfxRole;
      if (
        (target as HTMLButtonElement).disabled ||
        target.getAttribute("aria-disabled") === "true"
      ) {
        role = "deny";
      }

      void (async () => {
        await gameAudio.armUi();
        gameAudio.playUi(role);
        punch(target);
      })();
    };

    const onPointerEnter = (ev: PointerEvent) => {
      if (ev.pointerType === "touch") return;
      const target = (ev.target as Element | null)?.closest?.(
        "button[data-sfx]",
      ) as HTMLElement | null;
      if (!target || !root.contains(target)) return;
      void gameAudio.armUi().then(() => gameAudio.playUi("select"));
    };

    root.addEventListener("pointerdown", onPointerDownSfx);
    root.addEventListener("pointerenter", onPointerEnter, true);
    return () => {
      root.removeEventListener("pointerdown", onPointerDownSfx);
      root.removeEventListener("pointerenter", onPointerEnter, true);
    };
  }, []);

  useEffect(() => {
    // Fase de captura + stopPropagation: o input de voo (window, bolha) não
    // vê as teclas que a pausa tratou — senão Esc fecharia o painel E
    // retomaria o voo, e F viraria tunô ao retomar.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
        if (e.code !== "Escape") return;
      }
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.code === "Escape") {
        if (configOpen) {
          take();
          setConfigOpen(false);
          return;
        }
        if (abandonOpen) {
          take();
          setAbandonOpen(false);
          return;
        }
        if (mapExpanded) {
          take();
          sizeBeforeToggleRef.current = frameRef.current
            ? layerSide(frameRef.current, true)
            : 0;
          setMapExpanded(false);
          return;
        }
        return;
      }
      if (configOpen || abandonOpen) return;
      if (e.code === "Equal" || e.code === "NumpadAdd") {
        take();
        bumpZoom(1);
      } else if (e.code === "Minus" || e.code === "NumpadSubtract") {
        take();
        bumpZoom(-1);
      } else if (e.code === "Digit0" || e.code === "Numpad0") {
        take();
        resetView();
      } else if (e.code === "KeyF") {
        take();
        if (!e.repeat) toggleExpand();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [abandonOpen, bumpZoom, configOpen, mapExpanded, resetView, toggleExpand]);

  const masterPct = Math.round(settings.masterVolume * 100);
  const fightMusicPct = Math.round(settings.fightMusicVolume * 100);
  const sfxPct = Math.round(settings.sfxVolume * 100);
  const sensPct = Math.round(settings.mouseSens * 100);

  const patch = (partial: Partial<PlayerSettings>) => {
    onSettingsChange(partial);
    const next = { ...settings, ...partial };
    if (
      partial.masterVolume != null ||
      partial.sfxVolume != null ||
      partial.musicVolume != null ||
      partial.fightMusicEnabled != null ||
      partial.fightMusicVolume != null
    ) {
      gameAudio.applyPlayerSettings({
        masterVolume: next.masterVolume,
        sfxVolume: next.sfxVolume,
        musicVolume: next.musicVolume,
        fightMusicEnabled: next.fightMusicEnabled,
        fightMusicVolume: next.fightMusicVolume,
      });
      void gameAudio.unlock();
    }
  };

  const markNavAt = useCallback(
    (clientX: number, clientY: number) => {
      if (!onNavWaypointChange || !frameRef.current) return;
      const wp = screenToWorldOnMap(
        frameRef.current,
        clientX,
        clientY,
        zoomRef.current,
        panRef.current,
        expandedRef.current,
        view.worldSize,
      );
      onNavWaypointChange(wp);
      void gameAudio.armUi().then(() => gameAudio.playUi("confirm"));
    },
    [onNavWaypointChange, view.worldSize],
  );

  const clearNav = useCallback(() => {
    onNavWaypointChange?.(null);
  }, [onNavWaypointChange]);

  const tacMapProps: Omit<TacMapProps, "expanded" | "toolbarExtra"> = {
    frameRef,
    layerRef,
    zoom,
    pan,
    view,
    places,
    jet,
    jetPct,
    hoverPoi,
    setHoverPoi,
    nearName: near?.name ?? null,
    visibleKm,
    onDoubleClick: (e) => {
      e.preventDefault();
      if (zoom > 1.05) resetView();
      else focusJet(2.6);
    },
    bumpZoom,
    focusJet,
    resetView,
    onToggleExpand: toggleExpand,
    navWaypoint,
    strikeTargets,
    ...(onNavWaypointChange
      ? { onMarkNav: markNavAt, onClearNav: clearNav }
      : {}),
  };

  const bg = (
    <div className="game-overlay__bg" aria-hidden="true">
      <img
        className="game-overlay__bg-img"
        src="/ui/title_bg.jpg"
        alt=""
        decoding="async"
      />
      <div className="game-overlay__veil pz-veil" />
    </div>
  );

  const toggleSound = () => {
    void gameAudio.toggleUi().then(setSoundOn);
  };

  return (
    <div ref={rootRef} className="pause-root">
      {!mapExpanded ? (
        <div className="game-overlay game-overlay--pause pz" id="pause-overlay">
          {bg}
          <div className="pz-shell">
            <header className="pz-top">
              <div className="pz-top__id">
                <p className={`pz-top__kicker${live ? " is-live" : ""}`}>
                  <span className="pz-top__dot" aria-hidden />
                  {live
                    ? "Partida ao vivo · o combate continua"
                    : "Sistema em espera · tempo congelado"}
                </p>
                <h2 className="pz-top__title">Pausa</h2>
              </div>
              <div className="pz-top__tags">
                {modeLabel ? (
                  <span className="pz-tag pz-tag--mode">{modeLabel}</span>
                ) : null}
                {level != null ? (
                  <span className="pz-tag">
                    <em>NÍVEL</em>
                    {level}
                  </span>
                ) : null}
                <span className="pz-tag">
                  <em>MAPA</em>
                  {view.title}
                </span>
              </div>
            </header>

            <div className="pz-body">
              <div className="pz-panel pz-panel--map">
                <TacMap {...tacMapProps} expanded={false} />
              </div>

              <nav className="pz-menu" aria-label="Menu de pausa">
                <button
                  type="button"
                  className="pz-resume"
                  data-sfx="confirm"
                  onClick={onResume}
                >
                  <span className="pz-resume__txt">
                    <span className="pz-resume__k">Voltar ao combate</span>
                    <span className="pz-resume__t">Retomar voo</span>
                  </span>
                  <kbd className="pz-kbd pz-kbd--light">Esc</kbd>
                </button>

                <div className="pz-list">
                  <button
                    type="button"
                    className="pz-item"
                    data-sfx="select"
                    onClick={toggleExpand}
                  >
                    <span className="pz-item__ico" aria-hidden>
                      <RailIcon name="expand" />
                    </span>
                    <span className="pz-item__txt">
                      <span className="pz-item__t">Mapa tático</span>
                      <span className="pz-item__d">
                        Tela cheia{onNavWaypointChange ? " · marcar waypoint" : ""}
                      </span>
                    </span>
                    <kbd className="pz-kbd">F</kbd>
                  </button>
                  <button
                    type="button"
                    className="pz-item"
                    data-sfx="select"
                    onClick={() => setConfigOpen(true)}
                  >
                    <span className="pz-item__ico" aria-hidden>
                      <svg viewBox="0 0 16 16" width="14" height="14">
                        <path
                          d="M2 4h7M13 4h1M2 12h1M7 12h7M9 2.5v3M5 10.5v3"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                        />
                      </svg>
                    </span>
                    <span className="pz-item__txt">
                      <span className="pz-item__t">Configurações</span>
                      <span className="pz-item__d">Áudio, mira, flares e gráficos</span>
                    </span>
                    <span className="pz-item__go" aria-hidden>
                      ›
                    </span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={soundOn}
                    className={`pz-item pz-item--sound${soundOn ? " is-on" : ""}`}
                    onClick={toggleSound}
                  >
                    <span className="pz-item__ico" aria-hidden>
                      <svg viewBox="0 0 16 16" width="14" height="14">
                        <path
                          d={
                            soundOn
                              ? "M2 6h3l4-3v10l-4-3H2zM11.5 5.5a3.5 3.5 0 0 1 0 5M13.5 3.5a6.3 6.3 0 0 1 0 9"
                              : "M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4"
                          }
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </span>
                    <span className="pz-item__txt">
                      <span className="pz-item__t">Som</span>
                      <span className="pz-item__d">
                        {soundOn ? "Ligado" : "Mudo"} · música e efeitos
                      </span>
                    </span>
                    <span className="cx-switch__track pz-item__switch" aria-hidden>
                      <span className="cx-switch__thumb" />
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  className="pz-item pz-item--danger"
                  data-sfx="deny"
                  onClick={() => setAbandonOpen(true)}
                >
                  <span className="pz-item__ico" aria-hidden>
                    <svg viewBox="0 0 16 16" width="14" height="14">
                      <path
                        d="M6 2H2.5v12H6M10 4.5L13.5 8 10 11.5M13.5 8H6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                      />
                    </svg>
                  </span>
                  <span className="pz-item__txt">
                    <span className="pz-item__t">Abandonar partida</span>
                    <span className="pz-item__d">Sem a recompensa desta partida</span>
                  </span>
                </button>
              </nav>
            </div>

            <footer className="pz-keys" aria-label="Atalhos">
              <span><kbd className="pz-kbd">Esc</kbd> Retomar</span>
              <span><kbd className="pz-kbd">F</kbd> Mapa em tela cheia</span>
              <span>
                <kbd className="pz-kbd">+</kbd>
                <kbd className="pz-kbd">−</kbd> Zoom
              </span>
              <span><kbd className="pz-kbd">0</kbd> Enquadrar</span>
              <span><kbd className="pz-kbd">2× clique</kbd> Centrar no jato</span>
            </footer>
          </div>
        </div>
      ) : (
        <div
          className="game-overlay game-overlay--pause game-overlay--map-expand pz"
          id="pause-map-expand"
        >
          {bg}
          <div className="pause-map-expand-shell">
            <TacMap
              {...tacMapProps}
              expanded
              toolbarExtra={
                <>
                  <button
                    type="button"
                    className="pz-btn"
                    data-sfx="select"
                    onClick={toggleExpand}
                  >
                    <RailIcon name="collapse" />
                    Recolher
                    <kbd className="pz-kbd">F</kbd>
                  </button>
                  <button
                    type="button"
                    className="pz-btn pz-btn--cta"
                    data-sfx="confirm"
                    onClick={onResume}
                  >
                    Retomar voo
                  </button>
                </>
              }
            />
          </div>
        </div>
      )}

      {configOpen ? (
        <div className="game-overlay game-overlay--pause pz pz--modal" id="config-overlay">
          {bg}
          <section
            className="pz-dialog pz-dialog--cfg"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pz-cfg-title"
          >
            <header className="pz-dialog__head">
              <p className="pz-dialog__kicker">Pausa · ajustes rápidos</p>
              <h3 className="pz-dialog__title" id="pz-cfg-title">
                Configurações
              </h3>
            </header>

            <div className="pz-cfg">
              <p className="pz-cfg__group">Áudio</p>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Volume geral
                  <span className="pz-cfg__hint">Saída de todo o jogo</span>
                </span>
                <Range
                  value={masterPct}
                  min={0}
                  max={100}
                  label="Volume geral"
                  display={`${masterPct}%`}
                  onChange={(v) => patch({ masterVolume: v / 100 })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Efeitos
                  <span className="pz-cfg__hint">Motor, armas e interface</span>
                </span>
                <Range
                  value={sfxPct}
                  min={0}
                  max={100}
                  label="Volume dos efeitos"
                  display={`${sfxPct}%`}
                  onChange={(v) => patch({ sfxVolume: v / 100 })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Música de combate
                  <span className="pz-cfg__hint">Trilha durante a partida</span>
                </span>
                <Switch
                  on={settings.fightMusicEnabled}
                  label="Música de combate"
                  onToggle={() =>
                    patch({ fightMusicEnabled: !settings.fightMusicEnabled })
                  }
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Volume da música
                  <span className="pz-cfg__hint">Trilha de combate</span>
                </span>
                <Range
                  value={fightMusicPct}
                  min={0}
                  max={100}
                  label="Volume da música de combate"
                  display={`${fightMusicPct}%`}
                  disabled={!settings.fightMusicEnabled}
                  onChange={(v) => patch({ fightMusicVolume: v / 100 })}
                />
              </div>

              <p className="pz-cfg__group">Controle e combate</p>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Sensibilidade do mouse
                  <span className="pz-cfg__hint">Olhar e câmera livre</span>
                </span>
                <Range
                  value={sensPct}
                  min={35}
                  max={200}
                  label="Sensibilidade do mouse"
                  display={`${sensPct}%`}
                  onChange={(v) => patch({ mouseSens: v / 100 })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Flares
                  <span className="pz-cfg__hint">X dispara · auto com míssil chegando</span>
                </span>
                <Seg<FlareMode>
                  value={settings.flareMode}
                  label="Modo de flares"
                  options={[
                    ["manual", "Manual", FLARE_MODE_LABEL.manual],
                    ["auto", "Auto", FLARE_MODE_LABEL.auto],
                    ["both", "Ambos", FLARE_MODE_LABEL.both],
                  ]}
                  onPick={(id) => patch({ flareMode: id })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Mira AR-SOLO
                  <span className="pz-cfg__hint">Desligada: mira normal no nariz</span>
                </span>
                <Seg<"on" | "off">
                  value={settings.groundAim ? "on" : "off"}
                  label="Mira AR-SOLO"
                  options={[
                    ["on", "Ligada"],
                    ["off", "Desligada"],
                  ]}
                  onPick={(id) => patch({ groundAim: id === "on" })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Mira no mouse
                  <span className="pz-cfg__hint">Armas apontam para o cursor</span>
                </span>
                <Seg<"on" | "off">
                  value={settings.mouseAim ? "on" : "off"}
                  label="Mira no mouse"
                  options={[
                    ["on", "Ligada"],
                    ["off", "Desligada"],
                  ]}
                  onPick={(id) => patch({ mouseAim: id === "on" })}
                />
              </div>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Killcam
                  <span className="pz-cfg__hint">Replay da baixa no TvT</span>
                </span>
                <Seg<"on" | "off">
                  value={settings.killcam ? "on" : "off"}
                  label="Killcam"
                  options={[
                    ["on", "Ligada"],
                    ["off", "Desligada"],
                  ]}
                  onPick={(id) => patch({ killcam: id === "on" })}
                />
              </div>

              <p className="pz-cfg__group">Gráficos</p>
              <div className="pz-cfg__row">
                <span className="pz-cfg__label">
                  Qualidade
                  <span className="pz-cfg__hint">Vale a partir do próximo voo</span>
                </span>
                <Seg<QualityProfile>
                  value={settings.quality}
                  label="Qualidade gráfica"
                  options={[
                    ["low", "Baixa"],
                    ["medium", "Média"],
                    ["high", "Alta"],
                    ["ultra", "Ultra"],
                  ]}
                  onPick={(id) => patch({ quality: id })}
                />
              </div>
            </div>

            <footer className="pz-dialog__foot">
              <span className="pz-dialog__note">Salvo automaticamente</span>
              <button
                type="button"
                className="pz-btn pz-btn--cta"
                data-sfx="confirm"
                onClick={() => setConfigOpen(false)}
              >
                Voltar
                <kbd className="pz-kbd pz-kbd--light">Esc</kbd>
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {abandonOpen ? (
        <div className="game-overlay game-overlay--pause pz pz--modal" id="abandon-overlay">
          {bg}
          <section
            className="pz-dialog pz-dialog--warn"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pz-ab-title"
          >
            <header className="pz-dialog__head">
              <p className="pz-dialog__kicker">Confirmação</p>
              <h3 className="pz-dialog__title" id="pz-ab-title">
                Abandonar partida?
              </h3>
            </header>
            <ul className="pz-stakes">
              <li className="pz-stake pz-stake--lose">
                <b>Você perde</b>
                <span>A recompensa desta partida — o XP da missão.</span>
              </li>
              <li className="pz-stake pz-stake--keep">
                <b>Fica com você</b>
                <span>XP, Dashi Coins e itens que já estão no seu perfil.</span>
              </li>
            </ul>
            <footer className="pz-dialog__foot pz-dialog__foot--split">
              <button
                type="button"
                className="pz-btn pz-btn--danger"
                data-sfx="deny"
                onClick={onMenu}
              >
                Sair sem recompensa
              </button>
              <button
                type="button"
                className="pz-btn pz-btn--cta"
                data-sfx="confirm"
                autoFocus
                onClick={() => setAbandonOpen(false)}
              >
                Continuar voando
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
});
