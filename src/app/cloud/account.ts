import {isEmbedContext} from "./api-base";
import {clearOfflineData} from "../offline";

export type ArtifactsAccount = {
  apiBaseUrl: string;
  token: string;
  user?: {
    id?: string;
    email?: string;
    activeDatasetId?: string;
    themeId?: string;
  };
};

const STORAGE_KEY = "artifacts-account";

/**
 * Cookie indicateur de connexion, sans secret : l'adresse du compte (ou `1`), lu par le serveur pour rendre
 * directement les pages en mode connecté (rendu serveur de Tadaaa). Le jeton reste dans le localStorage.
 */
export const ACCOUNT_HINT_COOKIE = "artifacts_account";

/** Rendu serveur : compte indiqué par le cookie (sans jeton, jamais utilisé pour appeler l'API). */
let serverAccount: ArtifactsAccount | null = null;
export function setServerAccount(email: string | null): void {
  serverAccount = email === null ? null : {apiBaseUrl: "", token: "", user: email ? {email} : {}};
}

function writeAccountHint(account: ArtifactsAccount | null): void {
  if (typeof document === "undefined" || isEmbedContext()) return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = account
    ? `${ACCOUNT_HINT_COOKIE}=${encodeURIComponent(account.user?.email || "1")}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
    : `${ACCOUNT_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

/** Au démarrage : cookie indicateur aligné sur le compte du localStorage (connexions d'avant le cookie). */
export function syncAccountHint(): void {
  if (typeof document === "undefined") return;
  const account = loadArtifactsAccount();
  const want = account ? encodeURIComponent(account.user?.email || "1") : null;
  const has = document.cookie.split("; ").find((c) => c.startsWith(`${ACCOUNT_HINT_COOKIE}=`))?.slice(ACCOUNT_HINT_COOKIE.length + 1) ?? null;
  if (has !== want) writeAccountHint(account);
}

export function loadArtifactsAccount(): ArtifactsAccount | null {
  if (serverAccount) return serverAccount;
  // Embarqué sur un site tiers : lecture publique uniquement, jamais de jeton.
  if (isEmbedContext()) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ArtifactsAccount;
    if (!parsed?.apiBaseUrl || !parsed?.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveArtifactsAccount(account: ArtifactsAccount): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
  writeAccountHint(account);
}

export function clearArtifactsAccount(): void {
  localStorage.removeItem(STORAGE_KEY);
  writeAccountHint(null);
  clearOfflineData();
}

export function getApiRoot(account: ArtifactsAccount): string {
  const base = account.apiBaseUrl.replace(/\/$/, "");
  return base.endsWith("/api") ? base : `${base}/api`;
}
