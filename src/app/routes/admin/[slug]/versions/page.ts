import {html} from "lit";
/** Onglet Versions de la fiche : même composant que `/edit`, ouvert sur l'historique. */
const load = () => import("../../../../components/artifact-edit-page");

export default function VersionsPage(params?: Record<string, string>) {
  void load();
  return html`<artifact-edit-page slug=${params?.slug ?? ""} tab="versions"></artifact-edit-page>`;
}
