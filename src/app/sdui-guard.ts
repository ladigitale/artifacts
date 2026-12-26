const FORBIDDEN_NODE = new Set(["markup", "innerHTML", "prefix", "suffix", "js", "css"]);

const MAX_ATTR: Record<string, number> = {
  reducer: 192 * 1024,
  initial: 32 * 1024,
  keymap: 8 * 1024,
  palette: 4 * 1024,
  image: 32 * 1024,
  shader: 32 * 1024,
  bank: 64 * 1024,
  pattern: 16 * 1024,
  samples: 16 * 1024,
  params: 4 * 1024,
};

const MAX_STORES = 8;
const MAX_A2UI_MESSAGES = 200;
const MAX_A2UI_BINDINGS = 8;
const MAX_TICKERS = 8;
const MAX_SOUNDS = 2;
/** Composants à ressource limitée par document (audio, médias, physique, salon p2p, API appareil). */
const MAX_AUDIO: Record<string, number> = {
  "sonic-patch": 16,
  "sonic-sampler": 8,
  "sonic-sequencer": 4,
  "sonic-audio-analyser": 4,
  "sonic-mic": 2,
  "sonic-camera": 2,
  // Un suivi ML par page : un modèle chargé, une inférence en continu.
  "sonic-hand-tracker": 1,
  "sonic-face-tracker": 1,
  "sonic-pose-tracker": 1,
  "sonic-object-detector": 1,
  "sonic-segmenter": 1,
  "sonic-click-segmenter": 1,
  "sonic-segment-anything": 1,
  "sonic-image-embedder": 1,
  "sonic-example-classifier": 2,
  "sonic-landmarks-overlay": 4,
  "sonic-video": 6,
  // Chaque synchroniseur garde `history` copies de la source (mémoire) : deux suffisent.
  "sonic-frame-sync": 2,
  // Mesure le squelette et lit les pixels de la personne à la prise : un seul par page.
  "sonic-puppet": 1,
  "sonic-audio-recorder": 4,
  "sonic-media-recorder": 2,
  "sonic-midi": 2,
  "sonic-screen": 1,
  "sonic-physics": 4,
  // Contextes WebGL (Pixi) : le navigateur en limite le nombre par page.
  "sonic-2d": 4,
  "sonic-procgen": 2,
  "sonic-controller": 2,
  // Un seul salon (connexion Mercure) et un seul verrou par page ; l'API appareil est exclusive.
  "sonic-p2p": 1,
  // Une tâche de reconstruction suivie et un entraînement WebGPU (mémoire graphique) par page.
  "sonic-reconstruct": 1,
  "sonic-splat-train": 1,
  // Garde en mémoire les images extraites d'une vidéo (JPEG pleine taille) : deux au plus.
  "sonic-video-frames": 2,
  "sonic-pointer-lock": 1,
  "sonic-wake-lock": 1,
  "sonic-orientation": 1,
  // Un appareil Bluetooth = un sélecteur du navigateur et une connexion : deux au plus par page.
  "sonic-bluetooth": 2,
  "sonic-label-printer": 2,
  // Port série : un sélecteur et une connexion par port ; une seule machine pilotée par page.
  "sonic-serial": 2,
  "sonic-grbl": 1,
  "sonic-gcode": 4,
  "sonic-laser-pattern": 4,
  "sonic-gcode-view": 4,
  // Une session immersive, une écoute vocale, un lecteur NFC par page ; HID / USB : un sélecteur et une connexion.
  "sonic-xr": 1,
  "sonic-listen": 1,
  "sonic-speak": 2,
  "sonic-nfc": 1,
  "sonic-hid": 2,
  "sonic-usb": 2,
  // Encodeur vidéo et fichier gardés en mémoire.
  "sonic-video-export": 2,
  "sonic-graph": 4,
  // Moteur SQL (DuckDB-wasm, ~30 Mo et un worker par composant) ; noyau géométrique partagé mais maillages en mémoire.
  "sonic-sql": 2,
  "sonic-solid": 4,
};

/** Accès sensibles : le composant n'est accepté que si le document les déclare dans `capabilities`. */
export const CAPABILITY_TAGS: Record<string, "camera" | "microphone" | "midi" | "screen" | "bluetooth" | "serial" | "nfc" | "hid" | "usb" | "xr"> = {
  "sonic-camera": "camera",
  "sonic-mic": "microphone",
  "sonic-midi": "midi",
  "sonic-screen": "screen",
  "sonic-bluetooth": "bluetooth",
  "sonic-serial": "serial",
  "sonic-listen": "microphone",
  "sonic-nfc": "nfc",
  "sonic-hid": "hid",
  "sonic-usb": "usb",
  "sonic-xr": "xr",
};

export const KNOWN_CAPABILITIES = ["camera", "microphone", "midi", "screen", "bluetooth", "serial", "nfc", "hid", "usb", "xr"] as const;

/** Capacités déclarées par le document (inconnues ignorées). */
export function docCapabilities(doc: unknown): string[] {
  const caps = (doc as {capabilities?: unknown} | null)?.capabilities;
  if (!Array.isArray(caps)) return [];
  return caps.filter((c): c is string => typeof c === "string" && (KNOWN_CAPABILITIES as readonly string[]).includes(c));
}

/** Origines de modèles ML déclarées (`capabilities: [{"ml": ["https://…/"]}]`). Mêmes règles que l'API. */
export const MAX_ML_ORIGINS = 8;

export function normalizeMlOrigin(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash) return null;
  // Un vrai nom d'hôte : ni localhost, ni adresse IP, ni nom sans point.
  if (!u.hostname.includes(".") || /^[\d.]+$/.test(u.hostname) || u.hostname.startsWith("[")) return null;
  return u.origin + u.pathname;
}

/** Origines de modèles ML déclarées par le document (entrées invalides ignorées). */
export function docMlOrigins(doc: unknown): string[] {
  const caps = (doc as {capabilities?: unknown} | null)?.capabilities;
  if (!Array.isArray(caps)) return [];
  const out: string[] = [];
  for (const c of caps) {
    const list = c && typeof c === "object" && !Array.isArray(c) ? (c as {ml?: unknown}).ml : undefined;
    if (!Array.isArray(list)) continue;
    for (const v of list.slice(0, MAX_ML_ORIGINS)) {
      const o = normalizeMlOrigin(v);
      if (o && !out.includes(o)) out.push(o);
    }
  }
  return out;
}

export type GuardError = {path: string; message: string};

/**
 * Liaisons Concorde `data-bind` (`::prop` = propriété DOM écrite avec `$chemin` remplacé par la donnée).
 * Mêmes règles que le validateur de l'API (ArtifactDocumentValidator::validateBinding) : pas de propriété
 * qui insère du HTML, un gestionnaire ou du style ; pas de formats `|…` / `js|…` (évaluation de code) ;
 * une URL liée commence par une URL https littérale, jamais par une donnée.
 */
const BINDING_FORBIDDEN = /^(.*-html|on.*|srcdoc|formaction|action|style|attributes)$/i;
const BINDING_URL = new Set(["href", "src", "poster", "action", "formaction", "data", "srcset"]);

export function bindingError(prop: string, value: unknown): string | null {
  if (typeof value !== "string") return "liaison : valeur texte attendue.";
  const p = prop.toLowerCase();
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(p)) return "liaison : nom de propriété invalide.";
  if (BINDING_FORBIDDEN.test(p)) return `liaison ::${prop} interdite.`;
  if (value.length > 1024) return "liaison trop longue.";
  const v = value.trimStart();
  if (v.startsWith("|") || /(^|[^A-Za-z0-9_])js\|/.test(v)) return "liaison : formats « | » et « js| » interdits.";
  if (/javascript:/i.test(value)) return "URL javascript interdite.";
  if (BINDING_URL.has(p) && !/^(https:\/\/[^\s$]+|\/[^/\s$]|#)/i.test(v)) {
    return `liaison ::${prop} : URL https littérale attendue en tête.`;
  }
  return null;
}

export function guardDocument(doc: unknown): GuardError[] {
  const errors: GuardError[] = [];
  if (!doc || typeof doc !== "object") {
    return [{path: "", message: "Document invalide."}];
  }
  const d = doc as Record<string, unknown>;
  if (d.schema !== "artifacts/1") {
    errors.push({path: "/schema", message: 'schema doit être "artifacts/1".'});
  }
  const views = d.views;
  if (!Array.isArray(views)) {
    errors.push({path: "/views", message: "views requis."});
    return errors;
  }

  let storeCount = 0;
  let tickerCount = 0;
  let soundCount = 0;
  const audioCount: Record<string, number> = {};
  const declared = new Set(docCapabilities(d));
  if (d.capabilities !== undefined && !Array.isArray(d.capabilities)) {
    errors.push({path: "/capabilities", message: 'capabilities : tableau attendu (ex. ["camera"]).'});
  } else if (Array.isArray(d.capabilities)) {
    d.capabilities.forEach((c, i) => {
      if (c === null || typeof c !== "object" || Array.isArray(c)) return;
      const list = (c as {ml?: unknown}).ml;
      const keys = Object.keys(c as object);
      if (keys.length !== 1 || !Array.isArray(list) || list.length === 0 || list.length > MAX_ML_ORIGINS || list.some((v) => !normalizeMlOrigin(v))) {
        errors.push({
          path: `/capabilities/${i}`,
          message: `capabilities : {"ml": [origines https]} attendu (1 à ${MAX_ML_ORIGINS}, hôte complet, sans identifiants, requête ni fragment).`,
        });
      }
    });
  }

  const data = d.data as {stores?: Record<string, unknown>} | undefined;
  if (data?.stores && typeof data.stores === "object") {
    storeCount += Object.keys(data.stores).length;
    for (const [id, def] of Object.entries(data.stores)) {
      if (!def || typeof def !== "object") continue;
      const reducer = String((def as {reducer?: unknown}).reducer ?? "");
      if (reducer.length > MAX_ATTR.reducer) {
        errors.push({
          path: `/data/stores/${id}/reducer`,
          message: "reducer trop long.",
        });
      }
    }
  }

  const walk = (node: unknown, path: string) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    for (const k of FORBIDDEN_NODE) {
      if (k in n) errors.push({path: `${path}/${k}`, message: `"${k}" interdit.`});
    }
    const tag = String(n.tagName ?? "div").toLowerCase();
    if (tag === "script" || tag.includes("script")) {
      errors.push({path: `${path}/tagName`, message: "script interdit."});
    }
    if (tag === "sonic-store") storeCount += 1;
    if (tag === "sonic-ticker") tickerCount += 1;
    if (tag === "sonic-sound") soundCount += 1;
    if (tag in MAX_AUDIO) audioCount[tag] = (audioCount[tag] ?? 0) + 1;
    const cap = CAPABILITY_TAGS[tag];
    if (cap && !declared.has(cap)) {
      errors.push({path: `${path}/tagName`, message: `${tag} : déclarer "${cap}" dans capabilities.`});
    }
    const attrs = n.attributes;
    if (attrs && typeof attrs === "object") {
      for (const [attr, val] of Object.entries(attrs as Record<string, unknown>)) {
        // `once` (sonic-animate) n'est pas un gestionnaire d'événement (même règle que le validateur de l'API).
        if (/^on/i.test(attr) && attr.toLowerCase() !== "once" && typeof val === "string") {
          errors.push({path: `${path}/attributes/${attr}`, message: "handler interdit."});
        }
        if (typeof val === "string" && /^\s*javascript:/i.test(val)) {
          errors.push({
            path: `${path}/attributes/${attr}`,
            message: "URL javascript interdite.",
          });
        }
        if (attr.startsWith("::")) {
          const msg = bindingError(attr.slice(2), val);
          if (msg) errors.push({path: `${path}/attributes/${attr}`, message: msg});
        }
        const max = MAX_ATTR[attr.toLowerCase()];
        if (max && typeof val === "string" && val.length > max) {
          errors.push({
            path: `${path}/attributes/${attr}`,
            message: `attribut trop long (max ${max}).`,
          });
        }
      }
    }
    if (Array.isArray(n.nodes)) n.nodes.forEach((c, i) => walk(c, `${path}/nodes/${i}`));
  };
  const storeIds = new Set(Object.keys(data?.stores ?? {}));
  views.forEach((v, i) => {
    if (!v || typeof v !== "object") return;
    const view = v as {root?: unknown; a2ui?: unknown; actionStore?: unknown; a2uiBindings?: unknown};
    if (view.root && view.a2ui !== undefined) {
      errors.push({path: `/views/${i}`, message: "root et a2ui sont exclusifs."});
    }
    if (view.root) walk(view.root, `/views/${i}/root`);
    if (view.a2ui !== undefined) {
      // Le rendu A2UI (agent-stack) est sûr par construction : profil safe, texte brut,
      // composants du catalogue de base uniquement. On borne seulement le volume.
      if (!Array.isArray(view.a2ui)) {
        errors.push({path: `/views/${i}/a2ui`, message: "a2ui : tableau de messages attendu."});
      } else if (view.a2ui.length > MAX_A2UI_MESSAGES) {
        errors.push({path: `/views/${i}/a2ui`, message: `Trop de messages A2UI (max ${MAX_A2UI_MESSAGES}).`});
      }
    }
    if (view.a2uiBindings !== undefined) {
      const b = view.a2uiBindings;
      if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).length > MAX_A2UI_BINDINGS) {
        errors.push({path: `/views/${i}/a2uiBindings`, message: `a2uiBindings : objet {"/chemin": "store"} (max ${MAX_A2UI_BINDINGS}).`});
      } else {
        for (const [pointer, store] of Object.entries(b)) {
          if (!/^(\/[^/.]+)+$/.test(pointer) || typeof store !== "string" || !storeIds.has(store)) {
            errors.push({path: `/views/${i}/a2uiBindings`, message: `"${pointer}" : chemin absolu sans "." vers un store de data.stores attendu.`});
          }
        }
      }
    }
    if (view.actionStore !== undefined && (typeof view.actionStore !== "string" || !storeIds.has(view.actionStore))) {
      errors.push({path: `/views/${i}/actionStore`, message: "actionStore doit nommer un store de data.stores."});
    }
  });

  if (storeCount > MAX_STORES) {
    errors.push({path: "/views", message: `Trop de sonic-store (max ${MAX_STORES}).`});
  }
  if (tickerCount > MAX_TICKERS) {
    errors.push({path: "/views", message: `Trop de sonic-ticker (max ${MAX_TICKERS}).`});
  }
  if (soundCount > MAX_SOUNDS) {
    errors.push({path: "/views", message: `Trop de sonic-sound (max ${MAX_SOUNDS}).`});
  }
  for (const [tag, max] of Object.entries(MAX_AUDIO)) {
    if ((audioCount[tag] ?? 0) > max) {
      errors.push({path: "/views", message: `Trop de ${tag} (max ${max}).`});
    }
  }
  return errors;
}
