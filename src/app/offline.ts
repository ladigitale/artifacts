/**
 * Hors ligne : enregistrement du service worker (`public/sw.js`) et échanges avec lui.
 * Seulement sur le site compilé (pas en dev, pas dans l'intégration `embed`).
 */

let registered = false;

export function registerOfflineWorker(): void {
  if (registered || !import.meta.env.PROD || !("serviceWorker" in navigator))
    return;
  registered = true;
  const start = () => {
    navigator.serviceWorker.register("/sw.js", {scope: "/"}).catch(() => {
      /* navigation privée, origine non sûre : le viewer marche sans */
    });
  };
  // Après le chargement : l'enregistrement ne dispute pas le réseau au premier rendu.
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, {once: true});
}

/** Jamais dans l'intégration : le service worker de la page hôte n'est pas le nôtre. */
function post(message: unknown): void {
  if (!registered) return;
  void navigator.serviceWorker.ready
    .then((reg) => reg.active?.postMessage(message))
    .catch(() => undefined);
}

const URL_IN_TEXT = /https:\/\/[^\s"'()<>]+/g;

/** Adresses http(s) citées par un document (assets résolus par l'API, libs jsDelivr). */
export function documentUrls(doc: unknown, extra: string[] = []): string[] {
  const out = new Set<string>(extra);
  let text = "";
  try {
    text = JSON.stringify(doc) ?? "";
  } catch {
    return [...out];
  }
  for (const m of text.matchAll(URL_IN_TEXT)) out.add(m[0].replace(/\\+$/, ""));
  return [...out];
}

/**
 * Met en cache ce dont le document a besoin hors ligne (le service worker ne garde que l'API
 * publique des artefacts et les CDN autorisés ; le reste est ignoré).
 */
export function warmOfflineCache(urls: string[]): void {
  if (!urls.length) return;
  post({type: "warm", urls});
}

/** Réponse de l'API publique déjà en main (document joint à la page) : copiée comme si elle avait été lue. */
export function storeOfflineData(url: string, body: string): void {
  post({type: "store", url, body});
}

/** Déconnexion : les copies de l'API lues avec le compte ne restent pas sur l'appareil. */
export function clearOfflineData(): void {
  post({type: "clear-data"});
}
