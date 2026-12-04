import {dp, get, set} from "@supersoniks/concorde/utils";
import {ApiError, fetchDevice, postDeviceControl, type DeviceReading} from "./cloud/client";

/**
 * Appareils connectés (`data.devices.<nom> = {provider: "lg-thinq", type?, device?, refresh?}`).
 *
 * Toujours les appareils du VISITEUR connecté à Tadaaa, avec le jeton LG qu'il a lui-même enregistré : la page
 * ne voit ni jeton ni URL, elle demande l'état à Tadaaa (`GET …/devices/<nom>`) et lui confie les commandes
 * (`POST …/devices/<nom>/control`). Publie :
 *   <nom>       = {devices: [{id, type, model, alias}], device, state}   (state : état LG brut)
 *   <nom>State  = {status: idle|loading|ready|sending|error, code: login|unlinked|token|device|rate|null, error, updatedAt}
 * et reçoit les actions des `sonic-action` qui le visent :
 *   <sonic-action target="<nom>" type="control" payload='{"operation": {"airConOperationMode": "POWER_ON"}}'>
 *   <sonic-action target="<nom>" type="refresh">
 * Aucun store n'est enregistré sous ce nom : le viewer ajoute `dispatch-event` à ces actions
 * ({@link withDeviceActions}) et transmet l'évènement `sonic-action` à {@link DeviceHandle.dispatch}.
 * L'état est relu {@link AFTER_CONTROL_MS} après une commande, puis toutes les `refresh` secondes.
 * L'état renvoyé par LG est une donnée externe : publiée, jamais interprétée.
 */
export type DeviceDef = {provider: string; type?: string; device?: string; refresh?: number};

export type DeviceAction = {type: string; payload?: unknown};

export type DeviceHandle = {dispatch: (action: DeviceAction) => void; stop: () => void};

export type DeviceState = {
  status: "idle" | "loading" | "ready" | "sending" | "error";
  code: string | null;
  error: string | null;
  updatedAt: string | null;
};

/** Délai avant de relire l'état après une commande (l'appareil met un instant à l'appliquer). */
export const AFTER_CONTROL_MS = 2000;
const DEFAULT_REFRESH_S = 30;
const MIN_REFRESH_S = 15;

type StartOptions = {
  slug: string;
  linkToken: string | null;
  /** Nom dans le document (celui que l'API connaît). */
  name: string;
  def: DeviceDef;
  /** Noms effectifs (espace de noms du viewer) : DP publié, DP d'état, chemin `device`. */
  out: string;
  stateOut: string;
  resolve: (path: string) => string;
};

export function isDeviceDef(def: unknown): def is DeviceDef {
  return !!def && typeof def === "object" && typeof (def as {provider?: unknown}).provider === "string";
}

/** Commande d'une action : objet `payload`, ou chaîne JSON (attribut non converti). */
export function commandOf(payload: unknown): Record<string, unknown> | null {
  let v = payload;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 ? (v as Record<string, unknown>) : null;
}

export function errorOf(e: unknown): {code: string | null; error: string} {
  if (e instanceof ApiError) {
    try {
      const j = JSON.parse(e.message) as {error?: string; detail?: string; code?: string};
      return {code: j.code ?? null, error: j.error || j.detail || `Erreur ${e.status}`};
    } catch {
      return {code: e.status === 401 ? "login" : e.status === 429 ? "rate" : null, error: `Erreur ${e.status}`};
    }
  }
  return {code: null, error: e instanceof Error ? e.message : String(e)};
}

export function startDevice(o: StartOptions): DeviceHandle {
  let stopped = false;
  let gen = 0;
  let timer = 0;
  let later = 0;
  let last: DeviceReading = {devices: [], device: null, state: null};
  const state: DeviceState = {status: "idle", error: null, code: null, updatedAt: null};
  const publishState = (patch: Partial<DeviceState>) => {
    Object.assign(state, patch);
    set(o.stateOut, {...state});
  };
  publishState({});
  set(o.out, {...last});

  const chosen = (): string | null => {
    if (!o.def.device) return null;
    const v = get(o.resolve(o.def.device));
    return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
  };

  const load = async () => {
    if (stopped) return;
    const mine = ++gen;
    if (state.status !== "sending") publishState({status: "loading"});
    try {
      const reading = await fetchDevice(o.slug, o.name, chosen(), o.linkToken);
      if (stopped || mine !== gen) return;
      last = reading;
      set(o.out, {...reading});
      publishState({status: "ready", code: null, error: null, updatedAt: new Date().toISOString()});
    } catch (e) {
      if (stopped || mine !== gen) return;
      // Le dernier état reste affiché ; nouvel essai à la prochaine relecture.
      publishState({status: "error", ...errorOf(e)});
    }
  };

  const control = async (command: Record<string, unknown>) => {
    publishState({status: "sending", code: null, error: null});
    try {
      await postDeviceControl(o.slug, o.name, chosen() ?? last.device, command, o.linkToken);
      if (stopped) return;
      window.clearTimeout(later);
      later = window.setTimeout(() => void load(), AFTER_CONTROL_MS);
    } catch (e) {
      if (stopped) return;
      publishState({status: "error", ...errorOf(e)});
    }
  };

  const dispatch = (action: DeviceAction) => {
    if (stopped) return;
    if (action.type === "refresh") {
      void load();
      return;
    }
    if (action.type !== "control") return;
    const command = commandOf(action.payload);
    if (!command) {
      publishState({status: "error", code: "device", error: "Commande invalide : payload {ressource: {propriété: valeur}} attendu."});
      return;
    }
    void control(command);
  };

  // Appareil choisi dans la page (`device: "choix.device"`) : relu quand il change.
  let off: (() => void) | null = null;
  if (o.def.device) {
    try {
      const provider = dp(o.resolve(o.def.device)) as {onAssign?: (f: (v: unknown) => void) => void; offAssign?: (f: (v: unknown) => void) => void};
      const f = () => {
        window.clearTimeout(later);
        later = window.setTimeout(() => void load(), 300);
      };
      provider.onAssign?.(f);
      off = () => provider.offAssign?.(f);
    } catch {
      /* DP absent : premier appareil du type déclaré */
    }
  }

  const every = Number(o.def.refresh);
  const seconds = Number.isFinite(every) && every > 0 ? Math.max(MIN_REFRESH_S, Math.min(every, 3600)) : DEFAULT_REFRESH_S;
  timer = window.setInterval(() => {
    // Onglet caché : pas de relecture (un téléphone posé ne consomme pas la limite de LG).
    if (document.visibilityState === "hidden") return;
    void load();
  }, seconds * 1000);
  void load();

  return {
    dispatch,
    stop: () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(later);
      off?.();
    },
  };
}

/**
 * Ajoute `dispatch-event` aux `sonic-action` dont la cible est un appareil de `data.devices` : l'action part
 * alors aussi en évènement DOM `sonic-action`, que le viewer écoute (aucun store de ce nom n'existe).
 * Document rendu tel quel s'il ne déclare aucun appareil.
 */
export function withDeviceActions(doc: Record<string, unknown>): Record<string, unknown> {
  const devices = (doc as {data?: {devices?: Record<string, unknown>}}).data?.devices;
  const names = new Set(devices && typeof devices === "object" ? Object.keys(devices) : []);
  if (names.size === 0) return doc;
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 64 || !node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map((c) => walk(c, depth + 1));
    const n = node as Record<string, unknown>;
    const out: Record<string, unknown> = {...n};
    const attrs = n.attributes as Record<string, unknown> | undefined;
    if (typeof n.tagName === "string" && n.tagName.toLowerCase() === "sonic-action" && attrs && typeof attrs.target === "string" && names.has(attrs.target.trim())) {
      out.attributes = {...attrs, "dispatch-event": true};
    }
    if (Array.isArray(n.nodes)) out.nodes = walk(n.nodes, depth + 1);
    return out;
  };
  const views = (doc as {views?: unknown}).views;
  if (!Array.isArray(views)) return doc;
  return {...doc, views: views.map((v) => (v && typeof v === "object" ? {...(v as object), root: walk((v as {root?: unknown}).root, 0)} : v))};
}
