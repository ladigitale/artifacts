import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../components/artifact-showcase-page");

export default function VitrinePage() {
  void load();
  return html`<artifact-showcase-page></artifact-showcase-page>`;
}
