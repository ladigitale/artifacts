/**
 * Rendu serveur de l'accueil (`/`) : `<artifact-landing>` avec la sélection publiée de la vitrine, affiché
 * par la page d'accueil de Tadaaa (`/api/public/artifacts/_home`) jusqu'à ce que l'accueil du viewer soit prêt
 * (événement `landing-ready`, voir `main.ts`).
 *
 * Entrée : les enregistrements de la collection `vitrine` de `accueil-vitrine` (lecture publique) et les cartes
 * publiques des artefacts de la sélection (première étiquette = catégorie), lus par l'API. Rien n'est chargé ici.
 * Les deux scènes embarquées (pile de mots, aquarium) restent des cadres vides : le viewer les rend.
 */
import {html} from "lit";
import {render} from "@lit-labs/ssr";
import {collectResult} from "@lit-labs/ssr/lib/render-result.js";
import {DEFAULT_SHOWCASE, pickShowcaseRecord, type Showcase} from "../app/featured";
import {setEmbedApiBase} from "../app/cloud/api-base";
import "../app/components/artifact-landing";

/** `apiBase` : adresse de l'API (icônes des cartes), celle qui sert la page. */
export type HomeInput = {records?: unknown; cards?: unknown; apiBase?: unknown};

/** Sélection publiée, sinon celle par défaut (même règle que `loadShowcase`). */
function showcaseOf(records: unknown): Showcase {
  const rec = Array.isArray(records) ? pickShowcaseRecord(records) : null;
  return rec && rec.showcase.items.length ? rec.showcase : DEFAULT_SHOWCASE;
}

/** Catégorie de chaque carte (même règle que `loadCategories`). */
function categoriesOf(cards: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(cards)) return out;
  for (const c of cards as {slug?: unknown; tags?: {name?: unknown}[]}[]) {
    const name = c?.tags?.[0]?.name;
    if (typeof c?.slug === "string" && typeof name === "string" && name.trim()) out.set(c.slug, name.trim().slice(0, 24));
  }
  return out;
}

export async function renderLanding(input: HomeInput): Promise<string> {
  if (typeof input?.apiBase === "string" && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(input.apiBase)) setEmbedApiBase(input.apiBase);
  const showcase = showcaseOf(input?.records);
  const categories = categoriesOf(input?.cards);
  return collectResult(render(html`<artifact-landing .showcase=${showcase} .categories=${categories}></artifact-landing>`));
}
