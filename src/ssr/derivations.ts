/**
 * Valeurs calculées par les `sonic-jsonata` de la vue, évaluées sur le serveur avant le rendu.
 *
 * Même calcul que le composant de Concorde (`derive` : `$input` = contenu de `inputProvider`, champs de
 * `formDataProvider` en variables, résultat publié dans `outputProvider`), mais en passes successives
 * jusqu'à stabilité : une dérivation peut lire la sortie d'une autre. Sans elles, les `sonic-if` /
 * `sonic-states` qui en dépendent restent fermés et la page serveur s'affiche vide.
 */
import {PublisherManager} from "@supersoniks/concorde/core/utils/PublisherProxy";
import {compileJsonata} from "@supersoniks/concorde/core/utils/jsonataRuntime";
import Objects from "@supersoniks/concorde/core/utils/Objects";

export type Derivation = {input: string; output: string; vars: string; expression: string};

const TAG = "sonic-jsonata";
const MAX_PASSES = 6;
const MAX_NODES = 5000;

/** Valeur d'un attribut ou d'une prop, quelle que soit sa casse (`inputProvider`, `inputprovider`, `input-provider`). */
function field(node: Record<string, unknown>, name: string): string {
  const want = name.toLowerCase();
  for (const bag of [node.attributes, node.props, node.properties]) {
    if (!bag || typeof bag !== "object") continue;
    for (const [key, value] of Object.entries(bag as Record<string, unknown>)) {
      if (key.replace(/-/g, "").toLowerCase() === want && typeof value === "string") return value.trim();
    }
  }
  return "";
}

/** `sonic-jsonata` de l'arbre de la vue, dans l'ordre du document. */
export function collectDerivations(root: unknown): Derivation[] {
  const out: Derivation[] = [];
  const stack: unknown[] = [root];
  let seen = 0;
  while (stack.length && seen++ < MAX_NODES) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    if (!node || typeof node !== "object") continue;
    const n = node as Record<string, unknown>;
    if (typeof n.tagName === "string" && n.tagName.toLowerCase() === TAG) {
      const d = {
        input: field(n, "inputProvider"),
        output: field(n, "outputProvider"),
        vars: field(n, "formDataProvider"),
        expression: field(n, "expression"),
      };
      if (d.input && d.output && d.expression) out.push(d);
    }
    for (const key of ["children", "nodes", "contents", "content", "template", "slots"]) {
      if (n[key] && typeof n[key] === "object") stack.push(n[key]);
    }
  }
  return out;
}

type Pub = {get: () => unknown; set: (v: never) => void};

/** Publisher d'un chemin `store.champ.sous` (même résolution que `derive`). */
export function publisher(path: string): Pub {
  const [root, ...parts] = path.split(".");
  const pub = PublisherManager.get(root);
  return (parts.length ? Objects.traverse(pub, parts) : pub) as unknown as Pub;
}

const current = (path: string): unknown => publisher(path).get();

function isEmpty(value: unknown): boolean {
  if (value == null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value as object).length === 0;
  return typeof value === "string" && value.length === 0;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Évalue les dérivations et publie leurs résultats, passe après passe, jusqu'à ce qu'aucune sortie ne change
 * (ou `MAX_PASSES`, ou `budgetMs`). Une expression invalide ou qui échoue est ignorée, comme dans le viewer.
 */
export async function runDerivations(derivations: Derivation[], budgetMs = 2500): Promise<number> {
  const end = Date.now() + budgetMs;
  let evaluated = 0;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    for (const d of derivations) {
      if (Date.now() > end) return evaluated;
      let result: unknown;
      try {
        const bindings: Record<string, unknown> = {
          ...((d.vars ? current(d.vars) : {}) as Record<string, unknown>),
          input: current(d.input),
        };
        result = await compileJsonata(d.expression).evaluate({}, bindings);
        evaluated++;
      } catch {
        continue;
      }
      if (result === undefined || same(current(d.output), result)) continue;
      publisher(d.output).set(result as never);
      // État lu par `sonic-states` (`{sortie}/_state_`), comme `derive`.
      PublisherManager.get(`${d.output.split(".")[0]}/_state_`).set({status: isEmpty(result) ? "empty" : "ready", error: null} as never);
      changed = true;
    }
    if (!changed) break;
  }
  return evaluated;
}
