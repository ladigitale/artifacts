/**
 * Liaisons `data-bind` (`::attr="$chemin"`) résolues sur le serveur.
 *
 * Dans la page, `DataBindObserver` de Concorde les applique quand l'élément est ajouté au DOM : rien sur le
 * serveur, l'attribut gardait sa valeur par défaut (icône sans nom, modale fermée…). Ici chaque nœud lié du
 * descripteur reçoit la valeur courante sous forme d'attribut (ou de texte), avant `sduiToTemplate`.
 * Même lecture que Concorde : DataProvider du plus proche ancêtre (pas l'élément lui-même), variables
 * `$a.b`, valeur brute pour une variable seule, sinon chaîne et format `fn|…` (`js|` est désactivé).
 * Restent au viewer : objets, HTML (`::inner-html`), gestionnaires `on…`, nœuds dans un `<template>` ou
 * une liste (les DataProviders d'élément n'existent pas encore).
 *
 * `sonic-states` (rendu en light DOM, laissé au client par le rendu serveur de Concorde) reçoit de même le
 * contenu de ses templates qui correspondent à l'état courant, à la suite des templates : même règle que
 * Concorde (`data-value` en expression régulière, vide = état vide, `inverted`, `dataProviderExpression`).
 */
import DataBindObserver from "@supersoniks/concorde/core/utils/DataBindObserver";
import Format from "@supersoniks/concorde/core/utils/Format";
import {PublisherManager} from "@supersoniks/concorde/core/utils/PublisherProxy";

type Node = {tagName?: string; attributes?: Record<string, unknown>; textContent?: unknown; nodes?: unknown; [k: string]: unknown};
type Pub = {get(): unknown};

const MAX_NODES = 20_000;
/** Contenu rendu plus tard, avec ses propres DataProviders. */
const DEFERRED = new Set(["template", "sonic-list", "sonic-queue", "sonic-router"]);
const TEXT = new Set(["textContent", "innerText"]);

function attr(attrs: Record<string, unknown>, name: string): string | null {
  for (const [k, v] of Object.entries(attrs)) if (k.toLowerCase() === name && typeof v === "string" && v) return v;
  return null;
}

/** Valeur liée, comme `DataBindObserver.addPublisherListeners` ; `undefined` : rien à poser. */
export function bindValue(dataProvider: string, source: string): unknown {
  const desc = DataBindObserver.getVariablesDescriptor(source);
  const root = PublisherManager.get(dataProvider) as never;
  const values = desc.variables.map((path) => (DataBindObserver.getSubPublisher(root, path) as Pub | null)?.get());
  if (values.length === 1 && desc.variables[0].join(".") === desc.expression.substring(1)) {
    return values[0] === null ? "" : values[0];
  }
  let expression = desc.expression;
  let undetermined = false;
  values.forEach((value, i) => {
    if (value === null) undetermined = true;
    expression = expression.replace("$" + desc.variables[i].join("."), String(value === null ? undefined : value));
  });
  if (undetermined) return "";
  const bar = expression.indexOf("|");
  if (bar === -1) return expression;
  if (bar === 0) return undefined; // `|expression js` : jamais évalué ici
  const fn = (Format as unknown as Record<string, unknown>)[expression.substring(0, bar)];
  return typeof fn === "function" && fn !== (Format as unknown as {js: unknown}).js ? (fn as (s: string) => unknown)(expression.substring(bar + 1)) : expression;
}

function apply(node: Node, dataProvider: string): void {
  const attrs = node.attributes as Record<string, unknown>;
  const custom = (node.tagName ?? "").includes("-");
  for (const key of Object.keys(attrs)) {
    if (!key.startsWith("::")) continue;
    const raw = key.substring(2);
    const prop = raw.replace(/-((html)|\w)/g, (m) => m.substring(1).toUpperCase());
    const source = attrs[key];
    if (typeof source !== "string" || /^on/i.test(raw) || /html$/i.test(prop)) continue;
    const value = bindValue(dataProvider, source);
    if (value === undefined || (typeof value === "object" && value !== null)) continue;
    if (TEXT.has(prop)) {
      node.textContent = String(value);
    } else {
      // Élément Concorde : nom de propriété (attribut insensible à la casse) ; élément simple : nom d'origine.
      const name = custom ? prop : raw;
      if (/^(href|src|action|formaction|xlink:href)$/i.test(name) && /^\s*javascript:/i.test(String(value))) continue;
      if (value === false) delete attrs[name];
      else attrs[name] = value === true ? "" : String(value);
    }
    delete attrs[key];
  }
}

function publisherAt(dataProvider: string, path: string[]): Pub | null {
  return DataBindObserver.getSubPublisher(PublisherManager.get(dataProvider) as never, path) as Pub | null;
}

/** Templates de `sonic-states` retenus pour l'état courant, comme `SonicStates.render` (motifs d'URL exclus). */
export function expandStates(node: Node, dataProvider: string): boolean {
  const attrs = (node.attributes ?? {}) as Record<string, unknown>;
  const children = Array.isArray(node.nodes) ? (node.nodes as Node[]) : [];
  const templates = children.filter((c) => c && typeof c === "object" && (c.tagName ?? "").toLowerCase() === "template");
  if (!templates.length || templates.length !== children.length) return false;
  const dataPath = attr(attrs, "data-path");
  // Comme `States` : `data-path` lu dans le DataProvider, sinon l'attribut `state` (posé tel quel ou par `::state`,
  // déjà résolu ici), sinon la clé `state` du DataProvider (propriétés assignées par `Subscriber`).
  const own = Object.keys(attrs).find((k) => k.toLowerCase() === "state");
  let state =
    !dataPath && own !== undefined && attrs[own] !== "" && attrs[own] != null
      ? attrs[own]
      : publisherAt(dataProvider, dataPath ? dataPath.split(".") : ["state"])?.get();
  if (state == null || (typeof state === "object" && !Array.isArray(state))) state = "";
  const current = String(state);
  const inverted = Object.keys(attrs).some((k) => k.toLowerCase() === "inverted" && attrs[k] !== false);
  const shown: Node[] = [];
  for (const t of templates) {
    const value = String((t.attributes as Record<string, unknown> | undefined)?.["data-value"] ?? "");
    let pattern = inverted ? current : value;
    const subject = inverted ? value : current;
    if (pattern === "") pattern = inverted ? ".*?" : "^$";
    let regexp: RegExp;
    try {
      regexp = new RegExp(pattern);
    } catch {
      continue;
    }
    if (!regexp.test(subject)) continue;
    const content = JSON.parse(JSON.stringify(t.nodes ?? [])) as Node[];
    const expression = (t.attributes as Record<string, unknown> | undefined)?.dataProviderExpression;
    if (typeof expression === "string" && expression) {
      const match = subject.match(regexp)?.[0] ?? "";
      shown.push({tagName: "div", attributes: {style: "display:contents", dataProvider: match.replace(regexp, expression)}, nodes: content});
    } else shown.push(...content);
  }
  node.nodes = [...templates, ...shown];
  return true;
}

/** Résout les `data-bind` de l'arbre (modifié en place) ; rend le nombre de nœuds liés. */
export function resolveDataBindings(root: unknown): number {
  let bound = 0;
  let seen = 0;
  const walk = (node: unknown, dataProvider: string | null): void => {
    if (seen++ > MAX_NODES) return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child, dataProvider);
      return;
    }
    if (!node || typeof node !== "object") return;
    const n = node as Node;
    const tag = (n.tagName ?? "").toLowerCase();
    const attrs = n.attributes && typeof n.attributes === "object" ? (n.attributes as Record<string, unknown>) : null;
    if (attrs && dataProvider && Object.keys(attrs).some((k) => k.toLowerCase() === "data-bind")) {
      apply(n, dataProvider);
      bound++;
    }
    if (DEFERRED.has(tag)) return;
    const own = attrs ? attr(attrs, "dataprovider") : null;
    if (tag === "sonic-states" && (own ?? dataProvider ?? (attrs && attr(attrs, "state")))) expandStates(n, own ?? dataProvider ?? "");
    walk(n.nodes, own ?? dataProvider);
  };
  walk((root as Node)?.nodes ?? root, null);
  return bound;
}
