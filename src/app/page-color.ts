/**
 * Couleurs de page d'un artefact pour l'attente et le navigateur : fond et encre lus dans le document (racine de
 * la vue, deux niveaux au plus, `background` / `color` en style), sinon le fond relevé à l'écran lors de la visite
 * précédente (mémorisé par slug). Le loader et le fond de `<html>` les prennent tant que l'artefact charge, la
 * couleur `theme-color` du navigateur suit ensuite le fond réellement peint (`app-identity.ts`).
 */

const COLOR = /^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/deg+-]{1,60}\))$/i;
const KEY = "artifacts.pageColor.";

export type PageColors = {bg: string; ink?: string};

function styleColor(style: string, prop: "background" | "color"): string | undefined {
  const re = prop === "color" ? /(?:^|;)\s*color\s*:\s*([^;]+)/i : /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i;
  const v = re.exec(style)?.[1]?.trim().replace(/\s*!important$/, "");
  return v && COLOR.test(v) ? v : undefined;
}

/** Fond (et encre) déclarés en style sur la racine de la vue `viewId` (ou par défaut), ou `null`. */
export function documentPageColors(doc: unknown, viewId?: string | null): PageColors | null {
  const d = doc as {views?: {id?: string; root?: unknown}[]; defaultView?: string} | null;
  const views = Array.isArray(d?.views) ? d!.views : [];
  const view = views.find((v) => v?.id === (viewId || d?.defaultView)) ?? views[0];
  let level: unknown[] = view?.root ? [view.root] : [];
  for (let depth = 0; depth < 3 && level.length; depth++) {
    const next: unknown[] = [];
    for (const n of level.slice(0, 8)) {
      const node = n as {attributes?: {style?: unknown}; nodes?: unknown};
      const style = typeof node?.attributes?.style === "string" ? node.attributes.style : "";
      const bg = style ? styleColor(style, "background") : undefined;
      if (bg) return {bg, ink: styleColor(style, "color")};
      if (Array.isArray(node?.nodes)) next.push(...node.nodes);
    }
    level = next;
  }
  return null;
}

export function rememberedPageColor(slug: string): PageColors | null {
  try {
    const v = localStorage.getItem(KEY + slug);
    return v && COLOR.test(v) ? {bg: v} : null;
  } catch {
    return null;
  }
}

export function rememberPageColor(slug: string, color: string): void {
  try {
    if (COLOR.test(color)) localStorage.setItem(KEY + slug, color);
  } catch {
    /* stockage indisponible */
  }
}

export function forgetPageColor(slug: string): void {
  try {
    localStorage.removeItem(KEY + slug);
  } catch {
    /* stockage indisponible */
  }
}

/** Luminance relative approchée (0 noir, 1 blanc) d'une couleur CSS, ou `null` si elle n'est pas lisible ici. */
function luminance(color: string): number | null {
  let r: number, g: number, b: number;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1];
  if (hex) {
    const full = hex.length < 6 ? hex.split("").map((c) => c + c).join("") : hex;
    [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  } else {
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color);
    if (!m) return null;
    [r, g, b] = [m[1], m[2], m[3]].map(Number);
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Pose fond et encre de page sur `host` (variables lues par `artifact-loader`) ; `null` les retire. */
export function applyPageColors(host: HTMLElement, colors: PageColors | null): void {
  if (!colors) {
    host.style.removeProperty("--artifact-page-bg");
    host.style.removeProperty("--artifact-page-ink");
    return;
  }
  const l = luminance(colors.bg);
  const ink = colors.ink ?? (l === null ? null : l < 0.5 ? "#f2efe8" : "#17130e");
  host.style.setProperty("--artifact-page-bg", colors.bg);
  if (ink) host.style.setProperty("--artifact-page-ink", ink);
  else host.style.removeProperty("--artifact-page-ink");
}
