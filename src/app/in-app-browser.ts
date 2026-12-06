/**
 * Navigateurs intégrés aux apps (Instagram, Facebook, TikTok…) : WebGL, audio, plein écran, presse-papiers et
 * stockage y sont souvent bridés. Le viewer propose d'ouvrir l'artefact dans le navigateur du téléphone.
 */

const APPS: [RegExp, string][] = [
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|\bFB4A\b|MessengerForiOS|\bOrca-Android\b/i, "Facebook"],
  [/musical_ly|Bytedance|TikTok|trill_/i, "TikTok"],
  [/Snapchat/i, "Snapchat"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Pinterest/i, "Pinterest"],
  [/Twitter|TwitterAndroid/i, "X"],
  [/\bLine\//i, "LINE"],
];

export interface InAppBrowser {
  app: string;
  os: "ios" | "android" | "other";
}

/** App hôte reconnue dans l'agent utilisateur, ou `null` dans un vrai navigateur. */
export function detectInAppBrowser(ua: string = navigator.userAgent): InAppBrowser | null {
  const hit = APPS.find(([re]) => re.test(ua));
  if (!hit) return null;
  const os = /iPhone|iPad|iPod/i.test(ua) ? "ios" : /Android/i.test(ua) ? "android" : "other";
  return {app: hit[1], os};
}

/**
 * Lien qui sort de la webview : intent Android (navigateur par défaut ; l'ancre `#vue` est perdue, l'intent
 * occupant le fragment), schéma `x-safari-https` sur iOS. `null` quand aucun lien fiable n'existe.
 */
export function externalBrowserUrl(url: string, os: InAppBrowser["os"]): string | null {
  const u = new URL(url);
  const scheme = u.protocol.slice(0, -1);
  if (scheme !== "https" && scheme !== "http") return null;
  const rest = `${u.host}${u.pathname}${u.search}${u.hash}`;
  if (os === "android") {
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${scheme};action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  }
  if (os === "ios") return `x-safari-${scheme}://${rest}`;
  return null;
}

const SEEN_KEY = "artifacts.inAppBrowserNotice";

/** Une seule fois par session d'onglet. */
export function inAppNoticeSeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markInAppNoticeSeen() {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* stockage bloqué : la modale reviendra au prochain chargement */
  }
}
