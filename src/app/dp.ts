import {DataProviderKey} from "@supersoniks/concorde/dataProviderKey";

export type ArtifactsUi = {ready: boolean};
export const artifactsUiKey = new DataProviderKey<ArtifactsUi>("artifactsUi");

export type ArtifactListFilter = {
  q: string;
  visibility: string;
  /** Nom de catégorie, ou "all". */
  tag: string;
  /** Modifié depuis N jours ("7", "30", "90"), ou "all". */
  period: string;
  /** updatedAt | title | slug | visibility | version */
  sort: string;
  dir: "asc" | "desc";
};

export const artifactListFilterKey = new DataProviderKey<ArtifactListFilter>(
  "artifactListFilter",
);

export function emptyArtifactListFilter(): ArtifactListFilter {
  return {q: "", visibility: "all", tag: "all", period: "all", sort: "updatedAt", dir: "desc"};
}

export type ArtifactEditForm = {
  title: string;
  description: string;
  slug: string;
  visibility: string;
  /** Catégories séparées par des virgules (la première s'affiche sur les cartes). */
  tags: string;
};

export const artifactEditFormKey = new DataProviderKey<ArtifactEditForm>("artifactEditForm");

export function emptyArtifactEditForm(): ArtifactEditForm {
  return {title: "", description: "", slug: "", visibility: "private", tags: ""};
}

/** Filtres de `/admin/vitrine` : recherche, visibilité, place sur l'accueil. */
export type ShowcaseFilter = {q: string; visibility: string; place: string};
export const showcaseFilterKey = new DataProviderKey<ShowcaseFilter>("showcaseFilter");
export function emptyShowcaseFilter(): ShowcaseFilter {
  return {q: "", visibility: "all", place: "all"};
}

/** Carte en cours de réglage dans la modale de `/admin/vitrine`. */
export type ShowcaseCardForm = {title: string; kind: string; blurb: string};
export const showcaseCardFormKey = new DataProviderKey<ShowcaseCardForm>("showcaseCardForm");

/** Dossier affiché dans `/admin/moderation` (onglets radio). `all` = tous les dossiers. */

/** Onglet de la fiche d'un artefact (`/admin/:slug/edit`, `/versions`, `?onglet=partage`). */
export type ArtifactTab = {tab: "infos" | "versions" | "partage"};
export const artifactTabKey = new DataProviderKey<ArtifactTab>("artifactTab");
