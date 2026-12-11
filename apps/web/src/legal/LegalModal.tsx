import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LEGAL_VERSION } from "@afd/economy";
import { LEGAL_DOCS, type LegalDocId } from "./documents";
import "./legal.css";

const TABS: [LegalDocId, string][] = [
  ["terms", "Termos"],
  ["privacy", "Privacidade"],
  ["purchases", "Compras"],
  ["credits", "Créditos"],
];

function LegalDialog({ initial, onClose }: { initial: LegalDocId; onClose: () => void }) {
  const [id, setId] = useState(initial);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const doc = LEGAL_DOCS[id];

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prev?.focus();
    };
  }, [onClose]);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [id]);

  return (
    <div className="lgl" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="lgl__card panel panel--solid" role="dialog" aria-modal="true" aria-labelledby="lgl-title">
        <span className="panel__corners panel__corners--solid" aria-hidden="true" />
        <header className="lgl__head">
          <div>
            <p className="lgl__kicker">VERSÃO {LEGAL_VERSION.split("-").reverse().join("/")}</p>
            <h2 className="lgl__title" id="lgl-title">
              {doc.title}
            </h2>
          </div>
          <button ref={close} type="button" className="btn btn--ghost btn--sm" data-sfx="select" onClick={onClose}>
            Fechar
          </button>
        </header>
        <nav className="lgl__tabs" aria-label="Documentos">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`lgl__tab${id === key ? " is-on" : ""}`}
              aria-current={id === key}
              data-sfx="select"
              onClick={() => setId(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="lgl__body" ref={body} tabIndex={0}>
          {doc.sections.map((s) => (
            <section key={s.heading}>
              <h3>{s.heading}</h3>
              {s.text.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LegalModal(props: { initial: LegalDocId; onClose: () => void }) {
  return createPortal(<LegalDialog {...props} />, document.body);
}

/** Texto clicável que abre um documento. */
export function LegalLink({ doc, children }: { doc: LegalDocId; children: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="lgl-link" data-sfx="select" onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? <LegalModal initial={doc} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
