/**
 * Rendu serveur des pages de l'app (hors pages d'artefact), affiché par Tadaaa (`/api/public/artifacts/_app`)
 * jusqu'à ce que la page du viewer soit prête (`main.ts`) :
 * - `/` : l'accueil avec la sélection publiée de la vitrine (`home.ts`) ;
 * - `/demarrer` : la page « Démarrer » ;
 * - `/admin…`, `/cloud…` : le cadre des pages connectées (barre, navigation, compte) avec le chargement à la
 *   place du contenu, que le viewer lit ensuite avec le jeton du navigateur.
 *
 * Le compte vient du cookie indicateur `artifacts_account` (adresse, sans jeton : `account.ts`), passé par
 * l'API : l'accueil et le cadre s'affichent directement en mode connecté. `/admin…` sans compte : pas de rendu.
 */
import {html, type TemplateResult} from "lit";
import {render} from "@lit-labs/ssr";
import {collectResult} from "@lit-labs/ssr/lib/render-result.js";
import {setServerAccount} from "../app/cloud/account";
import {setEmbedApiBase} from "../app/cloud/api-base";
import {landingTemplate, type HomeInput} from "./home";
import "../app/components/artifact-onboarding";
import "../app/components/artifact-shell";
import "../app/components/artifact-loader";

/** `account` : adresse du compte (ou `""` si inconnue) d'après le cookie indicateur ; `null` : pas connecté. */
export type AppInput = HomeInput & {path?: unknown; account?: unknown};

/** Pages rendues : chemin → gabarit, et si la page utilise les polices de l'accueil. */
function routeOf(path: string, connected: boolean): {template: () => TemplateResult; artFonts: boolean} | null {
  if (path === "/") return {template: () => html``, artFonts: true};
  if (path === "/demarrer" || path === "/demarrer/") return {template: () => html`<artifact-onboarding></artifact-onboarding>`, artFonts: true};
  const frame = () => html`<artifact-shell><artifact-loader></artifact-loader></artifact-shell>`;
  if (/^\/admin(\/|$)/.test(path)) return connected ? {template: frame, artFonts: false} : null;
  if (/^\/cloud(\/|$)/.test(path)) return {template: frame, artFonts: false};
  return null;
}

const ACCOUNT = /^[^\s<>"'\\\u0000-\u001f]{1,254}$/;

/** HTML de la page, ou `null` si elle n'est pas rendue par le serveur (`artFonts` : polices de l'accueil). */
export async function renderAppPage(input: AppInput): Promise<{html: string; artFonts: boolean} | null> {
  const path = typeof input?.path === "string" && input.path.startsWith("/") ? input.path.split("?")[0] : "/";
  const account = typeof input?.account === "string" ? (input.account === "" || input.account === "1" || ACCOUNT.test(input.account) ? input.account : "") : null;
  const route = routeOf(path, account !== null);
  if (!route) return null;
  const apiBase = typeof input?.apiBase === "string" && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(input.apiBase) ? input.apiBase : null;
  if (apiBase) setEmbedApiBase(apiBase);
  // Composants qui lisent l'adresse de la page à leur création (cadre : section active).
  (globalThis as {location?: unknown}).location = new URL(path, apiBase ?? "https://localhost");
  setServerAccount(account === null ? null : account === "1" ? "" : account);
  try {
    const template = path === "/" ? landingTemplate(input) : route.template();
    return {html: await collectResult(render(template)), artFonts: route.artFonts};
  } finally {
    setServerAccount(null);
  }
}
