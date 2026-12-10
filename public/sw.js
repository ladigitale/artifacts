/**
 * Service worker du viewer : les pages d'artefact déjà ouvertes restent consultables hors ligne.
 *
 * - Coquille (navigation) : réseau d'abord, copie gardée par adresse ; hors ligne, la copie de
 *   la page, sinon celle de l'accueil (le viewer est une SPA).
 * - Bundles hachés (/assets/*, /embed/chunks/*) : cache d'abord (immuables).
 * - API publique des artefacts (document, collections, sources, assets, manifeste, icônes) :
 *   réseau d'abord (une nouvelle version se voit dès qu'on est en ligne), dernière copie hors ligne.
 *   Jamais les brouillons (?draft=1), le direct (/live, Mercure) ni les écritures.
 * - jsDelivr, cdnjs (icônes) et Google Fonts (libs, icônes et polices versionnées) : cache d'abord.
 *
 * Messages de la page : `{type: "warm", urls}` met en cache des adresses du document (assets
 * d'une vue pas encore ouverte), `{type: "store", url, body}` garde une réponse de l'API déjà lue par la
 * page (document joint à la page d'artefact), `{type: "clear-data"}` vide les copies de l'API (déconnexion).
 */
const VERSION = "v3";
const SHELL = `artifacts-shell-${VERSION}`;
const STATIC = `artifacts-static-${VERSION}`;
const DATA = `artifacts-data-${VERSION}`;
const KEEP = new Set([SHELL, STATIC, DATA]);
/** Au-delà, les plus anciennes copies partent (ordre d'insertion du cache) : bundles des déploiements passés, vieilles versions. */
const MAX_ENTRIES = {[STATIC]: 800, [DATA]: 400};

const CDN_HOSTS = new Set([
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
]);
const PUBLIC_API =
  /^\/api\/public\/artifacts\/[^/]+(?:\/(?:collections\/[^/]+|sources\/[^/]+|assets\/.+|manifest\.webmanifest|icon\.(?:svg|png)|og\.png))?$/;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => !KEEP.has(n)).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

/** @returns {"shell" | "static" | "data" | "cdn" | null} */
function kindOf(request) {
  if (request.method !== "GET") return null;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.origin !== self.location.origin)
    return null;
  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") return "shell";
    if (
      url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/embed/chunks/") ||
      url.pathname.startsWith("/embed/assets/")
    )
      return "static";
    // Paquet de l'app autonome (20 Mo, lu seulement à l'export) : jamais en cache.
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/standalone/")) return null;
    return "shell";
  }
  if (CDN_HOSTS.has(url.hostname)) return "cdn";
  if (PUBLIC_API.test(url.pathname) && url.searchParams.get("draft") !== "1")
    return "data";
  return null;
}

/** Réponse utilisable en copie : complète et sans erreur (opaque accepté pour les CDN). */
function storable(response, allowOpaque) {
  if (!response) return false;
  if (response.type === "opaque") return allowOpaque;
  return response.ok && response.status !== 206;
}

async function put(cacheName, key, response) {
  const cache = await caches.open(cacheName);
  await cache.put(key, response);
  const max = MAX_ENTRIES[cacheName];
  if (max) {
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - max)))
      await cache.delete(old);
  }
}

async function networkFirst(event, cacheName, fallbackKey) {
  const {request} = event;
  try {
    const response = await fetch(request);
    if (storable(response, false))
      event.waitUntil(put(cacheName, request.url, response.clone()));
    return response;
  } catch (e) {
    const cache = await caches.open(cacheName);
    const hit =
      (await cache.match(request.url, {ignoreVary: true})) ??
      (fallbackKey ? await cache.match(fallbackKey) : undefined);
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(event, cacheName) {
  const {request} = event;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, {ignoreVary: true});
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response, true))
    event.waitUntil(put(cacheName, request, response.clone()));
  return response;
}

self.addEventListener("fetch", (event) => {
  const kind = kindOf(event.request);
  if (!kind) return;
  if (kind === "shell") {
    // Sans copie de la page : la coquille de l'accueil (même index.html pour toutes les routes).
    const fallback =
      event.request.mode === "navigate"
        ? new URL("/", self.location.origin).href
        : undefined;
    event.respondWith(networkFirst(event, SHELL, fallback));
  } else if (kind === "data") {
    event.respondWith(networkFirst(event, DATA));
  } else {
    event.respondWith(cacheFirst(event, STATIC));
  }
});

async function warm(urls) {
  const cache = await caches.open(DATA);
  const statics = await caches.open(STATIC);
  for (const raw of urls.slice(0, 200)) {
    const request = new Request(raw, {mode: "cors", credentials: "omit"});
    const kind = kindOf(request);
    if (kind !== "data" && kind !== "cdn") continue;
    const target = kind === "data" ? cache : statics;
    if (await target.match(request, {ignoreVary: true})) continue;
    try {
      const response = await fetch(request);
      if (storable(response, false))
        await put(kind === "data" ? DATA : STATIC, request.url, response);
    } catch {
      /* hors ligne ou refus CORS : tant pis, l'asset sera copié à sa première lecture */
    }
  }
}

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "warm" && Array.isArray(msg.urls)) {
    event.waitUntil(warm(msg.urls.filter((u) => typeof u === "string")));
  } else if (msg.type === "store" && typeof msg.url === "string" && typeof msg.body === "string") {
    // Document joint à la page (lecture publique, sans brouillon) : même copie que sa requête à l'API.
    const request = new Request(msg.url);
    if (kindOf(request) === "data")
      event.waitUntil(
        put(DATA, request.url, new Response(msg.body, {headers: {"Content-Type": "application/json"}}))
      );
  } else if (msg.type === "clear-data") {
    event.waitUntil(caches.delete(DATA));
  }
});
