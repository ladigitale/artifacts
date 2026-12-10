import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../../components/artifact-versions-page");

export default function VersionsPage(params?: Record<string, string>) {
  void load();
  return html`<artifact-versions-page slug=${params?.slug ?? ""}></artifact-versions-page>`;
}
