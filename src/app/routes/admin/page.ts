import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../components/artifact-library-page");

export default function AdminLibraryPage() {
  void load();
  return html`<artifact-library-page></artifact-library-page>`;
}
