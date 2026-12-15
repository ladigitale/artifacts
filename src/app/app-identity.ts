import {loadApiBaseUrl, normalizeApiBase} from "./cloud/api-base";
import {documentPageColors, forgetPageColor, rememberPageColor} from "./page-color";

/**
 * Identité d'application d'un artefact ouvert en page (jamais en intégration ni en aperçu) : titre de l'onglet,
 * favicon, icône d'écran d'accueil, couleur du navigateur et manifeste d'installation (PWA). Le document les
 * déclare dans `icon` : `{emoji | text, background, color}` ou `{src: "@asset:icone.png"}` (URL déjà résolue).
 * Le manifeste et l'icône SVG sont servis par l'API Tadaaa (`/api/public/artifacts/{slug}/manifest.webmanifest`,
 * `/icon.svg`) : `start_url` = cette page, avec son jeton de lien.
 *
 * Image de page (`document.image`, `{src, alt}` résolu ou capture `og.png` rendue par l'API) : balises `og:*` et
 * `twitter:*` du document remplacées le temps de l'artefact. Les robots d'aperçu de liens, qui n'exécutent pas
 * le viewer, reçoivent les mêmes balises d'une page de partage de l'API (Caddy, `deploy/cohost/artifacts.caddy`).
 */

export type DocIcon = {emoji?: string; text?: string; background?: string; color?: string; src?: string};

const COLOR = /^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/deg+-]{1,60}\)|[a-z]{3,24})$/i;

export function readIcon(doc: unknown): DocIcon | null {
  const v = (doc as {icon?: unknown} | null)?.icon;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const s = (k: string, max: number) => (typeof o[k] === "string" && (o[k] as string).trim() && (o[k] as string).length <= max ? (o[k] as string).trim() : undefined);
  const icon: DocIcon = {emoji: s("emoji", 16), text: s("text", 3), background: s("background", 80), color: s("color", 80), src: s("src", 600)};
  if (icon.background && !COLOR.test(icon.background)) icon.background = undefined;
  if (icon.color && !COLOR.test(icon.color)) icon.color = undefined;
  if (icon.src && !/^https:\/\//.test(icon.src)) icon.src = undefined;
  return icon;
}

/** Image de page imposée par le document (`image.src` déjà résolu en https), sinon `null`. */
export function readPageImage(doc: unknown): {src: string; alt?: string} | null {
  const v = (doc as {image?: unknown} | null)?.image;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.src !== "string" || !/^https:\/\//.test(o.src) || o.src.length > 600) return null;
  return {src: o.src, alt: typeof o.alt === "string" && o.alt.trim() ? o.alt.trim().slice(0, 200) : undefined};
}

const owned: Element[] = [];
/** Balises de partage du site remplacées : contenu d'origine, rendu par `clearAppIdentity`. */
const replaced: {el: Element; content: string | null}[] = [];
let previousTitle: string | null = null;

function head(tag: string, attrs: Record<string, string>): void {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.setAttribute("data-artifact-identity", "");
  document.head.appendChild(el);
  owned.push(el);
}

/** Pose l'identité de l'artefact `slug` (titre, icônes, manifeste) ; `clearAppIdentity` revient à celle d'Artefacts. */
export function applyAppIdentity(slug: string, title: string, doc: unknown, linkToken: string | null, share: {description?: string | null; version?: number} = {}): void {
  if (typeof document === "undefined") return;
  clearAppIdentity(true);
  const icon = readIcon(doc);
  const base = `${normalizeApiBase(loadApiBaseUrl())}/api/public/artifacts/${encodeURIComponent(slug)}`;
  const q = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  // Page servie par la coquille de l'API : son <title> porte déjà celui de l'artefact, le site garde le sien.
  previousTitle ??= document.querySelector<HTMLElement>("title[data-site-title]")?.dataset.siteTitle ?? document.title;
  if (title) document.title = title;
  // Couleur du navigateur de la coquille : celle du viewer (suivie au fil de la page) la remplace.
  document.querySelectorAll('meta[name="theme-color"][data-artifact-page]').forEach((el) => el.remove());
  // Les favicons d'Artefacts restent dans le DOM mais passent après celles de l'artefact.
  document.querySelectorAll('link[rel~="icon"]:not([data-artifact-identity])').forEach((l) => l.setAttribute("data-artifacts-icon", l.getAttribute("rel") ?? "icon"));
  document.querySelectorAll("link[data-artifacts-icon]").forEach((l) => l.setAttribute("rel", "x-icon-off"));
  const iconUrl = icon?.src ?? `${base}/icon.svg${q}`;
  head("link", {rel: "icon", href: iconUrl, ...(icon?.src ? {} : {type: "image/svg+xml"})});
  // iOS ne lit pas de SVG en icône d'écran d'accueil : PNG 180 px rendu ici.
  head("link", {rel: "apple-touch-icon", href: iconUrl});
  void touchIconPng(iconUrl).then((png) => {
    const link = owned.find((el) => el.getAttribute("rel") === "apple-touch-icon");
    if (png && link) link.setAttribute("href", png);
  });
  head("link", {rel: "manifest", href: `${base}/manifest.webmanifest${q}`});
  head("meta", {name: "theme-color", content: icon?.background ?? documentPageColors(doc)?.bg ?? "#111111"});
  followPageColor(slug, icon?.background ?? null);
  head("meta", {name: "apple-mobile-web-app-title", content: (title || slug).slice(0, 30)});
  head("meta", {name: "apple-mobile-web-app-capable", content: "yes"});
  applyShareMeta(base, title || slug, share, readPageImage(doc), linkToken);
}

function applyShareMeta(base: string, title: string, share: {description?: string | null; version?: number}, image: {src: string; alt?: string} | null, linkToken: string | null): void {
  const q = new URLSearchParams({v: String(share.version ?? 0)});
  if (linkToken) q.set("k", linkToken);
  const src = image?.src ?? `${base}/og.png?${q}`;
  const description = (share.description ?? "").trim();
  const values: [string, string, string | undefined][] = [
    ["property", "og:title", title],
    ["property", "og:description", description || undefined],
    ["property", "og:url", location.href],
    ["property", "og:image", src],
    ["property", "og:image:alt", image?.alt ?? title],
    ["property", "og:image:width", image ? undefined : "1200"],
    ["property", "og:image:height", image ? undefined : "630"],
    ["name", "twitter:title", title],
    ["name", "twitter:description", description || undefined],
    ["name", "twitter:image", src],
    ["name", "description", description || undefined],
  ];
  for (const [attr, key, content] of values) {
    const el = document.head.querySelector(`meta[${attr}="${key}"]:not([data-artifact-identity])`);
    if (el) {
      replaced.push({el, content: el.getAttribute("content")});
      if (content === undefined) el.remove();
      else el.setAttribute("content", content);
    } else if (content !== undefined) head("meta", {[attr]: key, content});
  }
}

export function clearAppIdentity(keepPageColor = false): void {
  if (typeof document === "undefined") return;
  stopPageColor(!keepPageColor);
  while (owned.length) owned.pop()!.remove();
  while (replaced.length) {
    const {el, content} = replaced.pop()!;
    if (content !== null) el.setAttribute("content", content);
    if (!el.isConnected) document.head.appendChild(el);
  }
  document.querySelectorAll("link[data-artifacts-icon]").forEach((l) => {
    l.setAttribute("rel", l.getAttribute("data-artifacts-icon") ?? "icon");
    l.removeAttribute("data-artifacts-icon");
  });
  if (previousTitle !== null) document.title = previousTitle;
  previousTitle = null;
  // On quitte l'artefact sans recharger : balises écrites par la coquille de l'API (icône, canonique, partage,
  // couleur de fond, données structurées) retirées, le site n'en a pas d'équivalent à rendre.
  if (!keepPageColor) document.querySelectorAll("[data-artifact-page]").forEach((el) => el.remove());
}

/** PNG 180 × 180 (data:) d'une icône SVG ou image, ou `null` (chargement refusé, canvas indisponible). */
function touchIconPng(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = c.height = 180;
          const ctx = c.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, 180, 180);
          resolve(c.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

/**
 * Couleur du navigateur accordée à l'artefact : sans `icon.background` imposé, le fond de page réellement peint en
 * haut de l'écran (premier fond opaque sous le point qui couvre tout l'écran, à travers les shadow roots) devient
 * `theme-color` (Chrome, Android) et le fond de `<html>` (Safari, qui teinte ses barres d'après la page, et le
 * rebond du défilement). Relevé une fois par seconde, page visible seulement : un jeu qui change de fond d'écran en
 * écran reste accordé, mais une carte, une image ou un bandeau qui passe en haut pendant le défilement ne repeint
 * pas la page ; quand plus aucun fond de page opaque n'est peint, `<html>` reprend le fond du thème.
 */
let colorTimer: ReturnType<typeof setInterval> | null = null;
let previousHtmlBg: string | null = null;
let lastColor = "";
/** Vue rendue (`artifact-rendered`) : avant, l'absence de fond de page ne dit rien de l'artefact. */
let pageRendered = false;
const onRendered = () => {
  pageRendered = true;
};

function opaque(color: string): boolean {
  const m = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!m) return color !== "transparent" && color !== "";
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  return parts.length < 4 || Number(parts[3]) >= 0.9;
}

/** Fond de `<html>` le temps du chargement (couleur de page de l'artefact) ; rendu par `clearAppIdentity`. */
export function setLoadingPageColor(color: string | null): void {
  if (typeof document === "undefined" || !color) return;
  previousHtmlBg ??= document.documentElement.style.backgroundColor;
  document.documentElement.style.backgroundColor = color;
}

/** Tolérance (px) des bords : arrondis de sous-pixel ; à droite, la barre de défilement du viewer en plus. */
const EDGE = 2;
const SCROLLBAR = 20;

/**
 * Le rectangle couvre-t-il tout l'écran ? Seul un tel élément est un fond de page (cadre de l'artefact, écran plein
 * d'un jeu) ; une carte, une image ou un bandeau qui défile sous le haut de l'écran n'en est pas un.
 */
export function coversViewport(r: {left: number; top: number; right: number; bottom: number}, w = window.innerWidth, h = window.innerHeight): boolean {
  return r.left <= EDGE && r.top <= EDGE && r.right >= w - SCROLLBAR && r.bottom >= h - EDGE;
}

/** Fond de page opaque peint au point (x, y), en descendant dans les shadow roots, ou `null`. */
export function paintedBackground(x: number, y: number): string | null {
  let el: Element | null = document.elementFromPoint(x, y);
  for (let i = 0; el?.shadowRoot && i < 32; i++) {
    const inner: Element | null = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  while (el && el !== document.documentElement) {
    const bg = getComputedStyle(el).backgroundColor;
    if (opaque(bg) && coversViewport(el.getBoundingClientRect())) return bg;
    el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null);
  }
  return null;
}

function samplePageColor(slug: string, imposed: string | null): void {
  if (document.visibilityState !== "visible") return;
  const color = paintedBackground(window.innerWidth / 2, 1);
  if (!color) {
    // plus rien d'opaque en haut (bloc sombre aperçu pendant le chargement, écran suivant) : fond du thème. Vue
    // rendue sans fond de page : la couleur mémorisée (posée sur <html> au chargement) ne décrit plus la page.
    if (!pageRendered) return;
    if ((lastColor || document.documentElement.style.backgroundColor) && previousHtmlBg !== null) document.documentElement.style.backgroundColor = previousHtmlBg;
    lastColor = "";
    forgetPageColor(slug);
    return;
  }
  if (color === lastColor) return;
  lastColor = color;
  rememberPageColor(slug, color);
  document.documentElement.style.backgroundColor = color;
  if (!imposed) document.querySelector('meta[name="theme-color"][data-artifact-identity]')?.setAttribute("content", color);
}

function followPageColor(slug: string, imposed: string | null): void {
  stopPageColor(false);
  previousHtmlBg ??= document.documentElement.style.backgroundColor;
  window.addEventListener("artifact-rendered", onRendered, {once: true});
  colorTimer = setInterval(() => samplePageColor(slug, imposed), 1000);
  requestAnimationFrame(() => samplePageColor(slug, imposed));
}

function stopPageColor(restore: boolean): void {
  if (colorTimer !== null) clearInterval(colorTimer);
  colorTimer = null;
  lastColor = "";
  pageRendered = false;
  window.removeEventListener("artifact-rendered", onRendered);
  if (!restore) return;
  if (previousHtmlBg !== null) document.documentElement.style.backgroundColor = previousHtmlBg;
  previousHtmlBg = null;
}
