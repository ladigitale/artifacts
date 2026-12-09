/**
 * Icônes de `sonic-icon` dans le rendu serveur.
 *
 * Concorde charge le SVG en asynchrone (`fetch` vers un CDN) après le premier rendu : sur le serveur l'icône
 * restait vide. Ici, un premier rendu relève les icônes demandées, `loadIcons` les télécharge (en parallèle,
 * durée bornée), puis un second rendu les place en ligne dans la shadow root. Une icône absente ou refusée
 * reste vide, comme avant ; le viewer la charge ensuite.
 */
import {unsafeHTML} from "lit/directives/unsafe-html.js";
import icons from "@supersoniks/concorde/core/components/ui/icon/icons.json";
import {ICONOIR_CDN, ICON_PREFIX} from "../app/icons";

type IconHost = HTMLElement & {
  name: string;
  prefix: string;
  library: string;
  customIconLibraryPath: string | null;
  customIconDefaultPrefix: string | null;
  iconText: unknown;
  updateIcon(): Promise<void> | void;
};

/** Adresses des bibliothèques de Concorde ; `iconoir` (cdnjs chez Concorde) est lu sur jsDelivr, même paquet. */
const LIBRARIES: Record<string, {url: string; prefix?: string}> = {
  iconoir: {url: "https://cdn.jsdelivr.net/npm/iconoir@5.1.4/icons/$name.svg"},
  heroicons: {url: "https://cdn.jsdelivr.net/npm/heroicons@2.0.4/24/$prefix/$name.svg", prefix: "outline"},
  feathers: {url: "https://cdn.jsdelivr.net/npm/feather-icons@4.29.0/dist/icons/$name.svg"},
  lucide: {url: "https://cdn.jsdelivr.net/npm/lucide-static@0.16.29/icons/$name.svg"},
  material: {url: "https://cdn.jsdelivr.net/npm/@material-icons/svg@1.0.5/svg/$name/$prefix.svg", prefix: "regular"},
  fontAwesome: {url: "https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@5.15.1/svgs/$prefix/$name.svg", prefix: "regular"},
};
const MAX_ICONS = 200;
const MAX_SVG_BYTES = 20_000;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/i;

/** URL → SVG (chaîne vide : introuvable ou refusé). */
const loaded = new Map<string, string>();
/** URL demandées par le rendu et pas encore chargées. */
const wanted = new Set<string>();

/** URL du SVG d'une icône, ou `null` (icône du cœur de Concorde, nom lié par `data-bind`, bibliothèque inconnue). */
export function iconUrl(el: Pick<IconHost, "name" | "prefix" | "library" | "customIconLibraryPath" | "customIconDefaultPrefix">): string | null {
  const name = (el.name ?? "").trim();
  if (!NAME.test(name) || !el.library) return null;
  let template: string;
  let prefix = el.prefix || "";
  if (el.library === "custom") {
    // Le viewer pose sa bibliothèque (`customIconLibraryPath`) sur un ancêtre absent du rendu serveur.
    template = el.customIconLibraryPath || ICONOIR_CDN;
    prefix ||= el.customIconDefaultPrefix || ICON_PREFIX;
  } else {
    const lib = LIBRARIES[el.library];
    if (!lib) return null;
    template = lib.url;
    prefix ||= lib.prefix ?? "";
  }
  if (prefix && !NAME.test(prefix)) return null;
  const url = template.replace("$prefix", prefix).replace("$name", name);
  return /^https:\/\//.test(url) ? url : null;
}

/** SVG d'un CDN placé tel quel dans la page : on refuse tout ce qui pourrait s'exécuter ou charger autre chose. */
export function safeSvg(text: string): string {
  if (text.length > MAX_SVG_BYTES || !/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) return "";
  if (/<script|<foreignobject|<iframe|<use\b|\son[a-z]+\s*=|javascript:|href\s*=\s*["']?\s*(?!#)/i.test(text)) return "";
  return text.replace(/^\s*<\?xml[^>]*>\s*/i, "");
}

export function installServerIcons(): void {
  const ctor = customElements.get("sonic-icon");
  if (!ctor) return;
  const proto = ctor.prototype as IconHost;
  proto.updateIcon = function (this: IconHost) {
    if (!this.library) {
      const core = (icons as Record<string, Record<string, string>>).core?.[this.name];
      this.iconText = core ? unsafeHTML(core) : "";
      return;
    }
    const url = iconUrl(this);
    if (!url) return;
    const svg = loaded.get(url);
    if (svg === undefined) wanted.add(url);
    else this.iconText = svg ? unsafeHTML(svg) : "";
  };
}

/** Icônes demandées depuis le dernier appel, encore à charger. */
export function pendingIcons(): number {
  return wanted.size;
}

/** Charge les icônes demandées (8 à la fois, `budgetMs` au total) ; rend le nombre d'icônes trouvées. */
export async function loadIcons(budgetMs = 3000): Promise<number> {
  const urls = [...wanted].slice(0, MAX_ICONS);
  wanted.clear();
  const end = Date.now() + budgetMs;
  let found = 0;
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      const left = end - Date.now();
      if (left <= 50) return;
      try {
        const res = await fetch(url, {signal: AbortSignal.timeout(left)});
        const svg = res.ok && /svg/.test(res.headers.get("content-type") ?? "") ? safeSvg(await res.text()) : "";
        loaded.set(url, svg);
        if (svg) found++;
      } catch {
        /* réseau indisponible ou trop lent : l'icône viendra avec le viewer */
      }
    }
  };
  await Promise.all(Array.from({length: 8}, worker));
  return found;
}
