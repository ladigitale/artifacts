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

export function loadArtifactsAccount(): ArtifactsAccount | null {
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
}

export function clearArtifactsAccount(): void {
  localStorage.removeItem(STORAGE_KEY);
  clearOfflineData();
}

export function getApiRoot(account: ArtifactsAccount): string {
  const base = account.apiBaseUrl.replace(/\/$/, "");
  return base.endsWith("/api") ? base : `${base}/api`;
}
