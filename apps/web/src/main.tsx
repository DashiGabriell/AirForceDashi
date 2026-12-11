import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { DecalAnchorsDev } from "./dev/DecalAnchors";
import { MedalPreview } from "./dev/MedalPreview";
import { MedalCelebration } from "./medals/MedalCelebration";
import { FeedbackModal } from "./feedback/FeedbackModal";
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

const devPage = new URLSearchParams(window.location.search).get("dev");
const isDevDecals = devPage === "decals";
// Palco para ver o aviso de medalha sem jogar (só no servidor de desenvolvimento).
const isDevMedals = import.meta.env.DEV && devPage === "medals";

// Skins de textura publicadas no painel (loja): registra antes do hangar abrir.
loadPublishedSkins();
// Molduras/emblemas/decalques publicados.
loadPublishedCosmetics();

createRoot(root).render(
  <StrictMode>
    {isDevDecals ? <DecalAnchorsDev /> : isDevMedals ? <MedalPreview /> : <App />}
    <MedalCelebration />
    <FeedbackModal />
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      /* shell PWA optional */
    });
  });
}
