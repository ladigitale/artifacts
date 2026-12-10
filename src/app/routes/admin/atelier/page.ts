import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../components/artifact-atelier-page");

export default function AtelierPage() {
  void load();
  return html`<artifact-atelier-page></artifact-atelier-page>`;
}
