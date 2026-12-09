import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadPublishedSkins } from "./api/publishedSkins";
import { loadPublishedCosmetics } from "./api/publishedCosmetics";
import "./styles.css";
import "./reestilo-ds.css";
import "./reestilo-telas.css";
import "./hud.css";
import "./pause.css";
import "./notice.css";
import "./pilot-chip.css";
import "./briefing.css";
import "./cockpit.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("#root missing");
}

// Skins de textura publicadas no painel (loja): registra antes do hangar abrir.
loadPublishedSkins();
// Molduras publicadas (retratos dos pilotos).
loadPublishedCosmetics();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      /* shell PWA optional */
    });
  });
}
