import { useEffect, useState } from "react";
import { loadApiToken } from "../api/economyClient";
import "./ops-entry.css";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");

/**
 * Cartão "Painel de operações" na Config › Conta. Só aparece se o servidor
 * confirmar que esta conta é operadora (GET /admin/me); para os demais não
 * existe nem o botão.
 */
export function OpsEntry({ online }: { online: boolean }) {
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    const token = loadApiToken();
    if (!online || !token) {
      setAdmin(false);
      return;
    }
    let alive = true;
    fetch(`${API_BASE}/admin/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => alive && setAdmin(r.ok))
      .catch(() => alive && setAdmin(false));
    return () => {
      alive = false;
    };
  }, [online]);

  if (!admin) return null;
  return (
    <a className="ops-entry" href="/ops.html" target="_blank" rel="noopener" data-sfx="confirm">
      <span className="ops-entry__icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="22" height="22">
          <path fill="currentColor" d="M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z" />
        </svg>
      </span>
      <span className="ops-entry__body">
        <span className="ops-entry__kicker">Acesso de operador</span>
        <span className="ops-entry__title">Painel de operações</span>
        <span className="ops-entry__sub">Missões, temporadas, eventos, loja, correio e telemetria.</span>
      </span>
      <span className="ops-entry__go" aria-hidden>
        Abrir ›
      </span>
    </a>
  );
}
