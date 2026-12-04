/** Aviso flutuante premium (compra recusada, confirmação…). */
export interface NoticeData {
  tone: "err" | "ok";
  kicker: string;
  title: string;
  detail?: string | undefined;
  /** Saldo x custo: barra de quanto falta. */
  meter?: { have: number; need: number; unit: string } | undefined;
  action?: { label: string; onClick: () => void } | undefined;
}

const fmt = (n: number) => Math.max(0, Math.round(n)).toLocaleString("pt-BR");

/** Tempo padrão na tela (ms); o pai fecha, a barra só mostra o tempo. */
export const NOTICE_MS = 5600;

export function Notice({
  data,
  onClose,
  ms = NOTICE_MS,
}: {
  data: NoticeData;
  onClose: () => void;
  ms?: number;
}) {
  const { tone, kicker, title, detail, meter, action } = data;
  const pct = meter && meter.need > 0 ? Math.min(100, (meter.have / meter.need) * 100) : 0;
  const missing = meter ? meter.need - meter.have : 0;
  return (
    <div
      className={`ntc ntc--${tone}`}
      role={tone === "err" ? "alert" : "status"}
      aria-live={tone === "err" ? "assertive" : "polite"}
      style={{ ["--ntc-ms" as string]: `${ms}ms` }}
    >
      <span className="ntc__ico" aria-hidden>
        <svg viewBox="0 0 24 24" width="20" height="20">
          {tone === "err" ? (
            <path
              d="M12 3 2.5 20h19L12 3Zm0 6v5m0 3v.01"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="m5 12.5 4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
            />
          )}
        </svg>
      </span>
      <div className="ntc__body">
        <span className="ntc__kicker">{kicker}</span>
        <strong className="ntc__title">{title}</strong>
        {meter && missing > 0 ? (
          <>
            <span className="ntc__detail">
              Faltam <b>{fmt(missing)} {meter.unit}</b>
            </span>
            <span className="ntc__meter" aria-hidden>
              <i style={{ width: `${pct}%` }} />
            </span>
            <span className="ntc__meta">
              Saldo {fmt(meter.have)} / {fmt(meter.need)} {meter.unit}
            </span>
          </>
        ) : null}
        {detail ? <span className="ntc__detail ntc__detail--soft">{detail}</span> : null}
      </div>
      <div className="ntc__side">
        {action ? (
          <button type="button" className="ntc__cta" data-sfx="select" onClick={action.onClick}>
            {action.label}
          </button>
        ) : null}
        <button type="button" className="ntc__x" aria-label="Fechar aviso" onClick={onClose}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </div>
      <span className="ntc__timer" aria-hidden />
    </div>
  );
}
