import "./app/router-location-fix";
import "@supersoniks/concorde/theme";
import "@supersoniks/concorde/router";
import "./app/concorde-sdui-runtime";

import {applyTheme, loadStoredThemeId} from "./app/appearance";

// Thème avant le premier rendu (pas de <script> inline : CSP). Même normalisation que le reste.
applyTheme(loadStoredThemeId());

import "./app-router-host";
import {registerWebMcpTools} from "./app/webmcp";
import {registerOfflineWorker} from "./app/offline";

// Bloc statique lisible sans JS (index.html) : l'app prend le relais. Rendu serveur d'un artefact
// (`data-ssr`, page de Tadaaa) : gardé jusqu'à ce que le viewer ait rendu la vue (au plus 15 s) ; de l'accueil
// (`data-ssr="home"`) : jusqu'à ce que l'accueil ait sa vitrine (au plus 8 s).
const intro = document.getElementById("static-intro");
if (intro?.hasAttribute("data-ssr")) {
  const home = intro.getAttribute("data-ssr") === "home";
  const drop = () => intro.remove();
  window.addEventListener(home ? "landing-ready" : "artifact-rendered", drop, {once: true});
  setTimeout(drop, home ? 8000 : 15000);
} else intro?.remove();
registerWebMcpTools();
// Pages d'artefact déjà ouvertes consultables hors ligne (service worker).
registerOfflineWorker();
