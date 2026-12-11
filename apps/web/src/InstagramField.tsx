import { useEffect, useState, type FormEvent } from "react";
import { instagramUrl, normalizeInstagram } from "@afd/economy";
import { ApiError, fetchInstagram, saveInstagram, type MyInstagram } from "./api/economyClient";
import { InstagramIcon } from "./InstagramIcon";
import "./instagram.css";

type State = { kind: "hidden" } | { kind: "guest" } | { kind: "ready"; link: MyInstagram | null };

function errorText(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "";
  if (code === "invalid_instagram") return "Esse não parece um @ válido.";
  if (code === "instagram_blocked") return "Este @ foi removido pela moderação.";
  if (code === "network") return "Sem conexão com o servidor.";
  return "Não foi possível salvar. Tente novamente.";
}

/** @ do Instagram no Perfil: opcional e oculto até o piloto escolher mostrar. */
export function InstagramField({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "hidden" });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchInstagram(token)
      .then((link) => !cancelled && setState({ kind: "ready", link }))
      .catch((e: unknown) => {
        // Qualquer outra falha esconde o campo: ele é só um extra do perfil.
        if (!cancelled) setState({ kind: e instanceof ApiError && e.code === "account_required" ? "guest" : "hidden" });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state.kind === "hidden") return null;
  if (state.kind === "guest") {
    return <p className="pf-ig pf-ig__hint">Crie uma conta com e-mail para vincular seu Instagram.</p>;
  }
  const { link } = state;

  async function send(handle: string | null, isPublic: boolean) {
    setBusy(true);
    setError(null);
    try {
      setState({ kind: "ready", link: await saveInstagram(token, handle, isPublic) });
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const handle = normalizeInstagram(draft);
    if (!handle) {
      setError(errorText(new ApiError("invalid_instagram")));
      return;
    }
    void send(handle, show);
  }

  function open() {
    setDraft(link?.handle ?? "");
    setShow(link?.public ?? false);
    setError(null);
    setEditing(true);
  }

  if (link?.blocked) {
    return <p className="pf-ig pf-ig__hint">Seu Instagram foi removido pela moderação. Fale com o suporte pelo feedback.</p>;
  }

  if (editing) {
    return (
      <form className="pf-ig pf-ig__form" onSubmit={submit}>
        <label className="pf-edit__label" htmlFor="profile-instagram">
          Seu Instagram (opcional)
        </label>
        <div className="pf-ig__row">
          <span className="pf-ig__at" aria-hidden>
            @
          </span>
          <input
            id="profile-instagram"
            className="pf-ig__input"
            value={draft}
            placeholder="seu_usuario"
            maxLength={80}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            disabled={busy}
            onChange={(e) => setDraft(e.target.value.replace(/^\s*@/, ""))}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
            }}
          />
        </div>
        <label className="pf-ig__check">
          <input type="checkbox" checked={show} disabled={busy} onChange={(e) => setShow(e.target.checked)} />
          Mostrar no ranking para outros pilotos
        </label>
        <div className="pf-ig__actions">
          <button type="submit" className="hg-cta pf-edit__save" data-sfx="select" disabled={busy}>
            {busy ? "Salvando…" : "Salvar"}
          </button>
          <button type="button" className="hg-ghost" disabled={busy} onClick={() => setEditing(false)}>
            Cancelar
          </button>
          {link ? (
            <button type="button" className="pf-ig__remove" disabled={busy} onClick={() => void send(null, false)}>
              Desvincular
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="pf-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="pf-ig__hint">Usamos só o @, sem acessar sua conta do Instagram. Você pode apagar quando quiser.</p>
        )}
      </form>
    );
  }

  return (
    <div className="pf-ig pf-ig__view">
      {link ? (
        <>
          <a className="pf-ig__link" href={instagramUrl(link.handle)} target="_blank" rel="noopener noreferrer">
            <InstagramIcon />@{link.handle}
          </a>
          <span className={`pf-ig__state${link.public ? " is-public" : ""}`}>{link.public ? "Visível no ranking" : "Oculto"}</span>
        </>
      ) : null}
      <button type="button" className="pf-id__edit" data-sfx="select" onClick={open}>
        {link ? (
          "Editar"
        ) : (
          <>
            <InstagramIcon />
            Vincular Instagram
          </>
        )}
      </button>
    </div>
  );
}
