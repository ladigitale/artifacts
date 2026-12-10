import {html, type TemplateResult} from "lit";
/** Chargé à l'ouverture de la page (bundle à part : rien de cette page dans celui des autres). */
const load = () => import("../components/artifact-shell");

/** Coque des pages connectées (bibliothèque, atelier, compte). Voir `artifact-shell`. */
export function renderAdminShell(children: TemplateResult | unknown): TemplateResult {
  void load();
  return html`<artifact-shell>${children}</artifact-shell>`;
}
