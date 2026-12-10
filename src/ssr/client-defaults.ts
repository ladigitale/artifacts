/**
 * Ce que Concorde pose dans le navigateur, au branchement des éléments, et que le rendu serveur ne fait pas
 * (pas de `connectedCallback` ni de `slotchange`) : sans cela le rendu serveur diffère du viewer et saute quand
 * il est remplacé. Appliqué au descripteur (modifié en place), après les `data-bind`, avant le rendu.
 *
 * - `sonic-menu-item` : `variant="ghost"`, `type="default"`, `shape="block"`, `align="left"` (sauf carré ou
 *   cercle) quand ils manquent (`MenuItem.connectedCallback`).
 * - `sonic-menu` : `size` et `align` transmis aux items enfants, `shape="block"` → `default` en ligne
 *   (`Menu.setChildrenSize`).
 * - Boutons et items de choix (`name` + `value`, `formDataProvider` propre ou d'un ancêtre) : `active` quand la
 *   valeur du DataProvider est la leur, comme `Button.setCheckedValue` à l'état initial des stores.
 * - Champs (`sonic-input`, `sonic-textarea`) avec `name` et un `formDataProvider` : `value` lue dans le
 *   DataProvider quand elle n'est pas donnée (`FormElement`).
 * - `sonic-group` : arrondis intérieurs retirés (`--sc-item-rounded-*` à 0) sur ses boutons et champs, comme
 *   `Group.updated`.
 */
import {PublisherManager} from "@supersoniks/concorde/core/utils/PublisherProxy";

type Node = {tagName?: string; attributes?: Record<string, unknown>; nodes?: unknown; [k: string]: unknown};

const MAX_NODES = 20_000;
/** Contenu rendu plus tard, avec ses propres DataProviders. */
const DEFERRED = new Set(["template", "sonic-list", "sonic-queue", "sonic-router"]);
const CHOICES = new Set(["sonic-button", "sonic-menu-item"]);
const FIELDS = new Set(["sonic-input", "sonic-textarea"]);
const GROUPED = new Set(["sonic-input", "sonic-button", "sonic-select"]);

function value(dataProvider: string, name: string): unknown {
  const state = PublisherManager.get(dataProvider).get() as Record<string, unknown> | null;
  return state && typeof state === "object" ? state[name] : undefined;
}

/** Éléments d'un groupe (descendants, hors templates et listes), dans l'ordre du document. */
function groupItems(node: Node, out: Node[] = []): Node[] {
  for (const child of Array.isArray(node.nodes) ? node.nodes : []) {
    if (!child || typeof child !== "object") continue;
    const c = child as Node;
    const tag = (c.tagName ?? "").toLowerCase();
    if (DEFERRED.has(tag)) continue;
    if (GROUPED.has(tag)) out.push(c);
    groupItems(c, out);
  }
  return out;
}

function roundGroup(node: Node): void {
  const items = groupItems(node);
  if (items.length < 2) return;
  items.forEach((item, i) => {
    const corners = i === 0 ? ["tr", "br"] : i === items.length - 1 ? ["tl", "bl"] : ["tr", "br", "tl", "bl"];
    const attrs = (item.attributes ??= {}) as Record<string, unknown>;
    const k = key(attrs, "style") ?? "style";
    const before = typeof attrs[k] === "string" ? (attrs[k] as string).trim() : "";
    const vars = corners.map((c) => `--sc-item-rounded-${c}:0`).join(";");
    attrs[k] = before ? `${before.replace(/;?$/, ";")}${vars}` : vars;
  });
}

function key(attrs: Record<string, unknown>, name: string): string | undefined {
  return Object.keys(attrs).find((k) => k.toLowerCase() === name);
}

function get(attrs: Record<string, unknown>, name: string): unknown {
  const k = key(attrs, name);
  return k === undefined ? undefined : attrs[k];
}

function setDefault(attrs: Record<string, unknown>, name: string, value: string): void {
  if (key(attrs, name) === undefined) attrs[name] = value;
}

function checked(dataProvider: string, name: string, wanted: string): boolean {
  const current = value(dataProvider, name);
  if (Array.isArray(current)) return current.map(String).includes(wanted);
  return current !== undefined && current !== null && String(current) === wanted;
}

/** Applique les valeurs que le client poserait ; rend le nombre d'éléments touchés. */
export function applyClientDefaults(root: unknown): number {
  let touched = 0;
  let seen = 0;
  const walk = (node: unknown, form: string | null, menu: Record<string, unknown> | null): void => {
    if (seen++ > MAX_NODES) return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child, form, menu);
      return;
    }
    if (!node || typeof node !== "object") return;
    const n = node as Node;
    const tag = (n.tagName ?? "").toLowerCase();
    if (DEFERRED.has(tag)) return;
    if (n.attributes !== undefined && (typeof n.attributes !== "object" || n.attributes === null)) return;
    const attrs = (n.attributes ??= {}) as Record<string, unknown>;
    const own = get(attrs, "formdataprovider");
    const fdp = typeof own === "string" && own ? own : form;

    if (tag === "sonic-menu-item") {
      const shape = String(get(attrs, "shape") ?? "");
      const round = shape === "square" || shape === "circle";
      if (menu) {
        if (typeof menu.size === "string") attrs[key(attrs, "size") ?? "size"] = menu.size;
        if (typeof menu.align === "string" && !round) attrs[key(attrs, "align") ?? "align"] = menu.align;
        if (menu.row && shape === "block") attrs[key(attrs, "shape")!] = "default";
      }
      setDefault(attrs, "variant", "ghost");
      setDefault(attrs, "type", "default");
      setDefault(attrs, "shape", menu?.row ? "default" : "block");
      if (!round) setDefault(attrs, "align", "left");
      touched++;
    }
    if (CHOICES.has(tag) && fdp && get(attrs, "active") === undefined) {
      const name = get(attrs, "name");
      const value = get(attrs, "value");
      if (typeof name === "string" && name && value !== undefined && value !== null && checked(fdp, name, String(value))) {
        attrs.active = true;
        touched++;
      }
    }

    if (FIELDS.has(tag) && fdp && get(attrs, "value") === undefined) {
      const name = get(attrs, "name");
      const current = typeof name === "string" && name ? value(fdp, name) : undefined;
      if (typeof current === "string" || typeof current === "number") {
        attrs.value = String(current);
        touched++;
      }
    }
    if (tag === "sonic-group") roundGroup(n);

    // Items enfants directs d'un menu : taille et alignement du menu.
    const childMenu =
      tag === "sonic-menu"
        ? {size: get(attrs, "size"), align: get(attrs, "align"), row: String(get(attrs, "direction") ?? "") === "row"}
        : null;
    if (Array.isArray(n.nodes)) {
      for (const child of n.nodes) walk(child, fdp, childMenu);
    }
  };
  walk((root as Node)?.nodes ?? root, null, null);
  return touched;
}
