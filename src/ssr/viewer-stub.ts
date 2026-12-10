/**
 * `<artifact-viewer>` dans le rendu serveur de l'accueil (`home.ts`), à la place du vrai viewer (alias de
 * vite.ssr.config.mts : ni viewer ni addons dans ssr.mjs). Il garde la place de la scène embarquée : les
 * balises HTML simples de la vue (sans texte, sans composant) avec leur style, pour que la page ait déjà sa
 * hauteur ; le viewer du navigateur y rend ensuite la scène.
 */
import {css, html, LitElement, nothing, type TemplateResult} from "lit";
import {unsafeStatic, html as staticHtml} from "lit/static-html.js";

type Node = {tagName?: unknown; attributes?: {style?: unknown}; nodes?: unknown};
const PLAIN = /^(div|section|main|article|header|footer|span|figure)$/;

function boxes(nodes: unknown, depth = 0): TemplateResult[] {
  if (!Array.isArray(nodes) || depth > 6) return [];
  const out: TemplateResult[] = [];
  for (const n of nodes as Node[]) {
    const tag = typeof n?.tagName === "string" ? n.tagName.toLowerCase() : "";
    if (!PLAIN.test(tag)) continue;
    const style = typeof n.attributes?.style === "string" ? n.attributes.style : "";
    const t = unsafeStatic(tag);
    out.push(staticHtml`<${t} style=${style || nothing}>${boxes(n.nodes, depth + 1)}</${t}>`);
  }
  return out;
}

class ServerViewerPlaceholder extends LitElement {
  static styles = css`
    :host {
      display: block;
    }
  `;
  static properties = {previewDocument: {attribute: false}};
  declare previewDocument: {views?: {root?: Node}[]} | undefined;

  render() {
    // Racine sans balise ou composant (thème, fournisseur de données…) : ses enfants directs.
    const root = this.previewDocument?.views?.[0]?.root;
    const tag = typeof root?.tagName === "string" ? root.tagName.toLowerCase() : "";
    const top = PLAIN.test(tag) ? [root] : root?.nodes;
    return html`${boxes(top)}`;
  }
}

if (!customElements.get("artifact-viewer")) customElements.define("artifact-viewer", ServerViewerPlaceholder);
