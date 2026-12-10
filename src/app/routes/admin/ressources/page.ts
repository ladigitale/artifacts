import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../components/artifact-resources-page");

export default function RessourcesPage() {
  void load();
  return html`<artifact-resources-page></artifact-resources-page>`;
}
