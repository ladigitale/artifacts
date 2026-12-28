import {
  clearArtifactsAccount,
  getApiRoot,
  loadArtifactsAccount,
  saveArtifactsAccount,
  type ArtifactsAccount,
} from "./account";
import {loadApiBaseUrl, normalizeApiBase} from "./api-base";
import {storeOfflineData} from "../offline";
import {standaloneArtifact, standaloneCollection, standaloneData} from "../standalone";

export type ArtifactSummary = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  visibility: string;
  url: string;
  updatedAt: string;
  createdAt?: string;
  datasetId: string;
  currentVersion: number;
  hasLinkToken?: boolean;
  linkToken?: string | null;
  /** Catégories : étiquettes de l'espace, la première est celle des cartes. */
  tags?: ArtifactTag[];
};

export type ArtifactTag = {id?: string; name: string; color: string};

export type ArtifactPatch = {
  title?: string;
  description?: string | null;
  slug?: string;
  visibility?: string;
  /** Noms d'étiquettes (créées au besoin dans l'espace) ; `[]` les retire. */
  tags?: string[];
};

/** Carte publique d'un artefact (vitrine) : titre, description, catégories. */
export type PublicArtifactCard = {slug: string; title: string; description?: string | null; tags: ArtifactTag[]};

/** Cartes des artefacts publics demandés, dans l'ordre (les autres sont omis) ; `[]` si l'API ne répond pas. */
export async function fetchPublicCards(slugs: string[]): Promise<PublicArtifactCard[]> {
  if (!slugs.length) return [];
  try {
    const data = await apiFetch<{cards?: PublicArtifactCard[]}>(`/public/artifacts/_cards?slugs=${encodeURIComponent(slugs.join(","))}`);
    return Array.isArray(data.cards) ? data.cards : [];
  } catch {
    return [];
  }
}

export type PublicArtifact = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  document: Record<string, unknown>;
  scriptAssets?: {
    id: string;
    src: string;
    integrity?: string;
    css?: string[];
    global?: string;
  }[];
  concordeVersion: string;
  version: number;
  /** Vrai quand la version affichée est un brouillon non publié (membres, `?draft=1`). */
  draft?: boolean;
  updatedAt: string;
  collections: string[];
  canWrite?: boolean;
  visibility: string;
};

/** Erreur HTTP de l’API (garde le statut pour distinguer 403 / 429 / 5xx). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  account?: ArtifactsAccount | null,
): Promise<T> {
  const acc = account === undefined ? loadArtifactsAccount() : account;
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (acc?.token) {
    headers.set("Authorization", `Bearer ${acc.token}`);
  }
  const base = acc ? getApiRoot(acc) : `${normalizeApiBase(loadApiBaseUrl())}/api`;
  const res = await fetch(`${base}${path}`, {...init, headers});
  if (res.status === 401 && acc) {
    clearArtifactsAccount();
    // Lecture publique (artefact public ou par lien, run…) : un jeton périmé ne doit pas la bloquer,
    // on la refait sans compte.
    if (path.startsWith("/public/")) return apiFetch<T>(path, init, null);
    throw new Error("Session expirée");
  }
  if (!res.ok) {
    const text = await res.text();
    throw new ApiError(text || `HTTP ${res.status}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Dossier de modération (super admin) : un contenu signalé dans un artefact. */
export type ModerationItem = {
  id: string;
  kind: "place" | "message" | "visitor" | "route";
  status: "open" | "kept" | "hidden" | "deleted";
  reports: number;
  firstReportedAt: string;
  lastReportedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  artifact: {slug: string; title: string};
  content: null | {label: string; hidden: boolean; deleted: boolean; text: string | null; pseudo: string | null; image: string | null; audio: string | null; at: string | null};
};

export async function listModeration(status: string): Promise<{items: ModerationItem[]; open: number}> {
  return apiFetch(`/admin/moderation${status ? `?status=${encodeURIComponent(status)}` : ""}`);
}

export async function decideModeration(id: string, action: "keep" | "hide" | "delete"): Promise<ModerationItem> {
  return apiFetch(`/admin/moderation/${encodeURIComponent(id)}`, {method: "POST", body: JSON.stringify({action})});
}

type MeResponse = {superAdmin?: boolean; user?: {superAdmin?: boolean; roles?: string[]}};

/**
 * Droits du compte, lus sur /auth/me (`{user: {…, roles, superAdmin}, quotas}`).
 * `superAdmin` = ROLE_ADMIN + e-mail dans OPS_DEPLOY_USERS côté Tadaaa ; `admin` = ROLE_ADMIN.
 */
export async function getAccountRights(): Promise<{admin: boolean; superAdmin: boolean}> {
  try {
    const me = await apiFetch<MeResponse>("/auth/me");
    const superAdmin = me?.user?.superAdmin === true || me?.superAdmin === true;
    const admin = superAdmin || (me?.user?.roles ?? []).includes("ROLE_ADMIN");
    return {admin, superAdmin};
  } catch {
    return {admin: false, superAdmin: false};
  }
}

/** Compte super admin ? (une session ouverte avant l'ajout du champ ne le porte pas). */
export async function isSuperAdmin(): Promise<boolean> {
  return (await getAccountRights()).superAdmin;
}

export async function exchangeHandoff(
  apiBaseUrl: string,
  code: string,
): Promise<ArtifactsAccount> {
  const base = normalizeApiBase(apiBaseUrl);
  const res = await fetch(`${base}/api/auth/handoff/exchange`, {
    method: "POST",
    headers: {"Content-Type": "application/json", Accept: "application/json"},
    body: JSON.stringify({code}),
  });
  if (!res.ok) {
    throw new Error("Handoff invalide ou expiré — reconnectez-vous via Tadaaa");
  }
  const body = (await res.json()) as {
    token: string;
    user?: ArtifactsAccount["user"];
  };
  const account: ArtifactsAccount = {
    apiBaseUrl: base,
    token: body.token,
    user: body.user,
  };
  saveArtifactsAccount(account);
  return account;
}

function tadaaaWebUrl(): string {
  return (
    (typeof import.meta !== "undefined" &&
      import.meta.env?.VITE_TADAAA_URL &&
      String(import.meta.env.VITE_TADAAA_URL)) ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

export function tadaaaLoginUrl(returnTo: string): string {
  const url = new URL("/account/login", tadaaaWebUrl());
  url.searchParams.set("return_to", returnTo);
  return url.toString();
}

/** Inscription Tadaaa ; `returnTo` est repris dans le lien de confirmation envoyé par email. */
export function tadaaaRegisterUrl(returnTo: string): string {
  const url = new URL("/account/register", tadaaaWebUrl());
  url.searchParams.set("return_to", returnTo);
  return url.toString();
}

/**
 * Adresse de retour après connexion ou inscription. `next` voyage dans l'URL (et non en
 * sessionStorage) : le lien de confirmation d'email s'ouvre dans un nouvel onglet.
 */
export function cloudReturnUrl(next = "/admin"): string {
  const url = new URL("/cloud", location.origin);
  if (next !== "/admin") url.searchParams.set("next", next);
  return url.toString();
}

/** Chemin interne sûr (jamais une autre origine). */
export function safeNextPath(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  return /^\/(?![\/\\])[\w\-./?=&%#]*$/.test(v) ? v : "";
}

/** Adresse du serveur MCP de Tadaaa (même origine que l'API). */
export function mcpServerUrl(): string {
  const acc = loadArtifactsAccount();
  return `${normalizeApiBase(acc?.apiBaseUrl ?? loadApiBaseUrl()).replace(/\/api$/, "")}/mcp`;
}

/** Jeton d'accès personnel pour les clients MCP sans OAuth (Cursor…). Affiché une seule fois. */
export async function createMcpAccessToken(name: string): Promise<{plainToken: string; mcpUrl: string}> {
  return apiFetch<{plainToken: string; mcpUrl: string}>("/access-tokens", {
    method: "POST",
    body: JSON.stringify({name}),
  });
}

/** Pages légales, servies par l'app Tadaaa (éditeur, CGU, confidentialité). */
export function tadaaaLegalUrl(doc: "mentions" | "terms" | "privacy" | "cookies"): string {
  return new URL(`/legal/${doc}`, tadaaaWebUrl()).toString();
}

/** Page « Assistant IA » de Tadaaa (fournisseur, modèle, clé de l'agent). */
export function tadaaaAssistantSettingsUrl(): string {
  return new URL("/connectivity/assistant", tadaaaWebUrl()).toString();
}

/** État des réglages de l'agent de l'utilisateur (la clé n'est jamais renvoyée). */
export type AgentSettingsStatus = {
  configured: boolean;
  serverKeyAvailable: boolean;
  provider: string;
  model: string;
};

export async function fetchAgentSettingsStatus(): Promise<AgentSettingsStatus> {
  return apiFetch<AgentSettingsStatus>("/agent/settings");
}

/** Conversation de l'agent (historique de l'atelier). */
export type AgentThreadSummary = {
  threadId: string;
  title: string;
  artifactSlug: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentThread = AgentThreadSummary & {
  /** Journal à rejouer dans le chat (`ChatLogEntry`, agent-stack). */
  entries: unknown[];
  preview: {document?: Record<string, unknown>} | null;
  published: {slug?: string; url?: string; version?: number} | null;
};

export async function listAgentThreads(): Promise<AgentThreadSummary[]> {
  return (await apiFetch<{threads: AgentThreadSummary[]}>("/agent/artifacts/threads")).threads ?? [];
}

export async function getAgentThread(threadId: string): Promise<AgentThread> {
  return apiFetch(`/agent/artifacts/threads/${encodeURIComponent(threadId)}`);
}

export async function renameAgentThread(threadId: string, title: string): Promise<AgentThreadSummary> {
  return apiFetch(`/agent/artifacts/threads/${encodeURIComponent(threadId)}`, {
    method: "PATCH",
    body: JSON.stringify({title}),
  });
}

export async function deleteAgentThread(threadId: string): Promise<void> {
  await apiFetch(`/agent/artifacts/threads/${encodeURIComponent(threadId)}`, {method: "DELETE"});
}

export async function listMyArtifacts(): Promise<ArtifactSummary[]> {
  const data = await apiFetch<{member?: ArtifactSummary[]}>("/artifacts");
  return data.member ?? [];
}

/** Assets d'un artefact (membres du jeu de données) : `{name, contentType, sizeBytes, sha256}`. */
export async function listArtifactAssets(id: string): Promise<{name: string; contentType: string; sizeBytes: number; sha256: string}[]> {
  const res = await apiFetch<{member?: {name: string; contentType: string; sizeBytes: number; sha256: string}[]}>(
    `/artifacts/${encodeURIComponent(id)}/assets`,
  );
  return res.member ?? [];
}

/** Octets d'un asset par l'adresse publique (jeton de lien, compte connecté pour un artefact privé). */
export async function fetchArtifactAssetBlob(slug: string, name: string, linkToken?: string | null): Promise<Blob> {
  const acc = loadArtifactsAccount();
  const headers = new Headers();
  if (acc?.token) headers.set("Authorization", `Bearer ${acc.token}`);
  const base = acc ? getApiRoot(acc) : `${normalizeApiBase(loadApiBaseUrl())}/api`;
  const q = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  const res = await fetch(`${base}/public/artifacts/${encodeURIComponent(slug)}/assets/${encodeURIComponent(name)}${q}`, {headers});
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  return res.blob();
}

export async function getArtifact(idOrSlug: string): Promise<ArtifactSummary & {document?: Record<string, unknown>}> {
  return apiFetch(`/artifacts/${encodeURIComponent(idOrSlug)}`);
}

export async function patchArtifact(
  idOrSlug: string,
  patch: ArtifactPatch,
): Promise<ArtifactSummary> {
  return apiFetch(`/artifacts/${encodeURIComponent(idOrSlug)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function deleteArtifact(idOrSlug: string): Promise<void> {
  await apiFetch(`/artifacts/${encodeURIComponent(idOrSlug)}`, {method: "DELETE"});
}

export type ResourceKind = "shader" | "model3d" | "data" | "image" | "audio";

export type ResourceSummary = {
  ref: string;
  source: "mine" | "base";
  kind: ResourceKind | string;
  slug: string;
  name: string;
  description?: string | null;
  tags: string[];
  prompt?: string | null;
  contentType?: string | null;
  version: number;
  sizeBytes?: number;
  sha256?: string;
  base?: {ref: string; version: number; latest: number} | null;
  updateAvailable?: boolean;
  createdAt?: string;
  updatedAt?: string;
  license?: string;
  channels?: unknown;
  params?: unknown;
};

export type ResourceVersion = {version: number; sizeBytes?: number; sha256?: string; createdAt?: string};

export type ResourceQuery = {q?: string; kind?: string; tag?: string; base?: boolean; limit?: number; offset?: number};

export async function listResources(query: ResourceQuery = {}): Promise<ResourceSummary[]> {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  if (query.kind) p.set("kind", query.kind);
  if (query.tag) p.set("tag", query.tag);
  if (query.base !== undefined) p.set("base", query.base ? "1" : "0");
  if (query.limit) p.set("limit", String(query.limit));
  if (query.offset) p.set("offset", String(query.offset));
  const qs = p.toString();
  const data = await apiFetch<{member?: ResourceSummary[]}>(`/resources${qs ? `?${qs}` : ""}`);
  return data.member ?? [];
}

export async function getResource(ref: string): Promise<{resource: ResourceSummary; versions: ResourceVersion[]}> {
  const data = await apiFetch<{resource: ResourceSummary; versions?: ResourceVersion[]}>(
    `/resources/${encodeURIComponent(ref)}`,
  );
  return {resource: data.resource, versions: data.versions ?? []};
}

async function fetchResourceContent(ref: string, version?: number): Promise<Response> {
  const acc = loadArtifactsAccount();
  const base = acc ? getApiRoot(acc) : `${normalizeApiBase(loadApiBaseUrl())}/api`;
  const headers = new Headers();
  if (acc?.token) headers.set("Authorization", `Bearer ${acc.token}`);
  const q = version ? `?version=${version}` : "";
  const res = await fetch(`${base}/resources/${encodeURIComponent(ref)}/content${q}`, {headers});
  if (!res.ok) throw new ApiError(await res.text(), res.status);
  return res;
}

/** Contenu d’une ressource tel quel (texte ou binaire), pour l’afficher : image, son, modèle 3D, shader. */
export async function getResourceBlob(ref: string, version?: number): Promise<Blob> {
  return (await fetchResourceContent(ref, version)).blob();
}

/** Contenu brut (texte) d’une ressource ; null si binaire ou trop gros pour un aperçu. */
export async function getResourceContent(ref: string, version?: number, maxChars = 20000): Promise<string | null> {
  const res = await fetchResourceContent(ref, version);
  const type = res.headers.get("Content-Type") ?? "";
  if (!/^(text\/|application\/(json|xml|javascript))/.test(type)) return null;
  const text = await res.text();
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n… (tronqué)` : text;
}

/**
 * Met la copie à jour depuis la base : l’API exige le contenu, on relit donc la version
 * courante de la ressource de base puis on la ré-enregistre sous le même slug (`from` garde la ref).
 */
export async function updateResourceFromBase(r: ResourceSummary): Promise<void> {
  if (!r.base) throw new Error("Cette ressource ne vient pas de la base.");
  const content = await getResourceContent(r.base.ref, undefined, Number.MAX_SAFE_INTEGER);
  if (content === null) throw new Error("Contenu binaire : mise à jour non prise en charge ici.");
  await apiFetch("/resources", {
    method: "POST",
    body: JSON.stringify({
      kind: r.kind,
      name: r.name,
      slug: r.slug,
      description: r.description ?? undefined,
      tags: r.tags,
      prompt: r.prompt ?? undefined,
      from: r.base.ref,
      content,
    }),
  });
}

export type ResourceUpdate = {
  file: string;
  ref: string;
  usedVersion: number;
  latestVersion: number | null;
  updateAvailable: boolean;
  /** Le fichier a été modifié dans l’artefact depuis la copie. */
  modified: boolean;
  /** La ressource d’origine n’existe plus. */
  missing: boolean;
};

/** Ressources copiées dans un artefact et état de mise à jour (propriétaire seulement). */
export async function listResourceUpdates(slug: string): Promise<ResourceUpdate[]> {
  const data = await apiFetch<{member?: ResourceUpdate[]}>(`/artifacts/${encodeURIComponent(slug)}/resource-updates`);
  return data.member ?? [];
}

export async function applyResourceUpdates(
  slug: string,
  opts: {files?: string[]; force?: boolean} = {},
): Promise<{updated: string[]; skipped: {file: string; reason: string}[]}> {
  return apiFetch(`/artifacts/${encodeURIComponent(slug)}/resource-updates`, {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

export async function deleteResource(slug: string): Promise<void> {
  await apiFetch(`/resources/${encodeURIComponent(slug)}`, {method: "DELETE"});
}

export async function rotateLink(idOrSlug: string): Promise<ArtifactSummary> {
  return apiFetch(`/artifacts/${encodeURIComponent(idOrSlug)}/rotate-link`, {
    method: "POST",
    body: "{}",
  });
}

/** URL partageable locale (viewer) ; préfère `url` API si absolue du même host viewer. */
export function artifactSharePath(a: Pick<ArtifactSummary, "slug" | "url" | "visibility">): string {
  try {
    const u = new URL(a.url, location.origin);
    if (u.origin === location.origin) {
      return `${u.pathname}${u.search}`;
    }
  } catch {
    /* ignore */
  }
  return `/${a.slug}/`;
}

/**
 * Document joint à la page par le serveur (`<script type="application/json" id="artifact-data">`, page d'artefact
 * de l'API) : la lecture publique de la version en ligne, identique à `GET /public/artifacts/{slug}`, sans requête
 * de plus après le JavaScript. Lu une fois (la navigation suivante redemande l'API), seulement pour le slug et la
 * clé de lien de la page, sans brouillon et sans compte (`canWrite` dépend du compte). Copié pour le hors-ligne
 * comme la réponse de l'API l'aurait été.
 */
function inlineArtifact(slug: string, linkToken: string | null, query: string): PublicArtifact | null {
  if (typeof document === "undefined" || query.includes("draft=")) return null;
  const el = document.getElementById("artifact-data");
  if (!(el instanceof HTMLScriptElement) || el.type !== "application/json") return null;
  el.remove();
  if (el.dataset.slug !== slug || (el.dataset.k ?? "") !== (linkToken ?? "") || loadArtifactsAccount()) return null;
  try {
    const body = JSON.parse(el.textContent ?? "") as PublicArtifact;
    if (!body || typeof body !== "object" || body.slug !== slug || !body.document) return null;
    storeOfflineData(`${normalizeApiBase(loadApiBaseUrl())}/api/public/artifacts/${encodeURIComponent(slug)}${query}`, el.textContent ?? "");
    return body;
  } catch {
    return null;
  }
}

export async function fetchPublicArtifact(
  slug: string,
  linkToken?: string | null,
): Promise<PublicArtifact> {
  const params = new URLSearchParams();
  if (linkToken) params.set("k", linkToken);
  // Brouillon : ?draft=1 dans l'URL de la page (l'API ne le sert qu'aux membres du jeu).
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("draft") === "1") params.set("draft", "1");
  const q = params.toString() ? `?${params}` : "";
  // Toujours revalidé auprès de l'API (ETag, 304 sans corps) : une nouvelle version publiée
  // (update_artifact, promote_artifact) se voit dès le chargement suivant, même si le navigateur
  // garde une copie servie avec un `max-age`.
  const load = () => apiFetch<PublicArtifact>(`/public/artifacts/${encodeURIComponent(slug)}${q}`, {cache: "no-cache"});
  const inline = inlineArtifact(slug, linkToken ?? null, q);
  if (inline) return inline;
  // App autonome : l'artefact du fichier, ou sa version en ligne plus récente.
  const standalone = standaloneData();
  if (standalone && standalone.slug === slug) return standaloneArtifact(standalone, load);
  return load();
}

export async function fetchPublicCollection(
  slug: string,
  collection: string,
  linkToken?: string | null,
  readKey?: string | null,
  query?: {sort?: string; limit?: number},
): Promise<unknown[]> {
  const params = new URLSearchParams();
  if (linkToken) params.set("k", linkToken);
  if (readKey) params.set("rk", readKey);
  // Tri / limite faits par le serveur (sources.<x>.sort / limit) : classement sans tout télécharger.
  if (query?.sort) params.set("sort", query.sort);
  if (query?.limit && query.limit > 0) params.set("limit", String(Math.floor(query.limit)));
  const q = params.toString() ? `?${params}` : "";
  // Lecture anonyme servie avec `max-age=30` : sans `no-store`, le navigateur rendrait la même
  // copie pendant 30 s, quelle que soit la cadence de relecture.
  const load = async () => {
    const data = await apiFetch<{member?: unknown[]}>(
      `/public/artifacts/${encodeURIComponent(slug)}/collections/${encodeURIComponent(collection)}${q}`,
      {cache: "no-store"},
    );
    return data.member ?? [];
  };
  const standalone = standaloneData();
  if (standalone && standalone.slug === slug) return standaloneCollection(standalone, collection, load, query?.limit);
  return load();
}

/**
 * Source d'API d'un artefact publié (`data.sources.<x>.api`) : `GET …/sources/{nom}?p[param]=…`.
 * Tadaaa relit la déclaration dans le document en ligne et n'accepte du visiteur que les paramètres
 * de `vary`. Réponse `{data}` (JSON de l'API, donnée externe).
 */
export async function fetchApiSource(
  slug: string,
  name: string,
  params: Record<string, string>,
  linkToken?: string | null,
): Promise<unknown> {
  const q = new URLSearchParams();
  if (linkToken) q.set("k", linkToken);
  for (const [k, v] of Object.entries(params)) q.set(`p[${k}]`, v);
  const qs = q.toString() ? `?${q}` : "";
  const res = await apiFetch<{data?: unknown}>(`/public/artifacts/${encodeURIComponent(slug)}/sources/${encodeURIComponent(name)}${qs}`);
  return res.data ?? null;
}

export type CollectionLiveCredentials ={hubUrl: string; token: string; topic: string; expiresIn: number};

/**
 * Abonnement en direct à une collection (`GET …/collections/{nom}/live`, mêmes droits que la
 * lecture) : `null` si l'API n'a pas de hub Mercure ou ne connaît pas encore cette route.
 */
export async function fetchCollectionLive(
  slug: string,
  collection: string,
  linkToken?: string | null,
  readKey?: string | null,
): Promise<CollectionLiveCredentials | null> {
  const params = new URLSearchParams();
  if (linkToken) params.set("k", linkToken);
  if (readKey) params.set("rk", readKey);
  const q = params.toString() ? `?${params}` : "";
  try {
    const data = await apiFetch<{mercure?: CollectionLiveCredentials | null}>(
      `/public/artifacts/${encodeURIComponent(slug)}/collections/${encodeURIComponent(collection)}/live${q}`,
      {cache: "no-store"},
    );
    const m = data.mercure;
    return m && typeof m.hubUrl === "string" && typeof m.token === "string" && typeof m.topic === "string" ? m : null;
  } catch {
    return null;
  }
}

/**
 * Lit un fichier JSON stocké comme asset de l'artefact (`data.sources.<x> = {asset}`).
 * Le jeton de session n'est joint que vers l'hôte de l'API : l'URL reçue du document n'est jamais
 * une raison d'envoyer le jeton ailleurs.
 */
export async function fetchAssetJson(url: string): Promise<unknown> {
  const acc = loadArtifactsAccount();
  const headers = new Headers({Accept: "application/json"});
  try {
    const apiOrigin = new URL(`${normalizeApiBase(loadApiBaseUrl())}/`, location.href).origin;
    if (acc?.token && new URL(url, location.href).origin === apiOrigin) {
      headers.set("Authorization", `Bearer ${acc.token}`);
    }
  } catch {
    /* URL illisible : requête sans jeton */
  }
  const res = await fetch(url, {headers});
  if (!res.ok) throw new ApiError((await res.text()) || `HTTP ${res.status}`, res.status);
  return res.json();
}

export class IntakeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number | null,
  ) {
    super(message);
  }
}

/** Envoi anonyme vers une collection `intake` (collecte ouverte par l’éditeur). */
export async function postIntakeRecord(
  slug: string,
  collection: string,
  data: Record<string, unknown>,
  code?: string | null,
  linkToken?: string | null,
): Promise<{id: string}> {
  const q = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  const base = `${normalizeApiBase(loadApiBaseUrl())}/api`;
  const headers = new Headers({Accept: "application/json", "Content-Type": "application/json"});
  // Membre connecté (artefact ouvert sans `?k=`) : le jeton n'est joint que vers l'hôte de l'API.
  const acc = loadArtifactsAccount();
  try {
    if (acc?.token && new URL(getApiRoot(acc), location.href).origin === new URL(base, location.href).origin) {
      headers.set("Authorization", `Bearer ${acc.token}`);
    }
  } catch {
    /* URL illisible : envoi anonyme */
  }
  const res = await fetch(
    `${base}/public/artifacts/${encodeURIComponent(slug)}/collections/${encodeURIComponent(collection)}/records${q}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(code ? {data, code} : {data}),
    },
  );
  if (res.ok) return (await res.json()) as {id: string};
  let message = `HTTP ${res.status}`;
  try {
    const j = (await res.json()) as {detail?: string; title?: string; error?: string};
    message = j.detail || j.error || j.title || message;
  } catch {
    /* corps non JSON */
  }
  const ra = Number(res.headers.get("Retry-After"));
  throw new IntakeError(message, res.status, Number.isFinite(ra) && ra > 0 ? ra : null);
}

/** Valide ou retire un envoi d'une collecte `moderated` (éditeur connecté du jeu ; refusé par l'API sinon). */
export async function moderateIntakeRecord(slug: string, collection: string, record: string, op: "approve" | "delete"): Promise<void> {
  const path = `/artifacts/${encodeURIComponent(slug)}/collections/${encodeURIComponent(collection)}/records/${encodeURIComponent(record)}`;
  await apiFetch<unknown>(op === "approve" ? `${path}/approve` : path, {method: op === "approve" ? "POST" : "DELETE"});
}

/**
 * Message d'un visiteur à l'auteur·e (`data.messages.enabled` dans le document publié) :
 * `POST /api/public/artifacts/{slug}/messages`, anonyme.
 */
export async function postArtifactMessage(
  slug: string,
  body: {text: string; contact?: string},
  linkToken?: string | null,
): Promise<void> {
  const q = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  const base = `${normalizeApiBase(loadApiBaseUrl())}/api`;
  const res = await fetch(`${base}/public/artifacts/${encodeURIComponent(slug)}/messages${q}`, {
    method: "POST",
    credentials: "omit",
    headers: {Accept: "application/json", "Content-Type": "application/json"},
    body: JSON.stringify(body.contact ? body : {text: body.text}),
  });
  if (res.ok) return;
  let message = `HTTP ${res.status}`;
  try {
    const j = (await res.json()) as {detail?: string; title?: string; error?: string};
    message = j.detail || j.error || j.title || message;
  } catch {
    /* corps non JSON */
  }
  throw new ApiError(message, res.status);
}

export async function listVersions(idOrSlug: string): Promise<
  {version: number; createdAt: string; note?: string | null; current: boolean}[]
> {
  const data = await apiFetch<{member?: {version: number; createdAt: string; note?: string | null; current: boolean}[]}>(
    `/artifacts/${encodeURIComponent(idOrSlug)}/versions`,
  );
  return data.member ?? [];
}

export async function restoreVersion(idOrSlug: string, n: number): Promise<unknown> {
  return apiFetch(`/artifacts/${encodeURIComponent(idOrSlug)}/versions/${n}/restore`, {
    method: "POST",
    body: "{}",
  });
}

/** Enregistrements d'une collection, lus en tant que membre du jeu de données. */
export async function listRecords(artifactId: string, collection: string): Promise<{id: string; data: unknown}[]> {
  const data = await apiFetch<{member?: {id: string; data: unknown}[]}>(
    `/artifacts/${encodeURIComponent(artifactId)}/collections/${encodeURIComponent(collection)}/records`,
  );
  return data.member ?? [];
}

export async function createRecord(artifactId: string, collection: string, data: unknown): Promise<{id: string}> {
  return apiFetch(`/artifacts/${encodeURIComponent(artifactId)}/collections/${encodeURIComponent(collection)}/records`, {
    method: "POST",
    body: JSON.stringify({data}),
  });
}

export async function updateRecord(artifactId: string, collection: string, recordId: string, data: unknown): Promise<unknown> {
  return apiFetch(
    `/artifacts/${encodeURIComponent(artifactId)}/collections/${encodeURIComponent(collection)}/records/${encodeURIComponent(recordId)}`,
    {method: "PATCH", body: JSON.stringify({data})},
  );
}
