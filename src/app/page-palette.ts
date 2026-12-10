/**
 * Palette de page d'un document : le fond qu'il impose à toute la page (`page.background`, sinon le fond du conteneur
 * qui enveloppe la vue) et son encre. Sert au cadre du viewer et du rendu serveur, et à Tadaaa (fond de la page
 * servie, `:root`), pour que les trois s'accordent.
 *
 * Un document qui impose un fond sans redéfinir les jetons Concorde (`--sc-base-content`…) laisse ses composants
 * (boutons non choisis, onglets, champs, texte par défaut) aux couleurs du thème du lecteur : encre sombre sur fond
 * sombre, ou l'inverse. `paletteStyle` pose alors une palette de zone tirée du fond et de l'encre, comme le ferait
 * l'auteur (skill design, « palette d'auteur ») ; un document qui définit ses jetons garde les siens.
 *
 * Seuls comptent un fond uni (hex, rgb/hsl, nom de couleur) de `page.background` ou d'un conteneur de page : le seul
 * élément HTML au premier niveau de la vue, ou un conteneur qui prend la hauteur de l'écran. Ni carte intérieure,
 * ni dégradé, ni `var(--sc-…)` (qui suit déjà le thème), ni fond d'icône.
 */
import {isPageColor} from "./page-frame";

export type PagePalette = {bg: string; ink: string; dark: boolean; tokens: boolean};

type Node = {tagName?: unknown; attributes?: Record<string, unknown>; libraryKey?: unknown; nodes?: unknown};
type Doc = {
  page?: {background?: unknown};
  defaultView?: unknown;
  views?: {id?: unknown; root?: {nodes?: unknown; library?: Record<string, Node>}}[];
};

const WRAPPERS = new Set(["div", "main", "section", "article", "header"]);
const FULL_HEIGHT = /(?:^|;)\s*(?:min-height|height)\s*:\s*100(?:vh|svh|dvh|lvh|%)|(?:^|;)\s*inset\s*:\s*0(?:px)?\s*(?:;|$)/i;

/** Couleur unie lisible par le navigateur et par nous : ni `var()`, ni dégradé, ni transparence complète. */
function solid(value: string | undefined): string | null {
  const v = value?.trim().replace(/\s*!important$/i, "");
  if (!v || /^var\(|gradient|url\(|^transparent$|^none$|^inherit$|^currentcolor$/i.test(v)) return null;
  return isPageColor(v) && rgb(v) !== null ? v : null;
}

function prop(style: string, name: "background" | "color"): string | undefined {
  const re = name === "color" ? /(?:^|;)\s*color\s*:\s*([^;]+)/i : /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i;
  return re.exec(style)?.[1];
}

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], navy: [0, 0, 128], midnightblue: [25, 25, 112], darkslategray: [47, 79, 79],
  dimgray: [105, 105, 105], gray: [128, 128, 128], silver: [192, 192, 192], ivory: [255, 255, 240], beige: [245, 245, 220],
  linen: [250, 240, 230], whitesmoke: [245, 245, 245], snow: [255, 250, 250], oldlace: [253, 245, 230],
};

/** Composantes RVB d'une couleur unie (hex, rgb(), hsl(), quelques noms), ou null. */
function rgb(color: string): [number, number, number] | null {
  const c = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(c)?.[1];
  if (hex) {
    if (hex.length === 5 || hex.length === 7) return null;
    const full = hex.length <= 4 ? [...hex.slice(0, 3)].map((x) => x + x).join("") : hex.slice(0, 6);
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(c);
  if (fn) {
    const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    if (parts.length > 3 && parseFloat(parts[3]) < (parts[3].endsWith("%") ? 50 : 0.5)) return null;
    if (fn[1].startsWith("rgb")) {
      return parts.slice(0, 3).map((p) => (p.endsWith("%") ? (parseFloat(p) * 255) / 100 : parseFloat(p))) as [number, number, number];
    }
    const h = parseFloat(parts[0]) / 360;
    const s = parseFloat(parts[1]) / 100;
    const l = parseFloat(parts[2]) / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const ch = (t: number) => {
      const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
      const v = u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
      return Math.round(v * 255);
    };
    return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)];
  }
  return NAMED[c] ?? null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: string, b: string): number {
  const la = luminance(rgb(a)!);
  const lb = luminance(rgb(b)!);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function styleOf(node: Node, library: Record<string, Node> | undefined): string {
  const own = typeof node.attributes?.style === "string" ? node.attributes.style : "";
  const lib = typeof node.libraryKey === "string" ? library?.[node.libraryKey]?.attributes?.style : undefined;
  return own || (typeof lib === "string" ? lib : "");
}

function tagOf(node: Node, library: Record<string, Node> | undefined): string {
  const tag = node.tagName ?? (typeof node.libraryKey === "string" ? library?.[node.libraryKey]?.tagName : undefined);
  return typeof tag === "string" ? tag.toLowerCase() : "";
}

export function pagePalette(doc: unknown): PagePalette | null {
  if (!doc || typeof doc !== "object") return null;
  const d = doc as Doc;
  const views = Array.isArray(d.views) ? d.views : [];
  const view = views.find((v) => v?.id === d.defaultView) ?? views[0];
  const library = view?.root?.library;
  const top = (Array.isArray(view?.root?.nodes) ? view.root.nodes : []).filter(
    (n): n is Node => !!n && typeof n === "object",
  );
  const plain = top.filter((n) => WRAPPERS.has(tagOf(n, library)));
  const first = plain[0];
  const style = first ? styleOf(first, library) : "";
  // Conteneur de page : il prend la hauteur de l'écran, ou il est seul et n'a pas l'air d'une carte posée sur la page.
  const wraps =
    !!first && (FULL_HEIGHT.test(style) || (plain.length === 1 && !/(?:^|;)\s*(?:max-width|border-radius)\s*:/i.test(style)));

  const pageBg = solid(typeof d.page?.background === "string" ? d.page.background : undefined);
  const bg = pageBg ?? (wraps ? solid(prop(style, "background")) : null);
  if (!bg) return null;
  const dark = luminance(rgb(bg)!) < 0.18;
  const declared = wraps ? solid(prop(style, "color")) : null;
  // Encre déclarée si elle se lit sur le fond, sinon claire sur fond sombre et sombre sur fond clair.
  const ink = declared && contrast(declared, bg) >= 3 ? declared : dark ? "#f2efe8" : "#17130e";
  const tokens = wraps && /--sc-base-content\s*:/i.test(style);
  return {bg, ink, dark, tokens};
}

/** Part de l'encre dans chaque teinte `--sc-base-N` (proportions du thème Affiche). */
const STEPS: [number, number][] = [
  [50, 5], [100, 11], [200, 20], [300, 33], [400, 52], [500, 66], [600, 76], [700, 86], [800, 93], [900, 100],
];

/**
 * Style du cadre de page (`artifact-bare`) : fond de `page.background`, sinon celui de la palette, et jetons de zone.
 * Le même pour le viewer et le rendu serveur.
 */
export function frameStyle(doc: unknown, background: string): string {
  const p = pagePalette(doc);
  const bg = background || p?.bg || "";
  return (bg ? `background:${bg};` : "") + paletteStyle(p);
}

/**
 * Jetons de zone d'une palette (CSS en ligne, `;` final), vide si le document a les siens. Les variables traversent
 * le shadow DOM des composants : boutons, onglets, menus et champs prennent les couleurs de la page.
 */
export function paletteStyle(p: PagePalette | null): string {
  if (!p || p.tokens) return "";
  const mix = (pct: number) => (pct >= 100 ? p.ink : `color-mix(in oklab,${p.ink} ${pct}%,${p.bg})`);
  return [
    `color-scheme:${p.dark ? "dark" : "light"}`,
    `color:${p.ink}`,
    `--sc-base:${p.bg}`,
    `--sc-base-content:${p.ink}`,
    ...STEPS.map(([n, pct]) => `--sc-base-${n}:${mix(pct)}`),
    `--sc-input-bg:${mix(11)}`,
    `--sc-input-color:${p.ink}`,
    `--sc-input-c:${p.ink}`,
    `--sc-input-border-color:${mix(33)}`,
  ].join(";") + ";";
}
