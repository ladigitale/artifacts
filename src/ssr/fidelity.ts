/**
 * Fidélité du rendu serveur rendu inerte (`inert` : balises à tiret → `ssr-<nom>`) : ce que le renommage et
 * l'absence de JS changent à l'affichage, corrigé dans le HTML pour que rien ne saute quand le viewer remplace
 * le rendu.
 *
 * - Les styles des shadow roots visent des balises (`::slotted(sonic-legend)`, `:not(sonic-input)`…) : ils
 *   suivent le renommage.
 * - `sonic-form-layout` passe en deux colonnes en JS (`offsetWidth > 440`, plus d'un champ) : une requête de
 *   conteneur fait de même, et le nombre de champs est compté ici.
 * - Les composants sans rendu (stores, sons, capteurs, logique) sont `display:none` ou `display:contents` dans le
 *   viewer : sur le serveur, éléments inline inconnus, ils comptaient comme enfants des grilles et des flex
 *   (`gap` en plus, enveloppe au lieu de ses enfants). `hostStyles` leur rend leur `display`.
 * - Un composant dessiné dans le navigateur (graphe, tracé, caméra…) est vide ici : sa hauteur `height`
 *   est réservée (`reserveHeights`), le contenu dessous ne remonte plus puis redescend.
 */

const RENAMED = /(^|[^-\w.#$@"'/])(sonic-[a-z0-9-]+)(?![-\w(])/g;

/** Sélecteurs de balise des `<style>` renommés comme les balises. */
export function renameStyleTags(html: string): string {
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open: string, css: string, close: string) => {
    return open + css.replace(RENAMED, "$1ssr-$2") + close;
  });
}

const FIELDS = new Set(["sonic-input", "sonic-select", "sonic-input-autocomplete"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const TWO_COLUMNS =
  ":host{container-type:inline-size}@container (min-width:441px){div:not(.one-form-element){grid-gap:1.35rem;grid-template-columns:repeat(2,minmax(0,1fr))}}";

/**
 * `sonic-form-layout` : règle des deux colonnes en CSS, et `one-form-element` posé quand la grille n'a qu'un
 * champ (avant `inert`, balises d'origine).
 */
export function formLayouts(html: string): string {
  const tag = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  // Pile des éléments ouverts : pour chaque sonic-form-layout, nombre de champs enfants directs (hors template).
  const stack: {name: string; layout?: {fields: number; divAt: number}}[] = [];
  const edits: {at: number; text: string}[] = [];
  let inTemplate = 0;
  let m: RegExpExecArray | null;
  while ((m = tag.exec(html))) {
    const [, closing, raw, attrs] = m;
    const name = raw.toLowerCase();
    if (name === "template") {
      inTemplate += closing ? -1 : 1;
      continue;
    }
    if (closing) {
      // Fermeture orpheline (balise jamais ouverte ici) : ignorée, la pile reste juste.
      if (!stack.some((e) => e.name === name)) continue;
      while (stack.length) {
        const top = stack.pop()!;
        if (top.name === name) {
          if (top.layout && top.layout.fields === 1 && top.layout.divAt >= 0) {
            edits.push({at: top.layout.divAt, text: " one-form-element"});
          }
          break;
        }
      }
      continue;
    }
    if (VOID.has(name) || attrs.trimEnd().endsWith("/")) continue;
    const parent = stack[stack.length - 1];
    if (!inTemplate && parent?.layout && FIELDS.has(name)) parent.layout.fields++;
    if (name === "sonic-form-layout") {
      // Grille du shadow root : `<div class="...">` qui suit le `<style>` du template.
      const rest = html.slice(tag.lastIndex);
      const style = rest.indexOf("</style>");
      const div = style >= 0 ? rest.indexOf('<div class="', style) : -1;
      if (style >= 0) edits.push({at: tag.lastIndex + style, text: TWO_COLUMNS});
      const divAt = div >= 0 ? tag.lastIndex + div + '<div class="'.length : -1;
      stack.push({name, layout: {fields: 0, divAt}});
      continue;
    }
    stack.push({name});
  }
  edits.sort((a, b) => b.at - a.at);
  let out = html;
  for (const e of edits) out = out.slice(0, e.at) + e.text + out.slice(e.at);
  return out;
}

/**
 * `display` des composants dans le viewer, relevé sur les artefacts publiés (`getComputedStyle` de chaque
 * `sonic-*` affiché ; seuls ceux qui ont toujours la même valeur). Sans affichage dépendant du navigateur
 * (`sonic-share`, `sonic-xr` montrent un bouton quand l'API existe : absents d'ici).
 */
export const HOST_NONE = [
  "anchor", "audio-analyser", "audio-input", "audio-load", "audio-recorder", "bluetooth", "capabilities", "clipboard",
  "clock", "controller", "delay", "env", "face-tracker", "filter", "frame-sync", "gcode", "geolocation", "grbl",
  "hand-tracker", "hid", "image-embedder", "laser-import", "laser-pattern", "lfo", "listen", "luma", "mic", "midi",
  "mixer", "mod", "morse", "nfc", "noise", "notify", "orientation", "osc", "p2p", "page-state", "painterly", "param",
  "patch", "pointer-lock", "pose-tracker", "puppet", "qr-reader", "qr-receiver", "qr-sender", "resonator", "reverb",
  "sampler", "segmenter", "sequencer", "serial", "shaper", "speak", "theme-colors", "toast-message-subscriber", "usb",
  "vca", "vibrate", "video-export", "voice", "wake-lock",
].map((t) => `sonic-${t}`);
export const HOST_CONTENTS = [
  "animate", "audio-unlock", "css-vars", "fullscreen", "gamepad", "if", "jsonata", "keyboard", "media-download", "sdui",
  "segment-anything", "sfx", "sound", "store", "subscriber", "ticker", "trigger",
].map((t) => `sonic-${t}`);

/** Feuille des `display` du viewer, en tête du rendu (ses sélecteurs suivent le renommage de `inert`). */
export function hostStyles(): string {
  return `<style data-ssr-hosts>${HOST_NONE.join(",")}{display:none!important}${HOST_CONTENTS.join(",")}{display:contents}</style>`;
}

const SKIP_RESERVE = new Set([...HOST_NONE, ...HOST_CONTENTS]);

/**
 * Hauteur réservée aux composants vides ici (sans shadow root rendue ni enfants) qui portent `height="N"` (px) :
 * le viewer les dessine à cette taille.
 */
export function reserveHeights(html: string): string {
  return html.replace(
    /<(sonic-[a-z0-9-]+)(\s(?:[^>"']|"[^"]*"|'[^']*')*)>(?=(?:<!--[^>]*-->)*<\/\1>)/g,
    (whole, tag: string, attrs: string) => {
      if (SKIP_RESERVE.has(tag)) return whole;
      const h = /\sheight="(\d{1,4})(?:px)?"/.exec(attrs)?.[1];
      if (!h || /\sstyle="[^"]*\bheight\s*:/i.test(attrs)) return whole;
      const reserve = `display:block;min-height:${h}px;`;
      const withStyle = /\sstyle="/.test(attrs)
        ? attrs.replace(/\sstyle="/, ` style="${reserve}`)
        : `${attrs} style="${reserve}"`;
      return `<${tag}${withStyle}>`;
    },
  );
}
