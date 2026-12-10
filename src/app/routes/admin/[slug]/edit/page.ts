import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../../components/artifact-edit-page");

export default function EditPage(params?: Record<string, string>) {
  void load();
  return html`<artifact-edit-page slug=${params?.slug ?? ""}></artifact-edit-page>`;
}
