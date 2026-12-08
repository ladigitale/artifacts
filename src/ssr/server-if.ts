/**
 * `sonic-if` en mode attributs (`dataProvider` + `key` + `equals` / `not` / `truthy` / `gt` / `lt`) sur le serveur.
 *
 * Ce mode vient du complément creative-stack (`compat`), qui s'abonne au DataProvider quand l'élément est
 * connecté : sur le serveur rien n'est connecté, la condition restait fausse et tout le contenu masqué.
 * Ici la règle est évaluée au rendu (même `evaluateIf`), le DataProvider lu sur l'élément ou ses ancêtres
 * rendus (chaîne serveur de Concorde ; un `dataProvider` posé sur une simple `div` n'y figure pas).
 */
import {html, nothing} from "lit";
import {evaluateIf, type IfRule} from "@supersoniks/creative-stack/compat";
import HTML from "@supersoniks/concorde/core/utils/HTML";
import {publisher} from "./derivations";

type IfHost = HTMLElement & {render(): unknown};

function readRule(el: HTMLElement): IfRule | null {
  const rule: IfRule = {
    key: el.getAttribute("key") ?? "",
    equals: el.getAttribute("equals") ?? "",
    not: el.getAttribute("not") ?? "",
    truthy: el.hasAttribute("truthy"),
    gt: el.getAttribute("gt") ?? "",
    lt: el.getAttribute("lt") ?? "",
  };
  const any = rule.key || rule.truthy || rule.equals || rule.not || rule.gt || rule.lt;
  return any ? rule : null;
}

export function installServerIf(): void {
  const ctor = customElements.get("sonic-if");
  if (!ctor) return;
  const proto = ctor.prototype as IfHost;
  const render = proto.render;
  proto.render = function (this: IfHost) {
    const rule = readRule(this);
    const dataProvider = rule
      ? HTML.getAncestorAttributeValue(this as never, "dataProvider") ?? HTML.getAncestorAttributeValue(this as never, "dataprovider")
      : null;
    if (!rule || !dataProvider) return render.call(this);
    return evaluateIf(publisher(dataProvider).get(), rule) ? html`<slot></slot>` : nothing;
  };
}
