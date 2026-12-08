/**
 * Rendu serveur (`dist/ssr/ssr.mjs`, `yarn build:ssr`) : valeurs `sonic-jsonata` calculées avant le rendu,
 * `sonic-if` en mode attributs, vue sans contenu visible non envoyée.
 */
import {pathToFileURL} from "node:url";
import path from "node:path";

const {renderArtifact, visibleContent} = await import(pathToFileURL(path.resolve("dist/ssr/ssr.mjs")).href);
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + detail}`);
  if (!ok) failed++;
};
const doc = (nodes, stores = {}) => ({
  schema: "artifacts/1",
  title: "t",
  data: {stores},
  views: [{id: "main", root: {nodes}}],
});
const text = (html) => visibleContent(html).text;

// Chaîne de dérivations (la seconde lit la sortie de la première, déclarée après) et sonic-if qui en dépend.
const chained = await renderArtifact(
  doc(
    [
      {tagName: "sonic-jsonata", attributes: {inputProvider: "total", outputProvider: "etat", expression: "{'pret': $input.n > 2}"}},
      {tagName: "sonic-jsonata", attributes: {inputProvider: "ed", outputProvider: "total", expression: "{'n': $count($input.items)}"}},
      {tagName: "sonic-if", attributes: {dataProvider: "etat", key: "pret", equals: "true"}, nodes: [{tagName: "p", textContent: "Prêt"}]},
      {tagName: "sonic-if", attributes: {dataProvider: "etat", key: "pret", not: "true"}, nodes: [{tagName: "p", textContent: "Pas prêt"}]},
    ],
    {ed: {initial: {items: [1, 2, 3]}}},
  ),
);
const shown = text(chained.html ?? "");
check("dérivations enchaînées + sonic-if", /Prêt/.test(shown) && !/Pas prêt/.test(shown), shown.slice(0, 200));
check("rendu inerte", !/<sonic-/.test(chained.html ?? "") && /<ssr-sonic-if/.test(chained.html ?? ""));

// Expression invalide : ignorée, le reste s'affiche.
const broken = await renderArtifact(
  doc([
    {tagName: "sonic-jsonata", attributes: {inputProvider: "ed", outputProvider: "x", expression: "$$$("}},
    {tagName: "h1", textContent: "Titre"},
  ]),
);
check("expression invalide ignorée", /Titre/.test(text(broken.html ?? "")), JSON.stringify(broken).slice(0, 200));

// Vue sans texte ni image (jeu en canvas) : pas de HTML.
const empty = await renderArtifact(doc([{tagName: "div", attributes: {style: "position:absolute;inset:0"}, nodes: [{tagName: "canvas"}]}]));
check("vue vide non envoyée", empty.skipped === "empty", JSON.stringify(empty).slice(0, 200));

process.exit(failed ? 1 : 0);
