import {html} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../../components/artifact-onboarding");

export default function DemarrerPage() {
  void load();
  return html`<artifact-onboarding></artifact-onboarding>`;
}
