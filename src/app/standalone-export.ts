/**
 * « Télécharger l'app » : un seul fichier HTML qui ouvre l'artefact sans le site ni l'API
 * (file://, clé USB, pièce jointe), même si artifacts.tadaaa.space est éteint.
 *
 * Le fichier contient :
 * - les modules de l'intégration (`dist/standalone/`, voir `scripts/build-standalone.mjs`) dont
 *   l'artefact a besoin : le socle et les addons de ses composants, pas les autres ;
 * - l'artefact (dernière version publiée), ses collections, ses assets et ses libs jsDelivr ;
 * - les icônes et les polices (alphabet latin) qu'il affiche ;
 * - un chargeur : un blob par module, une import map adresse virtuelle → blob, `Worker`, `fetch`
 *   et `addModule` traduits vers ces blobs.
 *
 * Au lancement, avec du réseau, un artefact public (ou partagé par lien) prend sa version en
 * ligne si elle est plus récente (`standalone.ts`). Le direct, l'envoi de données, les modèles
 * d'IA et les cartes restent en ligne.
 */
import fontsCss from "../css/fonts.css?inline";
import defaultThemeCss from "../css/default-theme.css?inline";
import {addonIdsFor} from "./addons";
import {withAgentLibraries} from "./components/artifact-viewer";
import {loadApiBaseUrl} from "./cloud/api-base";
import {
  fetchArtifactAssetBlob,
  fetchPublicArtifact,
  fetchPublicCollection,
  listArtifactAssets,
  type PublicArtifact,
} from "./cloud/client";
import {ICONOIR_CDN} from "./icons";
import type {StandaloneData} from "./standalone";

type PackFile = {size: number; deps: string[]; lazy: string[]; addon?: string};
type PackManifest = {
  virtual: string;
  entry: string;
  files: Record<string, PackFile>;
};
type EmbeddedFile = {type: string; text?: string; b64?: string};

export type ExportProgress = (step: string) => void;

export type ExportResult = {
  blob: Blob;
  filename: string;
  size: number;
  addons: string[];
  version: number;
};

/** Au-delà, un asset reste en ligne (lien d'origine) plutôt que d'alourdir le fichier. */
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const MEDIA_EXT =
  /\.(png|jpe?g|gif|webp|avif|svg|mp3|ogg|oga|wav|m4a|aac|flac|mp4|webm|mov|glb|gltf|bin|hdr|ktx2|json|csv|txt|md|woff2?|ttf|otf)(\?|$)/i;
const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Icônes des composants Concorde eux-mêmes (listes, sélecteurs, modales), absentes du document. */
const CONCORDE_ICONS = [
  "nav-arrow-up",
  "nav-arrow-down",
  "nav-arrow-left",
  "nav-arrow-right",
  "cancel",
  "check",
  "xmark",
  "plus",
  "minus",
  "search",
  "more-vert",
];
const ICON_KEYS = new Set([
  "name",
  "icon",
  "iconName",
  "icon-name",
  "prefixIcon",
  "suffixIcon",
  "iconLeft",
  "iconRight",
]);

/* --- Modules ----------------------------------------------------------------------- */

/**
 * Modules à embarquer : imports statiques toujours ; imports dynamiques de l'entrée seulement
 * pour les addons du document (et les modules de configuration qui n'appellent que ceux-là) ;
 * imports dynamiques des autres modules si ce ne sont pas des addons inutiles.
 */
export function packFiles(manifest: PackManifest, addons: string[]): string[] {
  const need = new Set(addons);
  const {files, entry} = manifest;
  const addonOk = (p: string) => !files[p]?.addon || need.has(files[p].addon!);
  const staticAddonsOk = (p: string, seen = new Set<string>()): boolean => {
    if (seen.has(p)) return true;
    seen.add(p);
    return (files[p]?.deps ?? []).every(
      (d) => d === entry || (addonOk(d) && staticAddonsOk(d, seen))
    );
  };
  const out = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const p = stack.pop()!;
    if (out.has(p) || !files[p]) continue;
    out.add(p);
    stack.push(...files[p].deps);
    for (const d of files[p].lazy) {
      if (!files[d] || !addonOk(d)) continue;
      if (p === entry && !files[d].addon && !staticAddonsOk(d)) continue;
      stack.push(d);
    }
  }
  return [...out].sort();
}

function mimeOf(path: string): string {
  if (path.endsWith(".js")) return "text/javascript";
  if (path.endsWith(".wasm")) return "application/wasm";
  if (path.endsWith(".css")) return "text/css";
  if (path.endsWith(".json")) return "application/json";
  return "application/octet-stream";
}

async function bytesToBase64(buf: ArrayBuffer): Promise<string> {
  const blob = new Blob([buf]);
  const url: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({length: Math.min(limit, items.length)}, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    })
  );
  return out;
}

/* --- Assets, icônes, polices -------------------------------------------------------- */

/** Préfixe des assets dans le fichier : le chargeur le remplace par l'adresse `blob:` de chaque asset. */
const ASSET_PREFIX = "https://afx.invalid/asset/";
/** Chemin d'un asset de l'API : `/api/public/artifacts/<slug>/assets/<nom>` (requête ignorée : `?v=`, `?k=`). */
const API_ASSET_PATH =
  /^\/api\/public\/artifacts\/[a-z0-9-]+\/assets\/([a-z0-9][a-z0-9._-]{0,63})$/;

type EmbeddedAssets = Record<string, EmbeddedFile>;

/** Nom d'un asset de l'API si l'adresse en est un, sinon null. */
function apiAssetName(u: string, api: string): string | null {
  if (!u.startsWith(api + "/")) return null;
  try {
    return API_ASSET_PATH.exec(new URL(u).pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

function mapStrings(v: unknown, fn: (s: string) => string, depth = 0): unknown {
  if (depth > 96) return v;
  if (typeof v === "string") return fn(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn, depth + 1));
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, x]) => [
        k,
        mapStrings(x, fn, depth + 1),
      ])
    );
  }
  return v;
}

async function embedBlob(blob: Blob): Promise<EmbeddedFile> {
  return {
    type: blob.type || "application/octet-stream",
    b64: await bytesToBase64(await blob.arrayBuffer()),
  };
}

/**
 * Assets embarqués : tous ceux de l'artefact (liste des membres ; à défaut, ceux que cite le
 * document) et les médias externes cités par le document. Le document et les collections les
 * citent ensuite par `ASSET_PREFIX<clé>` ; un asset chargé par le code d'un composant (texture,
 * JSON) est servi par le `fetch` du chargeur d'après son chemin sur l'API.
 */
async function embedAssets(
  artifact: PublicArtifact,
  collections: Record<string, unknown[]>,
  api: string,
  linkToken: string | null | undefined,
  progress: ExportProgress,
  assetNames?: string[]
): Promise<{
  doc: Record<string, unknown>;
  collections: Record<string, unknown[]>;
  assets: EmbeddedAssets;
}> {
  const text = JSON.stringify([artifact.document, collections]);
  const names = new Set<string>();
  const external = new Set<string>();
  for (const m of text.matchAll(/https:\/\/[^\s"'()<>\\]+/g)) {
    const name = apiAssetName(m[0], api);
    if (name) names.add(name);
    else if (MEDIA_EXT.test(m[0])) external.add(m[0]);
  }
  if (assetNames) for (const name of assetNames) names.add(name);
  else
    try {
      for (const a of await listArtifactAssets(artifact.id))
        if (a.sizeBytes <= MAX_ASSET_BYTES) names.add(a.name);
    } catch {
      /* pas membre (ou API ancienne) : les assets cités par le document suffisent */
    }
  const assets: EmbeddedAssets = {};
  if (names.size || external.size)
    progress(`Assets (${names.size + external.size})`);
  await mapLimit([...names], 4, async (name) => {
    try {
      const blob = await fetchArtifactAssetBlob(artifact.slug, name, linkToken);
      if (blob.size <= MAX_ASSET_BYTES)
        assets[`a/${name}`] = await embedBlob(blob);
    } catch {
      /* asset illisible : il reste en ligne */
    }
  });
  const externalKeys = new Map<string, string>();
  await mapLimit([...external], 4, async (u) => {
    try {
      const res = await fetch(u, {mode: "cors", credentials: "omit"});
      if (!res.ok) return;
      const blob = await res.blob();
      if (blob.size > MAX_ASSET_BYTES) return;
      const key = `x/${externalKeys.size}`;
      externalKeys.set(u, key);
      assets[key] = await embedBlob(blob);
    } catch {
      /* CORS refusé : le média reste en ligne */
    }
  });
  const rewrite = (s: string): string => {
    if (!s.includes("https://")) return s;
    return s.replace(/https:\/\/[^\s"'()<>\\]+/g, (u) => {
      const name = apiAssetName(u, api);
      if (name && assets[`a/${name}`]) return ASSET_PREFIX + `a/${name}`;
      const key = externalKeys.get(u);
      return key ? ASSET_PREFIX + key : u;
    });
  };
  return {
    doc: mapStrings(artifact.document, rewrite) as Record<string, unknown>,
    collections: mapStrings(collections, rewrite) as Record<string, unknown[]>,
    assets,
  };
}

function iconCandidates(doc: unknown): string[] {
  const names = new Set<string>();
  const walk = (v: unknown, depth = 0) => {
    if (depth > 96 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (
        typeof x === "string" &&
        ICON_KEYS.has(k) &&
        x.length < 48 &&
        ICON_NAME.test(x)
      )
        names.add(x);
      else walk(x, depth + 1);
    }
  };
  walk(doc);
  return [...new Set([...CONCORDE_ICONS, ...names])].slice(0, 400);
}

/** Icônes Iconoir du document : bibliothèque du viewer (jsDelivr) et `library="iconoir"` de Concorde. */
async function collectIcons(
  doc: unknown,
  progress: ExportProgress
): Promise<Record<string, string>> {
  const names = iconCandidates(doc);
  progress(`Icônes (${names.length} candidates)`);
  // [adresse demandée par Concorde, adresse lue] : `library="iconoir"` vise cdnjs, lu sur jsDelivr (même paquet).
  const templates: [string, string][] = [
    [
      ICONOIR_CDN.replace("$prefix", "regular"),
      ICONOIR_CDN.replace("$prefix", "regular"),
    ],
    [
      "https://cdnjs.cloudflare.com/ajax/libs/iconoir/5.1.4/icons/$name.svg",
      "https://cdn.jsdelivr.net/npm/iconoir@5.1.4/icons/$name.svg",
    ],
  ];
  const pairs = names.flatMap((n) =>
    templates.map(
      ([key, src]) =>
        [key.replace("$name", n), src.replace("$name", n)] as const
    )
  );
  const icons: Record<string, string> = {};
  await mapLimit(pairs, 8, async ([key, src]) => {
    try {
      const res = await fetch(src);
      if (!res.ok) return;
      const text = await res.text();
      if (/^\s*<svg[\s>]/i.test(text)) icons[key] = text;
    } catch {
      /* icône absente de la bibliothèque : ce n'était pas une icône */
    }
  });
  return icons;
}

/** Polices Google des thèmes : alphabet latin seulement, celles que le document ou le thème par défaut citent. */
async function inlineFonts(
  doc: unknown,
  progress: ExportProgress
): Promise<string | null> {
  const href = /@import\s+(?:url\(\s*)?["']?([^"')\s]+)/.exec(fontsCss)?.[1];
  if (!href) return null;
  const cited = JSON.stringify(doc) + defaultThemeCss;
  const url = new URL(href);
  const families = url.searchParams
    .getAll("family")
    .filter((f) => cited.includes(f.split(":")[0].replace(/\+/g, " ")));
  if (!families.length) return null;
  progress(`Polices (${families.length})`);
  url.search = "";
  for (const f of families) url.searchParams.append("family", f);
  url.searchParams.set("display", "swap");
  try {
    const css = await (await fetch(url.toString())).text();
    // Blocs @font-face précédés du commentaire /* latin */ (pas latin-ext, cyrillic…).
    const blocks = [
      ...css.matchAll(/\/\*\s*latin\s*\*\/\s*(@font-face\s*{[^}]*})/g),
    ].map((m) => m[1]);
    const out: string[] = [];
    for (const block of blocks) {
      const src = /url\(([^)]+)\)/.exec(block)?.[1];
      if (!src) continue;
      try {
        const data = await blobToDataUrl(await (await fetch(src)).blob());
        out.push(block.replace(src, data));
      } catch {
        /* police absente hors ligne : repli sur la police système */
      }
    }
    return out.length ? out.join("\n") : null;
  } catch {
    return null;
  }
}

/* --- Fichier ------------------------------------------------------------------------- */

/** JSON dans <script type="application/json"> : aucun `<` littéral (donc jamais `</script>`). */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[
        c
      ]!
  );
}

/** Code d'une lib classique dans une balise <script> : `</script` coupé. */
function scriptSafe(code: string): string {
  return code.replace(/<\/(script)/gi, "<\\/$1");
}

/**
 * Chargeur du fichier (script classique, avant tout module) : blobs, import map, traductions
 * d'adresses, données de l'artefact, puis le module d'entrée.
 */
const LOADER = String.raw`(function () {
  "use strict";
  var pack = JSON.parse(document.getElementById("afx-pack").textContent);
  var app = JSON.parse(document.getElementById("afx-app").textContent);
  var V = pack.virtual, urls = {};
  for (var p in pack.files) {
    var f = pack.files[p], part;
    if (f.b64) {
      var bin = atob(f.b64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      part = bytes;
    } else part = f.text;
    urls[V + p] = URL.createObjectURL(new Blob([part], {type: f.type}));
  }
  function map(u) {
    var s = u instanceof URL ? u.href : u;
    if (typeof s === "string" && s.indexOf(V) === 0) return urls[s.split(/[?#]/)[0]] || s;
    return u;
  }
  var W = window.Worker;
  if (W) window.Worker = class extends W { constructor(u, o) { super(map(u), o); } };
  var SW = window.SharedWorker;
  if (SW) window.SharedWorker = class extends SW { constructor(u, o) { super(map(u), o); } };
  if (window.Worklet) {
    var add = Worklet.prototype.addModule;
    Worklet.prototype.addModule = function (u, o) { return add.call(this, map(u), o); };
  }
  // Assets : blob par asset ; le document et les collections les citent par app.assetPrefix + clé.
  var A = app.assetPrefix, blobs = {}, assets = pack.assets || {};
  for (var key in assets) {
    var a = assets[key], raw = atob(a.b64), buf = new Uint8Array(raw.length);
    for (var j = 0; j < raw.length; j++) buf[j] = raw.charCodeAt(j);
    blobs[key] = URL.createObjectURL(new Blob([buf], {type: a.type}));
  }
  function swap(v, d) {
    if (typeof v === "string") return v.indexOf(A) < 0 ? v : v.split(A).map(function (part, i) {
      if (!i) return part;
      var m = /^[ax]\/[^\s"'()<>\\]+/.exec(part);
      return m && blobs[m[0]] ? blobs[m[0]] + part.slice(m[0].length) : A + part;
    }).join("");
    if (!v || typeof v !== "object" || d > 96) return v;
    if (Array.isArray(v)) return v.map(function (x) { return swap(x, d + 1); });
    var o = {};
    for (var k in v) o[k] = swap(v[k], d + 1);
    return o;
  }
  app.standalone.artifact.document = swap(app.standalone.artifact.document, 0);
  app.standalone.collections = swap(app.standalone.collections, 0);
  var assetPath = new RegExp(app.assetPath);
  function assetBlob(u) {
    try {
      var url = new URL(u, location.href);
      if (url.origin + "/" !== app.api + "/" && url.origin !== app.api) return null;
      var m = assetPath.exec(url.pathname);
      return m ? blobs["a/" + m[1]] || null : null;
    } catch (e) { return null; }
  }
  var icons = app.icons || {}, nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var u = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    if (u && icons[u]) return Promise.resolve(new Response(icons[u], {headers: {"content-type": "image/svg+xml"}}));
    if (u && u.indexOf(V) === 0) return nativeFetch(map(u), init);
    var b = u && assetBlob(u);
    if (b) return nativeFetch(b);
    return nativeFetch(input, init);
  };
  var im = document.createElement("script");
  im.type = "importmap";
  im.textContent = JSON.stringify({imports: urls});
  document.head.appendChild(im);
  window.__artifactsApiBase = app.api;
  window.__artifactsStandalone = app.standalone;
  var entry = document.createElement("script");
  entry.type = "module";
  entry.src = urls[V + pack.entry];
  document.head.appendChild(entry);
})();`;

function filenameFor(slug: string, version: number): string {
  return `${slug || "artefact"}-v${version}.html`;
}

/**
 * Construit le fichier de l'app autonome d'un artefact (lecture avec le compte connecté :
 * un artefact privé s'exporte aussi, mais ne se mettra pas à jour tout seul).
 */
export async function exportStandaloneApp(
  slug: string,
  opts: {
    linkToken?: string | null;
    theme?: string;
    progress?: ExportProgress;
    /** Assets à embarquer (export côté serveur, sans compte) ; sinon la liste du compte connecté. */
    assetNames?: string[];
  } = {}
): Promise<ExportResult> {
  const progress = opts.progress ?? (() => undefined);
  const api = loadApiBaseUrl();

  progress("Artefact");
  const artifact: PublicArtifact = await fetchPublicArtifact(
    slug,
    opts.linkToken
  );
  const doc = artifact.document;

  progress("Modules");
  const manifest = (await (
    await fetch("/standalone/manifest.json", {cache: "no-cache"})
  ).json()) as PackManifest;
  // Mêmes addons que le viewer : il les cherche dans le document complété des libraries agent-stack.
  const addons = addonIdsFor(withAgentLibraries(doc));
  const paths = packFiles(manifest, addons);
  const files: Record<string, EmbeddedFile> = {};
  await mapLimit(paths, 6, async (p) => {
    const res = await fetch(`/standalone/files/${p}`, {cache: "no-cache"});
    if (!res.ok) throw new Error(`Module ${p} introuvable (${res.status})`);
    const type = mimeOf(p);
    files[p] =
      type === "text/javascript" ||
      type === "text/css" ||
      type === "application/json"
        ? {type, text: await res.text()}
        : {type, b64: await bytesToBase64(await res.arrayBuffer())};
  });

  progress("Données");
  const collections: Record<string, unknown[]> = {};
  for (const c of artifact.collections ?? []) {
    try {
      collections[c] = await fetchPublicCollection(slug, c, opts.linkToken);
    } catch {
      collections[c] = [];
    }
  }

  const [embedded, icons, fonts] = await Promise.all([
    embedAssets(artifact, collections, api, opts.linkToken, progress, opts.assetNames),
    collectIcons(doc, progress),
    inlineFonts(doc, progress),
  ]);

  progress("Bibliothèques");
  const libs: string[] = [];
  for (const a of artifact.scriptAssets ?? []) {
    for (const href of a.css ?? []) {
      try {
        const css = await (await fetch(href)).text();
        libs.push(
          `<link rel="stylesheet" data-artifact-css="${escapeHtml(href)}" href="data:text/css;base64,${btoa(unescape(encodeURIComponent(css)))}">`
        );
      } catch {
        /* feuille en ligne */
      }
    }
    try {
      const code = await (await fetch(a.src)).text();
      libs.push(
        `<script data-artifact-script="${escapeHtml(a.src)}">${scriptSafe(code)}</script>`
      );
    } catch {
      /* lib chargée en ligne au lancement */
    }
  }

  const standalone: StandaloneData = {
    format: 1,
    slug,
    linkToken: opts.linkToken ?? null,
    artifact: {
      ...artifact,
      document: embedded.doc,
      canWrite: false,
      draft: false,
    },
    collections: embedded.collections,
    exportedAt: new Date().toISOString(),
  };
  const title = String(artifact.title || slug);
  const app = {
    api,
    icons,
    standalone,
    assetPrefix: ASSET_PREFIX,
    assetPath: API_ASSET_PATH.source,
  };
  const attrs = [
    `slug="${escapeHtml(slug)}"`,
    `open-link="false"`,
    `height="100%"`,
  ];
  if (opts.linkToken) attrs.push(`link-key="${escapeHtml(opts.linkToken)}"`);
  if (opts.theme) attrs.push(`theme="${escapeHtml(opts.theme)}"`);

  progress("Fichier");
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Artefacts (app autonome, format 1)">
<title>${escapeHtml(title)}</title>
${artifact.description ? `<meta name="description" content="${escapeHtml(String(artifact.description))}">` : ""}
<style>html,body{margin:0;height:100%}artifact-embed{display:block;height:100%}</style>
${fonts ? `<link rel="stylesheet" data-artifact-embed-fonts href="data:text/css;base64,${btoa(unescape(encodeURIComponent(fonts)))}">` : ""}
${libs.join("\n")}
</head>
<body>
<artifact-embed ${attrs.join(" ")}></artifact-embed>
<script type="application/json" id="afx-app">${jsonForScript(app)}</script>
<script type="application/json" id="afx-pack">${jsonForScript({virtual: manifest.virtual, entry: manifest.entry, files, assets: embedded.assets})}</script>
<script>${LOADER}</script>
</body>
</html>
`;
  const blob = new Blob([html], {type: "text/html"});
  return {
    blob,
    filename: filenameFor(slug, artifact.version),
    size: blob.size,
    addons,
    version: artifact.version,
  };
}
