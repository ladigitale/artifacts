/**
 * Addons creative-stack chargés à la demande.
 *
 * Seul `interactive` (store, actions, ticker… et compléments de sonic-if / sonic-value)
 * fait partie du socle. Les autres (3d/three, shader, webgpu, audio, média, physique,
 * hugging-face…) ne sont chargés que si le document utilise un de leurs composants,
 * une seule fois par page : la promesse est mise en cache et le navigateur n'évalue un
 * module qu'une fois, même avec plusieurs artefacts intégrés.
 *
 * Le registre tag → addon vient des `manifest.json` de la creative-stack : rien à tenir
 * à jour ici quand un addon gagne un composant.
 */
import "@supersoniks/creative-stack/interactive";

type Manifest = {id: string; components?: {name: string}[]};

const manifests = import.meta.glob<Manifest>(
  "/node_modules/@supersoniks/creative-stack/src/addons/*/manifest.json",
  {eager: true, import: "default"},
);
const loaders = import.meta.glob("/node_modules/@supersoniks/creative-stack/src/addons/*/index.ts");

/** Addons du socle : importés statiquement, jamais à la demande. */
const CORE = new Set(["interactive"]);

const addonByTag = new Map<string, () => Promise<unknown>>();
const addonIdByTag = new Map<string, string>();
for (const [path, manifest] of Object.entries(manifests)) {
  if (!manifest?.id || CORE.has(manifest.id)) continue;
  const load = loaders[path.replace(/manifest\.json$/, "index.ts")];
  if (!load) continue;
  for (const c of manifest.components ?? []) {
    if (!c?.name) continue;
    addonByTag.set(c.name.toLowerCase(), load);
    addonIdByTag.set(c.name.toLowerCase(), manifest.id);
  }
}

/** Composant d'un addon chargé à la demande (défini ou pas encore). */
export function isAddonTag(tag: string): boolean {
  return addonByTag.has(tag.toLowerCase());
}

const loading = new Map<() => Promise<unknown>, Promise<unknown>>();

function loadOnce(load: () => Promise<unknown>): Promise<unknown> {
  let p = loading.get(load);
  if (!p) {
    p = load().catch((e) => {
      loading.delete(load); // nouvel essai au prochain artefact (réseau coupé…)
      throw e;
    });
    loading.set(load, p);
  }
  return p;
}

function collectTags(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 64 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collectTags(v, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === "tagName" && typeof v === "string") out.add(v.toLowerCase());
    else {
      // Vue A2UI : ses Text en Markdown sont rendus par sonic-markdown (option `markdown` du renderer).
      if (k === "a2ui" && Array.isArray(v) && v.length) out.add("sonic-markdown");
      collectTags(v, out, depth + 1);
    }
  }
}

/** Composants de suivi ML (addon `vision`) qui téléchargent un modèle : ils partagent la même politique de confiance. */
const ML_TRACKERS = ["sonic-hand-tracker", "sonic-face-tracker", "sonic-pose-tracker", "sonic-object-detector", "sonic-segmenter", "sonic-click-segmenter", "sonic-image-embedder"];

/** Ids des addons dont le document a besoin (export de l'app autonome : modules à embarquer). */
export function addonIdsFor(doc: unknown): string[] {
  const tags = new Set<string>();
  collectTags(doc, tags);
  const ids = new Set<string>();
  for (const tag of tags) {
    const id = addonIdByTag.get(tag);
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

/** Un `sonic-modular` du document demande-t-il une voix générée (attribut `voice`) ? */
function hasVoice(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== "object" || depth > 200) return false;
  if (Array.isArray(value)) return value.some((v) => hasVoice(v, depth + 1));
  const n = value as {tagName?: unknown; attributes?: {voice?: unknown}};
  if (n.tagName === "sonic-modular" && n.attributes?.voice) return true;
  return Object.values(value).some((v) => hasVoice(v, depth + 1));
}

/** Charge les addons nécessaires au document (et seulement ceux-là). */
export async function ensureAddonsFor(doc: unknown): Promise<void> {
  const tags = new Set<string>();
  collectTags(doc, tags);
  const needed = new Set<() => Promise<unknown>>();
  for (const tag of tags) {
    const load = addonByTag.get(tag);
    if (load) needed.add(load);
  }
  await Promise.all([...needed].map(loadOnce));
  // `model` n'existe que si la liste est configurée : raccourcis + modèles `org/nom` du document,
  // résolus avant le rendu.
  if (tags.has("sonic-hugging-face-infer") || tags.has("sonic-segment-anything") || tags.has("sonic-listen") || (tags.has("sonic-modular") && hasVoice(doc))) {
    const {configureViewerHuggingFace} = await import("./hf-config");
    await configureViewerHuggingFace(doc);
  }
  // Monde infini de procgen : tuiles composées dans un worker du viewer.
  if (tags.has("sonic-procgen")) {
    const {configureViewerProcgen} = await import("./procgen-config");
    configureViewerProcgen();
  }
  // Suivi ML local : origines de modèles approuvées = défauts + `capabilities.ml` du document.
  if (ML_TRACKERS.some((t) => tags.has(t))) {
    const {configureViewerVision} = await import("./vision-config");
    configureViewerVision(doc);
  }
}
