import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../components/cloud-page");

export default function CloudPage() {
  void load();
  return html`<cloud-page></cloud-page>`;
}
