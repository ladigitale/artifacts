/**
 * `fonts` d’un document : familles Google Fonts (noms uniquement, jamais d’URL),
 * chargées dans <head> pour être utilisables dans tout le shadow DOM.
 * Même règle que le validateur API (ArtifactDocumentValidator::FONT_SPEC).
 */
import themeFontsCss from "../css/fonts.css?raw";

const LINK_ID = "artifact-doc-fonts";
const MAX_FONTS = 4;
const FONT_SPEC =
  /^[A-Z][A-Za-z0-9]*( [A-Z0-9][A-Za-z0-9]*){0,4}(:(ital,)?wght@[0-9;,]{1,40}|:ital@[01;,]{1,10})?$/;

/** URL Google Fonts des `fonts` du document (familles valides, 4 au plus), ou null. Partagée avec le serveur. */
export function docFontsHref(fonts: unknown): string | null {
  if (!Array.isArray(fonts)) return null;
  const families = fonts
    .filter((f): f is string => typeof f === "string" && f.length <= 80 && FONT_SPEC.test(f))
    .slice(0, MAX_FONTS);
  if (!families.length) return null;
  const query = families.map((f) => `family=${f.replace(/ /g, "+")}`).join("&");
  return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

/**
 * Feuille de polices dans <head> sous `id`. Déjà là avec la même URL (posée par la page du serveur, `fontHead`) :
 * gardée telle quelle, sans retrait ni rechargement qui ferait revenir un instant la police de repli.
 */
function placeFontLink(id: string, href: string | null): void {
  const existing = document.getElementById(id);
  if (href && existing instanceof HTMLLinkElement && existing.href === new URL(href).href) return;
  existing?.remove();
  if (!href) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

export function applyDocFonts(fonts: unknown): void {
  placeFontLink(LINK_ID, docFontsHref(fonts));
}

/**
 * `fontFiles` d’un document : polices .woff2 fournies en assets (variables comprises). Le serveur a déjà remplacé
 * `@asset:nom.woff2` par l’URL publique de l’asset ; on n’accepte ici que du http(s) sans caractère qui sortirait
 * d’un `url("…")`. Les polices sont ajoutées via l’API FontFace (jamais de CSS construit à la main).
 * Même règles que le validateur API (ArtifactDocumentValidator::validateFontFiles).
 */
const MAX_FONT_FILES = 4;
const FAMILY_SPEC = /^[A-Za-z][A-Za-z0-9 ]{0,39}$/;
const WEIGHT_SPEC = /^[1-9]00( [1-9]00)?$/;
const SAFE_URL = /^https?:\/\/[^\s"'()\\<>]+$/;
const added: FontFace[] = [];

export function applyDocFontFiles(files: unknown): void {
  while (added.length) document.fonts.delete(added.pop() as FontFace);
  if (!Array.isArray(files) || typeof FontFace === "undefined") return;
  for (const f of files.slice(0, MAX_FONT_FILES)) {
    if (!f || typeof f !== "object") continue;
    const {family, src, weight, style} = f as Record<string, unknown>;
    if (typeof family !== "string" || !FAMILY_SPEC.test(family)) continue;
    if (typeof src !== "string" || !SAFE_URL.test(src)) continue; // « @asset:… » non résolu : ignoré
    const descriptors: FontFaceDescriptors = {display: "swap"};
    if (typeof weight === "string" && WEIGHT_SPEC.test(weight)) descriptors.weight = weight;
    if (style === "normal" || style === "italic") descriptors.style = style;
    const face = new FontFace(family, `url("${src}") format("woff2")`, descriptors);
    added.push(face);
    document.fonts.add(face);
    face.load().catch(() => {
      // Police inaccessible (privée, CSP, réseau) : le texte garde la police de repli.
    });
  }
}

/**
 * Familles des thèmes Tadaaa (`fonts.css`) citées par un document : longtemps préchargées pour toutes les
 * pages, elles ne le sont plus que si le document les nomme (un style `font-family:'Bangers'` par exemple).
 * DM Sans et Bricolage Grotesque, polices de l'interface, restent chargées par `base-fonts.css`.
 */
const THEME_LINK_ID = "artifact-theme-fonts";
const BASE_FAMILIES = new Set(["DM Sans", "Bricolage Grotesque"]);
const THEME_SPECS: [name: string, spec: string][] = [
  ...(themeFontsCss.match(/family=[^&"]+/g) ?? []).map((m) => {
    const spec = m.slice("family=".length);
    return [spec.split(":")[0].replace(/\+/g, " "), spec] as [string, string];
  }),
].filter(([name]) => !BASE_FAMILIES.has(name));

/** Familles de thème nommées dans le document (recherche textuelle, sensible à la casse). */
export function themeFamiliesIn(doc: unknown): string[] {
  if (!doc || typeof doc !== "object") return [];
  let text = "";
  try {
    text = JSON.stringify(doc);
  } catch {
    return [];
  }
  // Une famille déjà chargée par `fonts` n'est pas redemandée : deux feuilles déclareraient la même famille deux
  // fois (faces en double, la seconde jamais chargée).
  const own = new Set(
    (Array.isArray((doc as {fonts?: unknown}).fonts) ? ((doc as {fonts: unknown[]}).fonts) : [])
      .filter((f): f is string => typeof f === "string")
      .map((f) => f.split(":")[0].trim().toLowerCase()),
  );
  return THEME_SPECS.filter(([name]) => text.includes(name) && !own.has(name.toLowerCase())).map(([, spec]) => spec);
}

/** URL Google Fonts des familles de thème nommées dans le document, ou null. Partagée avec le serveur. */
export function themeFamiliesHref(doc: unknown): string | null {
  const specs = themeFamiliesIn(doc);
  return specs.length ? `https://fonts.googleapis.com/css2?${specs.map((s) => `family=${s}`).join("&")}&display=swap` : null;
}

export function applyThemeFamilies(doc: unknown): void {
  placeFontLink(THEME_LINK_ID, themeFamiliesHref(doc));
}

/** URL des `fontFiles` valides du document (mêmes règles qu'`applyDocFontFiles`). */
export function docFontFileUrls(files: unknown): string[] {
  if (!Array.isArray(files)) return [];
  return files
    .slice(0, MAX_FONT_FILES)
    .filter((f): f is Record<string, unknown> => !!f && typeof f === "object")
    .filter((f) => typeof f.family === "string" && FAMILY_SPEC.test(f.family) && typeof f.src === "string" && SAFE_URL.test(f.src))
    .map((f) => f.src as string);
}

const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * Balises <head> des polices du document pour la page servie (rendu serveur) : feuilles Google Fonts sous les
 * mêmes `id` que le viewer (qui les garde, `placeFontLink`) et préchargement des `fontFiles`. Les polices
 * arrivent avec la première image au lieu d'après le JavaScript : plus de saut de typographie.
 */
export function fontHead(doc: unknown): string {
  const d = doc && typeof doc === "object" ? (doc as {fonts?: unknown; fontFiles?: unknown}) : {};
  const sheets = [
    [LINK_ID, docFontsHref(d.fonts)],
    [THEME_LINK_ID, themeFamiliesHref(doc)],
  ].filter((x): x is [string, string] => !!x[1]);
  const files = docFontFileUrls(d.fontFiles);
  const tags: string[] = [];
  if (sheets.length) tags.push('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />');
  for (const [id, href] of sheets) tags.push(`<link id="${id}" rel="stylesheet" href="${attr(href)}" />`);
  for (const src of files) tags.push(`<link rel="preload" as="font" type="font/woff2" href="${attr(src)}" crossorigin />`);
  return tags.join("\n");
}
