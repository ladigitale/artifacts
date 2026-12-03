import {dp, get, set} from "@supersoniks/concorde/utils";
import {ApiError, fetchApiSource} from "./cloud/client";

/**
 * Sources d'API publiques (`data.sources.<nom> = {api, endpoint, params?, pathParams?, vary?, key?, refresh?}`).
 *
 * La page ne connaît ni l'URL ni l'hôte : elle demande la source par son nom à Tadaaa
 * (`GET /api/public/artifacts/{slug}/sources/{nom}`), qui relit la déclaration dans le document en ligne,
 * appelle l'API du catalogue et met la réponse en cache. Seuls les paramètres de `vary` viennent de la page :
 * `vary: {latitude: "geo.lat"}` lit `geo.lat` (position de sonic-geolocation, champ d'un formulaire…), relu
 * quand il change (après {@link VARY_SETTLE_MS} de calme, rien si la valeur n'a pas changé).
 *
 * Publie la réponse (ou sa partie `key`) dans le DP `<nom>` : tableau → `{member: […]}`, objet tel quel,
 * valeur simple → `{value}` ; et l'état dans `<nom>State` = `{status: idle|loading|ready|error, error, updatedAt}`.
 * Un paramètre de `vary` sans valeur ni valeur fixe (`params` / `pathParams`) laisse la source en `idle`.
 * La réponse est une donnée externe : elle est publiée, jamais interprétée.
 */
export type ApiSourceDef = {
  api: string;
  endpoint?: string;
  params?: Record<string, unknown>;
  pathParams?: Record<string, unknown>;
  vary?: Record<string, string>;
  key?: string;
  refresh?: number;
};

export type ApiSourceState = {status: "idle" | "loading" | "ready" | "error"; error: string | null; updatedAt: string | null};

/** Calme attendu après un changement d'un DP de `vary` (frappe dans un champ, position qui bouge). */
export const VARY_SETTLE_MS = 400;
/** Relecture la plus fréquente (le serveur garde la réponse 5 min). */
const MIN_REFRESH_S = 60;

export function isApiSource(src: unknown): src is ApiSourceDef {
  return !!src && typeof src === "object" && typeof (src as {api?: unknown}).api === "string";
}

/** Valeur publiée pour la réponse : la même forme que les autres sources. */
export function publishedValue(picked: unknown): unknown {
  if (Array.isArray(picked)) return {member: picked};
  if (picked && typeof picked === "object") return picked;
  if (picked === undefined || picked === null) return {member: []};
  return {value: picked};
}

/** Paramètres du visiteur pour `vary` ; `null` si un paramètre sans valeur fixe n'a pas encore de valeur. */
export function varyParams(def: ApiSourceDef, read: (path: string) => unknown): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [param, path] of Object.entries(def.vary ?? {})) {
    const v = typeof path === "string" ? read(path) : undefined;
    if (typeof v === "string" ? v.trim() !== "" : typeof v === "number" ? Number.isFinite(v) : typeof v === "boolean") {
      out[param] = typeof v === "string" ? v.trim() : String(v);
      continue;
    }
    const fixed = def.params?.[param] ?? def.pathParams?.[param];
    if (fixed === undefined || fixed === null || fixed === "") return null;
  }
  return out;
}

export function pickPath(value: unknown, path?: string): unknown {
  if (!path) return value;
  let cur: unknown = value;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

type StartOptions = {
  slug: string;
  linkToken: string | null;
  /** Nom de la source dans le document (celui que l'API connaît). */
  name: string;
  def: ApiSourceDef;
  /** Noms effectifs (espace de noms du viewer) : DP publié, DP d'état, chemins de `vary`. */
  out: string;
  stateOut: string;
  resolve: (path: string) => string;
  /**
   * Valeur de départ d'un chemin de `vary` (valeur initiale d'un store du document) : lue tant que son DP
   * n'existe pas encore, pour que le premier appel parte déjà avec elle au lieu d'être aussitôt refait.
   */
  initial?: (path: string) => unknown;
  /** Appelé avec la valeur publiée (pour les transforms qui lisent la source). */
  onData?: (value: unknown) => void;
};

export function startApiSource(o: StartOptions): () => void {
  let stopped = false;
  let gen = 0;
  let lastQuery: string | null = null;
  let settle = 0;
  const state: ApiSourceState = {status: "idle", error: null, updatedAt: null};
  const publishState = (patch: Partial<ApiSourceState>) => {
    Object.assign(state, patch);
    set(o.stateOut, {...state});
  };
  publishState({});
  // Valeur vide tant que rien n'est arrivé : une liste branchée affiche « vide » plutôt qu'une erreur.
  set(o.out, {member: []});

  const load = async (force: boolean) => {
    if (stopped) return;
    const params = varyParams(o.def, (p) => get(o.resolve(p)) ?? o.initial?.(p));
    if (params === null) {
      lastQuery = null;
      publishState({status: "idle", error: null});
      return;
    }
    const query = JSON.stringify(params);
    if (!force && query === lastQuery) return;
    lastQuery = query;
    const mine = ++gen;
    publishState({status: "loading", error: null});
    try {
      const data = await fetchApiSource(o.slug, o.name, params, o.linkToken);
      if (stopped || mine !== gen) return;
      const value = publishedValue(pickPath(data, o.def.key));
      set(o.out, value);
      o.onData?.(value);
      publishState({status: "ready", error: null, updatedAt: new Date().toISOString()});
    } catch (e) {
      if (stopped || mine !== gen) return;
      // La dernière réponse reste affichée ; nouvel essai à la prochaine relecture ou au prochain changement.
      lastQuery = null;
      publishState({status: "error", error: errorText(e)});
    }
  };

  const offs: Array<() => void> = [];
  // Abonnement au chemin complet : un bouton radio ou un champ écrit clé par clé (`choix.titre`), ce que
  // la racine du DataProvider ne voit pas ; le chemin est aussi prévenu quand la racine est remplacée.
  const paths = new Set(Object.values(o.def.vary ?? {}).filter((p): p is string => typeof p === "string").map((p) => o.resolve(p)));
  for (const path of paths) {
    try {
      const provider = dp(path) as {onAssign?: (f: (v: unknown) => void) => void; offAssign?: (f: (v: unknown) => void) => void};
      const f = () => {
        window.clearTimeout(settle);
        settle = window.setTimeout(() => void load(false), VARY_SETTLE_MS);
      };
      provider.onAssign?.(f);
      offs.push(() => provider.offAssign?.(f));
    } catch {
      /* DP absent : la valeur fixe sert */
    }
  }
  const every = Number(o.def.refresh);
  const timer = Number.isFinite(every) && every > 0 ? window.setInterval(() => void load(true), Math.max(MIN_REFRESH_S, Math.min(every, 3600)) * 1000) : 0;
  void load(true);

  return () => {
    stopped = true;
    window.clearTimeout(settle);
    if (timer) window.clearInterval(timer);
    offs.forEach((off) => off());
  };
}

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    try {
      const j = JSON.parse(e.message) as {detail?: string; title?: string; error?: string};
      return j.detail || j.error || j.title || `Erreur ${e.status}`;
    } catch {
      return e.status === 429 ? "Trop de requêtes, réessaie dans un instant." : `Erreur ${e.status}`;
    }
  }
  return e instanceof Error ? e.message : String(e);
}
