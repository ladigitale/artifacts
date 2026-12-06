import {dp, get} from "@supersoniks/concorde/utils";
import {loadApiBaseUrl, normalizeApiBase} from "./cloud/api-base";
import {detectInAppBrowser} from "./in-app-browser";

/**
 * Statistiques d'usage anonymes, pour tous les artefacts publiés : le viewer envoie à Tadaaa
 * - une ouverture (`open`) : appareil (mobile / ordinateur) et provenance (hôte du référent) ;
 * - le temps passé (`time`), une fois, quand la page est quittée ou masquée ;
 * - les valeurs suivies (`track`) que le document déclare : `data.stats.track = {"niveau": "game.depth"}`
 *   compte une fois par visite chaque valeur prise par ce chemin.
 * Aucun cookie, aucun identifiant : Tadaaa ne garde que des compteurs par jour. Rien n'est envoyé
 * pour un brouillon, un aperçu, une intégration, un membre qui peut modifier l'artefact, ni quand le
 * navigateur demande de ne pas être suivi (Global Privacy Control, Do Not Track).
 */

export type StatsDef = {track?: Record<string, string>};

type Hit =
  | {kind: "open"; device: "mobile" | "desktop"; ref: string}
  | {kind: "time"; ms: number}
  | {kind: "track"; name: string; value: string};

const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const PATH = /^[A-Za-z_][\w:-]*(\.[\w:-]+)*$/;
const MAX_TRACKS = 10;
/** Valeurs distinctes envoyées au plus par nom et par visite (le serveur borne aussi par jour). */
const MAX_VALUES = 64;

export function usageAllowed(): boolean {
  if (typeof navigator === "undefined" || typeof location === "undefined") return false;
  const nav = navigator as Navigator & {globalPrivacyControl?: boolean};
  if (nav.globalPrivacyControl === true || nav.doNotTrack === "1") return false;
  return new URLSearchParams(location.search).get("draft") !== "1";
}

/** Hôte du référent, sans `www.` ; l'app hôte quand c'est un navigateur intégré (Instagram n'envoie pas de référent). */
export function refererHost(referrer: string = document.referrer, ua: string = navigator.userAgent): string {
  const app = detectInAppBrowser(ua)?.app;
  const inApp: Record<string, string> = {Instagram: "instagram.com", Facebook: "facebook.com", TikTok: "tiktok.com", Snapchat: "snapchat.com", LinkedIn: "linkedin.com", Pinterest: "pinterest.com", X: "x.com", LINE: "line.me"};
  try {
    // `l.instagram.com`, `m.facebook.com`… : sous-domaines de redirection ramenés au site.
    const host = new URL(referrer).hostname.toLowerCase().replace(/^(www|l|lm|m|out)\./, "");
    if (host && host !== location.hostname.toLowerCase()) return host.replace(/[^a-z0-9.-]/g, "").slice(0, 64);
  } catch {
    /* pas de référent */
  }
  return app ? (inApp[app] ?? "") : "";
}

function deviceOf(): "mobile" | "desktop" {
  try {
    if (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 900) return "mobile";
  } catch {
    /* ignore */
  }
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? "mobile" : "desktop";
}

/** Une valeur suivie, en texte court (les objets et listes ne sont pas comptés). */
export function trackValue(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : null;
  if (typeof v === "string") return v.trim().slice(0, 32) || null;
  return null;
}

export function readTracks(def: unknown): [string, string][] {
  const track = (def as StatsDef | null | undefined)?.track;
  if (!track || typeof track !== "object" || Array.isArray(track)) return [];
  return Object.entries(track)
    .filter(([name, path]) => NAME.test(name) && typeof path === "string" && path.length <= 128 && PATH.test(path))
    .slice(0, MAX_TRACKS);
}

function send(slug: string, linkToken: string | null, hit: Hit): void {
  const q = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  const url = `${normalizeApiBase(loadApiBaseUrl())}/api/public/artifacts/${encodeURIComponent(slug)}/stats${q}`;
  try {
    // text/plain : pas de requête préliminaire CORS, et `keepalive` laisse partir le dernier envoi quand la page se ferme.
    void fetch(url, {method: "POST", keepalive: true, credentials: "omit", headers: {"Content-Type": "text/plain;charset=UTF-8"}, body: JSON.stringify(hit)}).catch(() => {});
  } catch {
    /* jamais bloquant */
  }
}

/**
 * Démarre la mesure d'une page d'artefact ; `path` traduit un chemin du document en nom de DataProvider
 * (espace de noms du viewer). Retourne la fonction d'arrêt (sans envoi du temps passé).
 */
export function startUsage(slug: string, linkToken: string | null, stats: unknown, path: (p: string) => string): () => void {
  if (!slug || !usageAllowed()) return () => {};
  const t0 = performance.now();
  send(slug, linkToken, {kind: "open", device: deviceOf(), ref: refererHost()});

  let timeSent = false;
  const leave = () => {
    if (timeSent) return;
    timeSent = true;
    send(slug, linkToken, {kind: "time", ms: Math.round(performance.now() - t0)});
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") leave();
  };
  addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", onVisibility);

  const offs: (() => void)[] = [];
  for (const [name, p] of readTracks(stats)) {
    const full = path(p);
    const seen = new Set<string>();
    const check = () => {
      const v = trackValue(get(full));
      if (v === null || seen.has(v) || seen.size >= MAX_VALUES) return;
      seen.add(v);
      send(slug, linkToken, {kind: "track", name, value: v});
    };
    try {
      const provider = dp(full.split(".")[0]) as {onAssign?: (cb: () => void) => void; offAssign?: (cb: () => void) => void};
      // Appelé à chaque action d'un store : seule la lecture du chemin et la comparaison sont faites ici.
      const cb = () => queueMicrotask(check);
      provider.onAssign?.(cb);
      offs.push(() => provider.offAssign?.(cb));
    } catch {
      /* ignore */
    }
    check();
  }
  return () => {
    removeEventListener("pagehide", leave);
    document.removeEventListener("visibilitychange", onVisibility);
    offs.forEach((off) => off());
  };
}
