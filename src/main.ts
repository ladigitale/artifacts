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
import {syncAccountHint} from "./app/cloud/account";

// Bloc statique lisible sans JS (index.html) : l'app prend le relais. Rendu serveur d'un artefact
// (`data-ssr`, page de Tadaaa) : gardé jusqu'à ce que le viewer ait rendu la vue (au plus 15 s) ; de l'accueil
// (`data-ssr="home"`) : jusqu'à ce que l'accueil ait sa vitrine ; d'une page de l'app (`data-ssr="app"` : admin,
// compte, démarrer) : jusqu'à ce que son cadre soit rendu (8 s au plus pour ces deux-là).
const intro = document.getElementById("static-intro");
if (intro?.hasAttribute("data-ssr")) {
  const kind = intro.getAttribute("data-ssr");
  const event = kind === "home" ? "landing-ready" : kind === "app" ? "app-ready" : "artifact-rendered";
  const drop = () => intro.remove();
  window.addEventListener(event, drop, {once: true});
  setTimeout(drop, kind ? 8000 : 15000);
} else intro?.remove();
// Cookie indicateur de connexion (rendu serveur des pages en mode connecté) aligné sur le compte.
syncAccountHint();
registerWebMcpTools();
// Pages d'artefact déjà ouvertes consultables hors ligne (service worker).
registerOfflineWorker();
