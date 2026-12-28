/**
 * Rendu serveur (Node) de la première vue d'un artefact : HTML avec Declarative Shadow DOM, affiché
 * par la page d'artefact (`/api/public/artifacts/{slug}/page` de Tadaaa) avant que le viewer ne la remplace.
 *
 * Même DOM que `<sonic-sdui .props=${view.root}>` du viewer (`sduiToTemplate` de Concorde), avec l'état
 * initial des stores (`data.stores.<id>.initial`) et les valeurs des `sonic-jsonata` de la vue (calculées ici,
 * voir `derivations.ts`) ; rien n'est chargé (ni addons creative-stack, ni sources, ni collections) : canvas,
 * 3D et sons arrivent avec le viewer ; les icônes sont téléchargées et placées en ligne (`icons.ts`). Une vue qui n'afficherait aucun texte ni image n'est pas envoyée,
 * ni (sauf `page.ssr: true`) une vue où une scène dessinée dans le navigateur remplit l'écran (`stageIn`) : la page
 * garde alors le chargement du viewer. `page.ssr: false` désactive le rendu serveur.
 * Construit par `yarn build` dans `dist/ssr/ssr.mjs` (autonome, Lit et Lit SSR compris).
 */
import "@lit-labs/ssr/lib/install-global-dom-shim.js";
import {render} from "@lit-labs/ssr";
import {html} from "lit";
import {collectResult} from "@lit-labs/ssr/lib/render-result.js";
import {LitElementRenderer} from "@lit-labs/ssr/lib/lit-element-renderer.js";
import {concordeSsrRenderOptions, resetConcordeServerState} from "@supersoniks/concorde/core/utils/ssr";
import {PublisherManager} from "@supersoniks/concorde/core/utils/PublisherProxy";
import {sduiToTemplate} from "@supersoniks/concorde/core/components/functional/sdui/sdui-template";
import Format from "@supersoniks/concorde/core/utils/Format";
import "../app/concorde-elements";
import {guardDocument} from "../app/sdui-guard";
import {PAGE_DP, VIEW_DP} from "../app/dp-namespace";
import {applySafeTransforms, type TransformMap} from "../app/jsonata-safe";
import {collectDerivations, runDerivations} from "./derivations";
import {installServerIf} from "./server-if";
import {installServerIcons, loadIcons, pendingIcons} from "./icons";
import {resolveDataBindings} from "./data-bind";
import {hasVisibleContent, stageIn} from "./visible";
import type {HomeInput} from "./home";
import {renderAppPage, type AppInput} from "./app";
import "../app/components/artifact-loader";
import {fontHead} from "../app/doc-fonts";
import {frameStyle, pagePalette} from "../app/page-palette";
import {applyClientDefaults} from "./client-defaults";
import {formLayouts, hostStyles, renameStyleTags, reserveHeights} from "./fidelity";
import {pageFrame, paddingClass} from "../app/page-frame";
export {visibleContent, stageIn} from "./visible";
export {iconUrl, safeSvg} from "./icons";

/*
 * Le DOM du serveur n'a pas de `style` : des composants l'écrivent pendant le rendu (`sonic-modal` pose
 * `--sc-_z-index` dans willUpdate), ce qui fait échouer toute la page. Objet neutre par élément : ses
 * valeurs sont perdues côté serveur, le viewer les pose de nouveau.
 */
const elementProto = (globalThis as {HTMLElement?: {prototype: object}}).HTMLElement?.prototype;
if (elementProto && !("style" in elementProto)) {
  const styles = new WeakMap<object, CSSStyleDeclaration>();
  const neutral = (): CSSStyleDeclaration => {
    const values = new Map<string, string>();
    const api = {
      setProperty: (name: string, value: string | null) => void values.set(name, value ?? ""),
      removeProperty: (name: string) => {
        const old = values.get(name) ?? "";
        values.delete(name);
        return old;
      },
      getPropertyValue: (name: string) => values.get(name) ?? "",
      cssText: "",
    };
    return new Proxy(api, {
      get: (target, key) => (key in target ? target[key as keyof typeof target] : ""),
      set: () => true,
    }) as unknown as CSSStyleDeclaration;
  };
  Object.defineProperty(elementProto, "style", {
    configurable: true,
    get(this: object) {
      let style = styles.get(this);
      if (!style) styles.set(this, (style = neutral()));
      return style;
    },
  });
}

// Mêmes liaisons que le viewer : pas d'évaluation des formats « |… » / « js|… ».
(Format as unknown as {js: (v: string) => string}).js = () => "";
LitElementRenderer.renderOptions.push(concordeSsrRenderOptions);
installServerIf();
installServerIcons();

type StoreDef = {initial?: unknown; dataProvider?: string};
type ViewDef = {id?: string; title?: unknown; hidden?: unknown; root?: unknown; a2ui?: unknown};
type Doc = {data?: {stores?: Record<string, StoreDef>; transforms?: TransformMap}; views?: ViewDef[]; defaultView?: string; page?: {ssr?: unknown; padding?: unknown}};

/** `head` : polices du document pour <head> (`fontHead`), données même sans rendu (le viewer en aura besoin). */
/** `palette` : fond et encre de la page (`page-palette`), pour la page servie (fond de `:root`, cache de chargement). */
type Palette = {bg: string; ink: string} | null;
export type SsrResult = {html: string; view: string; head: string; palette: Palette} | {skipped: string; head?: string; palette?: Palette};


function initialState(def: StoreDef): unknown {
  if (typeof def.initial !== "string") return def.initial ?? {};
  try {
    return JSON.parse(def.initial);
  } catch {
    return {};
  }
}

/**
 * HTML affiché seulement, jamais animé : le viewer rend la vraie vue à côté. Sans cela, les custom elements
 * du rendu (Concorde, puis creative-stack quand ses addons se chargent) s'activeraient dans la page, en
 * double et hors de l'espace de noms du viewer, et l'observateur `data-bind` de Concorde lierait ses
 * attributs. Les balises à tiret deviennent `ssr-<nom>` (jamais définies : le Declarative Shadow DOM
 * s.affiche pareil) et `data-bind` devient `data-ssr-bind` ; les styles et `sonic-form-layout` suivent (`fidelity.ts`).
 */
export function inert(html: string): string {
  return renameStyleTags(reserveHeights(formLayouts(html)))
    .replace(/<(\/?)([a-z][a-z0-9]*-[a-z0-9._-]*)(?=[\s/>])/gi, "<$1ssr-$2")
    .replace(/(\s)data-bind(?=[\s=/>])/g, "$1data-ssr-bind");
}

/** HTML de la vue par défaut, ou `{skipped}` (garde-fou, vue A2UI, pas de vue, `page.ssr: false`, scène, rendu vide). */
export async function renderArtifact(doc: Doc, opts: {lang?: string} = {}): Promise<SsrResult> {
  if (!doc || typeof doc !== "object") return {skipped: "document"};
  if (guardDocument(doc).length) return {skipped: "guard"};
  const head = fontHead(doc);
  const pal = pagePalette(doc);
  const palette = pal ? {bg: pal.bg, ink: pal.ink} : null;
  const views = Array.isArray(doc.views) ? doc.views : [];
  const view = views.find((v) => v?.id === doc.defaultView) ?? views[0];
  if (!view || Array.isArray(view.a2ui) || !view.root || typeof view.root !== "object") return {skipped: "view", head, palette};

  if (doc.page?.ssr === false) return {skipped: "page", head, palette};

  resetConcordeServerState();
  for (const [id, def] of Object.entries(doc.data?.stores ?? {})) {
    if (!def || typeof def !== "object") continue;
    PublisherManager.get(def.dataProvider || id).set(initialState(def));
  }
  seedViewStores(view.root, new Set(Object.entries(doc.data?.stores ?? {}).map(([id, d]) => d?.dataProvider || id)));
  // `data.transforms` (textes, tables calculées) comme `publishTransforms` du viewer ; sans les sources, lues
  // dans le navigateur : une transform qui en dépend ne donne rien ici et reste au viewer.
  for (const [name, value] of Object.entries(await applySafeTransforms({}, doc.data?.transforms))) {
    if (value !== undefined && value !== null) PublisherManager.get(name).set(value);
  }
  PublisherManager.get(VIEW_DP).set({view: view.id ?? ""});
  // Langue du navigateur (Tadaaa la lit dans la requête), comme le viewer la publie.
  if (typeof opts.lang === "string" && /^[a-z]{2}$/.test(opts.lang)) PublisherManager.get(PAGE_DP).set({lang: opts.lang});
  await runDerivations(collectDerivations(view.root));
  resolveDataBindings(view.root);
  applyClientDefaults(view.root);
  const draw = () => collectResult(render(sduiToTemplate(view.root as never, {profile: "safe"})));
  let html = await draw();
  // Rendu serveur ou chargement du viewer : `page.ssr` du document, sinon pas de rendu serveur pour une vue
  // dont une scène dessinée dans le navigateur (canvas, 3D, carte, vidéo, Markdown…) remplit l'écran.
  if (doc.page?.ssr !== true && stageIn(html, String(doc.page?.padding ?? "normal"))) return {skipped: "stage", head, palette};
  // Icônes relevées au premier rendu : chargées, puis placées en ligne par un second rendu.
  if (pendingIcons() && (await loadIcons())) html = await draw();
  if (!hasVisibleContent(html)) return {skipped: "empty", head, palette};
  return {html: inert(await themed(await framed(doc, views, view.id ?? "", html))), view: view.id ?? "", head, palette};
}

/**
 * `sonic-store` posés dans la vue (`id`, `initial` JSON) : leur état initial publié comme ceux de `data.stores`,
 * pour que les `sonic-value` et liaisons qui les lisent s'affichent déjà (« 0 », « — »…). Un store de
 * `data.stores` du même nom garde le sien ; listes et templates restent au viewer.
 */
function seedViewStores(root: unknown, declared: Set<string>): void {
  let seen = 0;
  const walk = (node: unknown): void => {
    if (seen++ > 20_000 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    const n = node as {tagName?: unknown; attributes?: Record<string, unknown>; nodes?: unknown};
    const tag = typeof n.tagName === "string" ? n.tagName.toLowerCase() : "";
    if (tag === "template" || tag === "sonic-list") return;
    const attrs = n.attributes && typeof n.attributes === "object" ? n.attributes : {};
    const id = attrs.id;
    if (tag === "sonic-store" && typeof id === "string" && id && !declared.has(id)) {
      let initial: unknown = attrs.initial;
      if (typeof initial === "string") {
        try {
          initial = JSON.parse(initial);
        } catch {
          initial = undefined;
        }
      }
      if (initial !== undefined && initial !== null) PublisherManager.get(id).set(initial);
    }
    walk(n.nodes);
  };
  walk((root as {nodes?: unknown})?.nodes ?? root);
}

/**
 * `<sonic-theme background color font>` autour du rendu, comme dans `index.html` : ses variables de base (bordures,
 * arrondis, hauteur des champs, ombres : `coreVariables` de Concorde) ne sont définies que là. Sans lui, fieldsets,
 * champs et boutons du rendu serveur perdent bordures et arrondis puis sautent quand le viewer les remplace. Les
 * thèmes de l'app (`themes.css`) visent aussi `ssr-sonic-theme`.
 */
async function themed(inner: string): Promise<string> {
  const theme = await collectResult(render(html`<sonic-theme background color font></sonic-theme>`));
  const end = theme.lastIndexOf("</sonic-theme>");
  return end < 0 ? hostStyles() + inner : theme.slice(0, end) + hostStyles() + inner + theme.slice(end);
}

/**
 * Cadre du viewer autour de la vue (`artifact-viewer` : fond de page, barre des vues avec les attributs que `sonic-menu`
 * pose aux onglets, marges `page.padding`) : la
 * vue rendue ici est à la même place que celle du viewer, rien ne saute quand il la remplace.
 */
async function framed(doc: Doc, views: ViewDef[], current: string, view: string): Promise<string> {
  const frame = pageFrame(doc);
  const tabs = views.filter((v) => v.hidden !== true);
  const nav =
    tabs.length > 1 && frame.nav !== "none"
      ? await collectResult(
          render(html`<nav class="artifact-nav px-3 pt-3 sm:px-4 print:hidden" aria-label="Vues">
            <sonic-menu direction="row" scrollable size="sm">
              ${tabs.map(
                (v) => html`<sonic-menu-item radio formDataProvider=${VIEW_DP} name="view" value=${String(v.id ?? "")}
                  variant="ghost" size="sm" align="left" ?active=${v.id === current}
                  >${String(v.title ?? v.id ?? "")}</sonic-menu-item
                >`,
              )}
            </sonic-menu>
          </nav>`),
        )
      : "";
  const style = frameStyle(doc, frame.background).replace(/"/g, "");
  const bg = style ? ` style="${style}"` : "";
  return `<div class="artifact-bare flex flex-col min-h-full"${bg}>${nav}<div class="artifact-sdui flex-1 min-h-[12rem] ${paddingClass(frame.padding)}">${view}</div></div>`;
}

/**
 * HTML d'une page de l'app (`/`, `/demarrer`, `/admin…`, `/cloud…` : voir `app.ts`), ou `{skipped}` (page non
 * rendue, rendu vide). `head` reste vide : les polices de l'accueil sont servies par le site (base-fonts.css) ;
 * le champ demeure pour les serveurs qui l'attendent.
 */
export async function renderApp(input: AppInput): Promise<{html: string; head: string} | {skipped: string}> {
  resetConcordeServerState();
  const page = await renderAppPage(input ?? {});
  if (!page) return {skipped: "route"};
  if (!hasVisibleContent(page.html)) return {skipped: "empty"};
  return {html: inert(await themed(page.html)), head: ""};
}

/** Accueil (`/`), entrée des déploiements d'avant `renderApp`. */
export function renderHome(input: HomeInput): Promise<{html: string; head: string} | {skipped: string}> {
  return renderApp({...(input ?? {}), path: "/"});
}

/**
 * Attente du viewer (`<artifact-loader>`, formes animées en CSS), pour les pages d'artefact que le serveur ne rend
 * pas (scène, page dessinée par script, document trop lourd ou en échec) : la première image n'est plus vide.
 */
export async function renderLoader(): Promise<{html: string}> {
  resetConcordeServerState();
  return {html: inert(await collectResult(render(html`<artifact-loader></artifact-loader>`)))};
}
