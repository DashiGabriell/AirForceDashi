import { useCallback, useEffect, useState } from "react";
import { instagramUrl, type InstagramAction, type InstagramAdminRow } from "@afd/economy";
import { opsApi, opsErrorText } from "./api";
import type { Ctx } from "./Sections";
import { Empty, PageHead, Panel, relTime } from "./ui";

const DONE: Record<InstagramAction, string> = {
  block: "Instagram removido e travado para este piloto.",
  unblock: "Piloto liberado. O @ volta oculto até ele mostrar de novo.",
  dismiss: "Denúncias descartadas.",
};

export function InstagramPage({ ctx, onOpen }: { ctx: Ctx; onOpen: (playerId: string) => void }) {
  const [rows, setRows] = useState<InstagramAdminRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows((await opsApi.instagram()).rows);
    } catch (e) {
      setError(opsErrorText(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (playerId: string, action: InstagramAction) => {
    setBusy(true);
    try {
      await opsApi.moderateInstagram(playerId, action);
      ctx.toast(DONE[action]);
      await load();
    } catch (e) {
      ctx.toast(opsErrorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const reported = rows?.filter((r) => r.reports > 0).length ?? 0;

  return (
    <>
      <PageHead
        kicker="Jogadores · moderação"
        title="Instagram"
        sub="Os @ vinculados pelos pilotos, os denunciados primeiro. A posse da conta não é verificada."
      />
      <Panel title="Vinculados" meta={rows ? `${rows.length} contas · ${reported} denunciadas` : "carregando"}>
        {error ? (
          <Empty title="Não foi possível abrir">{error}</Empty>
        ) : !rows ? (
          <div className="ops-spin" aria-label="Carregando" />
        ) : rows.length === 0 ? (
          <Empty title="Ninguém ainda">Nenhum piloto vinculou o Instagram.</Empty>
        ) : (
          <div className="ops-table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Instagram</th>
                  <th>Piloto</th>
                  <th className="num">Denúncias</th>
                  <th>Estado</th>
                  <th>Quando</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.playerId}>
                    <td>
                      <a className="ops-cell-title" href={instagramUrl(r.handle)} target="_blank" rel="noopener noreferrer">
                        @{r.handle}
                      </a>
                    </td>
                    <td>
                      <button type="button" className="ops-chip" onClick={() => onOpen(r.playerId)}>
                        {r.callsign.toUpperCase()}
                      </button>
                    </td>
                    <td className="num">{r.reports || "—"}</td>
                    <td>
                      <span className={`ops-pill ops-pill--${r.blocked ? "hot" : r.public ? "live" : "off"}`}>
                        {r.blocked ? "Removido" : r.public ? "Visível" : "Oculto"}
                      </span>
                    </td>
                    <td>{relTime(r.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="ops-btn ops-btn--ghost"
                        disabled={busy}
                        onClick={() => void act(r.playerId, r.blocked ? "unblock" : "block")}
                      >
                        {r.blocked ? "Liberar" : "Remover"}
                      </button>{" "}
                      {r.reports ? (
                        <button type="button" className="ops-btn ops-btn--ghost" disabled={busy} onClick={() => void act(r.playerId, "dismiss")}>
                          Ignorar denúncias
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
