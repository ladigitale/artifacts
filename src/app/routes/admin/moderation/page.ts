import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../../components/artifact-moderation-page");

export default function ModerationPage() {
  void load();
  return html`<artifact-moderation-page></artifact-moderation-page>`;
}
