import {html} from "lit";
/** Chargé à l'ouverture de l'accueil (bundle à part : rien de l'accueil dans celui des pages d'artefact). */
const load = () => import("../components/artifact-landing");

export default function HomePage() {
  void load();
  return html`<artifact-landing></artifact-landing>`;
}
