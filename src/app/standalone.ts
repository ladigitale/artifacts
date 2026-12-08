/**
 * App autonome (fichier HTML exporté par « Télécharger l'app », voir `standalone-export.ts`) :
 * le fichier pose `window.__artifactsStandalone` avant de charger l'intégration. Le viewer lit
 * alors l'artefact et ses collections dans le fichier, et ne passe par l'API que pour chercher
 * une version plus récente quand l'artefact est public (ou partagé par lien) et qu'il y a du réseau.
 */
import {SonicToast} from "@supersoniks/concorde/toast";
import type {PublicArtifact} from "./cloud/client";

export type StandaloneData = {
  /** Format du fichier (`1`). */
  format: number;
  slug: string;
  /** Jeton d'un artefact partagé par lien : sert aussi à chercher les mises à jour. */
  linkToken?: string | null;
  artifact: PublicArtifact;
  /** Copie des collections au moment de l'export (lignes publiques). */
  collections: Record<string, unknown[]>;
  exportedAt: string;
};

/** Délai au-delà duquel on renonce à la mise à jour et on ouvre la copie du fichier. */
const UPDATE_TIMEOUT_MS = 4000;

export function standaloneData(): StandaloneData | null {
  const data = (globalThis as {__artifactsStandalone?: StandaloneData})
    .__artifactsStandalone;
  return data && data.format === 1 && data.artifact ? data : null;
}

/** Mise à jour possible : artefact lisible sans compte (public, ou par lien avec son jeton). */
export function canUpdateStandalone(data: StandaloneData): boolean {
  const v = data.artifact.visibility;
  return v === "public" || (v === "link" && !!data.linkToken);
}

function online(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export async function withTimeout<T>(
  p: Promise<T>,
  ms = UPDATE_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("délai dépassé")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Dernière version en ligne si elle est plus récente que celle du fichier, sinon celle du fichier. */
export async function standaloneArtifact(
  data: StandaloneData,
  fetchOnline: () => Promise<PublicArtifact>
): Promise<PublicArtifact> {
  if (canUpdateStandalone(data) && online()) {
    try {
      const fresh = await withTimeout(fetchOnline());
      if (
        fresh?.document &&
        Number(fresh.version) > Number(data.artifact.version)
      ) {
        announceUpdate(data.artifact.version, fresh.version);
        return fresh;
      }
    } catch {
      /* API éteinte, artefact devenu privé, hors ligne : la copie du fichier fait foi */
    }
  }
  return data.artifact;
}

/** Collection : en ligne si possible (artefact public), sinon la copie du fichier. */
export async function standaloneCollection(
  data: StandaloneData,
  collection: string,
  fetchOnline: () => Promise<unknown[]>,
  limit?: number
): Promise<unknown[]> {
  if (canUpdateStandalone(data) && online()) {
    try {
      return await withTimeout(fetchOnline());
    } catch {
      /* copie du fichier */
    }
  }
  const rows = data.collections[collection] ?? [];
  return limit && limit > 0 ? rows.slice(0, limit) : rows;
}

/** Toast Concorde : la version en ligne remplace celle du fichier (le fichier, lui, ne change pas). */
function announceUpdate(from: number, to: number): void {
  // Après le premier rendu : le conteneur des toasts est le thème de l'artefact.
  setTimeout(() => {
    SonicToast.add({
      text: `Version ${to} chargée en ligne (le fichier contient la version ${from}).`,
      status: "info",
    });
  }, 1500);
}
