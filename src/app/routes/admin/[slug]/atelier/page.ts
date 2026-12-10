import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../../components/artifact-atelier-page");

export default function AtelierEditPage(params?: Record<string, string>) {
  void load();
  return html`<artifact-atelier-page slug=${params?.slug ?? ""}></artifact-atelier-page>`;
}
