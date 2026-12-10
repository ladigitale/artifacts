/**
 * Rendu serveur (`dist/ssr/ssr.mjs`, `yarn build:ssr`) : valeurs `sonic-jsonata` calculées avant le rendu,
 * `sonic-if` en mode attributs, vue sans contenu visible non envoyée.
 */
import {pathToFileURL} from "node:url";
import path from "node:path";

const {renderArtifact, renderHome, renderApp, renderLoader, visibleContent, stageIn, iconUrl, safeSvg} = await import(pathToFileURL(path.resolve("dist/ssr/ssr.mjs")).href);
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

// Scène dessinée dans le navigateur : chargement du viewer, sauf `page.ssr: true` ; scène masquée : rendu serveur.
const sceneNodes = [{tagName: "h1", textContent: "Jeu"}, {tagName: "sonic-shader", attributes: {style: "position:absolute;inset:0", image: "void mainImage(out vec4 o,in vec2 f){o=vec4(1);}"}}];
const scene = await renderArtifact(doc(sceneNodes));
check("scène : chargement du viewer", scene.skipped === "stage", JSON.stringify(scene).slice(0, 120));
const forcedScene = await renderArtifact({...doc(sceneNodes), page: {ssr: true}});
check("scène + page.ssr: true : rendu serveur", /Jeu/.test(text(forcedScene.html ?? "")));
const off = await renderArtifact({...doc([{tagName: "h1", textContent: "Titre"}]), page: {ssr: false}});
check("page.ssr: false : pas de rendu", off.skipped === "page");
const hiddenScene = await renderArtifact(
  doc(
    [
      {tagName: "h1", textContent: "Outil"},
      {tagName: "sonic-if", attributes: {dataProvider: "ui", key: "apercu", truthy: ""}, nodes: sceneNodes.slice(1)},
    ],
    {ui: {initial: {apercu: false}}},
  ),
);
const block = await renderArtifact({...doc([{tagName: "h1", textContent: "Carte"}, {tagName: "sonic-map", attributes: {style: "display:block;width:100%;height:100%"}}]), page: {padding: "compact"}});
check("scène dans une page à marge : rendu serveur", /Carte/.test(text(block.html ?? "")), JSON.stringify(block).slice(0, 120));
const fullPage = await renderArtifact({...doc([{tagName: "h1", textContent: "Jeu"}, {tagName: "sonic-3d", attributes: {style: "display:block;width:100%;height:100%"}}]), page: {padding: "none"}});
check("scène 100 % sans marge : chargement", fullPage.skipped === "stage");
check("scène masquée : rendu serveur", /Outil/.test(text(hiddenScene.html ?? "")), JSON.stringify(hiddenScene).slice(0, 120));

// data-bind (DataProvider de l'ancêtre) et sonic-states (template de l'état courant).
const bound = await renderArtifact(
  doc(
    [
      {
        tagName: "div",
        attributes: {dataProvider: "ui"},
        nodes: [
          {tagName: "a", attributes: {"data-bind": "", "::title": "$titre"}, textContent: "lien"},
          {tagName: "p", attributes: {"data-bind": "", "::text-content": "$titre"}},
          {
            tagName: "sonic-states",
            attributes: {"data-path": "mode"},
            nodes: [
              {tagName: "template", attributes: {"data-value": "^a$"}, nodes: [{tagName: "p", textContent: "Mode A"}]},
              {tagName: "template", attributes: {"data-value": "^b$"}, nodes: [{tagName: "p", textContent: "Mode B"}]},
            ],
          },
        ],
      },
    ],
    {ui: {initial: {titre: "Bonjour", mode: "b"}}},
  ),
);
const boundText = text(bound.html ?? "");
check("data-bind : texte lié", /Bonjour/.test(boundText) && /title="Bonjour"/.test(bound.html ?? ""), boundText.slice(0, 200));
check("sonic-states : état courant seul", /Mode B/.test(boundText) && !/Mode A/.test(boundText), boundText.slice(0, 200));

// Icônes : adresses (bibliothèque du viewer par défaut) et filtre des SVG placés en ligne (hors réseau).
const icon = (o) => iconUrl({prefix: "", customIconLibraryPath: null, customIconDefaultPrefix: null, ...o});
check("icône du viewer", /iconoir@7\.10\.1\/icons\/regular\/plus\.svg$/.test(icon({name: "plus", library: "custom"}) ?? ""));
check("icône iconoir lue sur jsDelivr", /^https:\/\/cdn\.jsdelivr\.net\/npm\/iconoir@5\.1\.4\/icons\/trash\.svg$/.test(icon({name: "trash", library: "iconoir"}) ?? ""));
check("nom lié ou invalide ignoré", icon({name: "$x", library: "iconoir"}) === null && icon({name: "../a", library: "iconoir"}) === null);
check("SVG accepté", safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1"/></svg>').startsWith("<svg"));
check(
  "SVG dangereux refusé",
  ["<svg><script>x</script></svg>", '<svg onload="x"></svg>', '<svg><a href="https://x">a</a></svg>', "<html></html>"].every((t) => safeSvg(t) === ""),
);

// Accueil : sélection publiée de la vitrine (ou celle par défaut), polices du site (rien dans <head>), place des scènes gardée.
const home = await renderHome({
  records: [{id: "r1", data: {items: [{slug: "carte-a", title: "Carte A", blurb: "Première"}, {slug: "carte-b", title: "Carte B", kind: "Jeu"}], une: "carte-b"}}],
  cards: [{slug: "carte-a", tags: [{name: "Outil"}]}],
  apiBase: "https://api.example.test",
});
const homeText = text(home.html ?? "");
check("accueil : vitrine publiée", /Carte A/.test(homeText) && /Carte B/.test(homeText) && /À la une/.test(homeText) && /Outil/.test(homeText), homeText.slice(0, 200));
check("accueil : inerte, polices du site", !/<artifact-landing/.test(home.html ?? "") && home.head === "");
check("accueil : place de la pile gardée", /aspect-ratio:/.test(home.html ?? ""));
check("accueil : icônes de l'API servie", /https:\/\/api\.example\.test\/api\/public\/artifacts\/carte-a\/icon\.svg/.test(home.html ?? ""));
// Scène à résolution réduite puis agrandie (jeu) : remplit l'écran comme à 100 %.
check(
  "scène réduite puis agrandie = scène",
  stageIn('<sonic-shader style="position:absolute;left:0;top:0;width:60%;height:60%;transform:scale(1.6667);transform-origin:0 0"></sonic-shader>') === "sonic-shader" &&
    stageIn('<sonic-shader style="position:absolute;width:30%;height:30%;transform:scale(1.5)"></sonic-shader>') === null,
);
// Scène cachée au départ par un écran opaque avec du texte (accueil d'un outil, écran titre) : pas de saut.
const paint = '<sonic-paint style="position:absolute;inset:0"></sonic-paint>';
check(
  "scène couverte par un écran = rendu serveur",
  stageIn(paint + '<div style="position:absolute;inset:0;background:var(--sc-base)"><h1>Colle ta capture</h1></div>') === null &&
    stageIn(paint + '<div style="position:absolute;inset:0;background:transparent"><h1>HUD</h1></div>') === "sonic-paint" &&
    stageIn(paint + '<div style="position:absolute;inset:0;background:#000"></div>') === "sonic-paint" &&
    stageIn('<div style="position:absolute;inset:0;background:#000"><h1>Titre</h1></div>' + paint) === "sonic-paint",
);
// Textes tirés de `data.transforms` (JSONata sans source), comme le viewer.
const fromTransforms = await renderArtifact({
  ...doc([{tagName: "h1", nodes: [{tagName: "sonic-value", attributes: {dataProvider: "t0", key: "titre"}}]}]),
  data: {transforms: {t0: {jsonata: '{"titre": "Tension de commande"}'}}},
});
check("transforms du document évaluées", /Tension de commande/.test(text(fromTransforms.html ?? "")), JSON.stringify(fromTransforms).slice(0, 200));
// Cadre du viewer (barre des vues, marges) et polices du document dans <head> : rien ne saute au passage au viewer.
const multi = await renderArtifact({
  ...doc([{tagName: "h1", textContent: "Accueil"}]),
  views: [
    {id: "main", title: "Accueil", root: {nodes: [{tagName: "h1", textContent: "Accueil"}]}},
    {id: "deux", title: "Suite", root: {nodes: []}},
    {id: "cachee", title: "Cachée", hidden: true, root: {nodes: []}},
  ],
  fonts: ["Newsreader:ital,wght@0,400;1,400", "pas une police <x>"],
  fontFiles: [{family: "Maison", src: "https://exemple.fr/m.woff2"}, {family: "Mal", src: "javascript:x"}],
});
const tabs = multi.html ?? "";
check(
  "cadre du viewer : onglets, vue active, marges",
  /^<!--[^>]*--><ssr-sonic-theme\s[^>]*background[^>]*><template shadowroot/.test(tabs) &&
    /<style data-ssr-hosts>[^<]*ssr-sonic-store[^<]*\{display:contents\}/.test(tabs) &&
    /<div class="artifact-bare[^"]*"><!--[^>]*--><nav class="artifact-nav/.test(tabs) &&
    (tabs.match(/<ssr-sonic-menu-item\s[^>]*value=[^>]*>/g) ?? []).map((t) => `${/value="(\w+)"/.exec(t)?.[1]}:${/\sactive[\s>=]/.test(t)}:${/variant="ghost"/.test(t)}`).join() === "main:true:true,deux:false:true" &&
    /class="artifact-sdui flex-1 min-h-\[12rem\] p-3 sm:p-4"/.test(tabs),
  tabs.slice(0, 300),
);
check(
  "polices du document dans <head>",
  /id="artifact-doc-fonts" rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Newsreader:ital,wght@0,400;1,400&amp;display=swap"/.test(multi.head ?? "") &&
    /rel="preload" as="font" type="font\/woff2" href="https:\/\/exemple\.fr\/m\.woff2"/.test(multi.head ?? "") &&
    !/<x>|javascript:/.test(multi.head ?? ""),
  multi.head,
);
check("une vue seule : pas de barre", !/artifact-nav/.test(fromTransforms.html ?? "") && /artifact-sdui/.test(fromTransforms.html ?? ""));
const dup = await renderArtifact({...doc([{tagName: "p", attributes: {style: "font-family:'Instrument Serif'"}, textContent: "Titre"}]), fonts: ["Instrument Serif:ital@0;1"]});
check("polices : une famille de `fonts` n'est pas redemandée par la feuille du thème", /artifact-doc-fonts/.test(dup.head ?? "") && !/artifact-theme-fonts/.test(dup.head ?? ""), dup.head);
check("polices aussi sans rendu (scène)", (await renderArtifact({...doc([{tagName: "sonic-paint", attributes: {style: "position:absolute;inset:0"}}]), fonts: ["Newsreader"]})).head?.includes("Newsreader") === true);
// Palette de page : un conteneur de page sombre sans jetons reçoit des jetons de zone (texte et composants lisibles).
const wrap = (style, extra = []) => doc([{tagName: "div", attributes: {style}, nodes: [{tagName: "p", textContent: "Bonjour"}]}, ...extra]);
const dark = await renderArtifact(wrap("min-height:100vh;background:#121416;color:#e8e8e3"));
check(
  "palette : jetons de zone d'un fond sombre",
  dark.palette?.bg === "#121416" && dark.palette?.ink === "#e8e8e3" && /--sc-base:#121416;--sc-base-content:#e8e8e3/.test(dark.html ?? ""),
  JSON.stringify(dark.palette),
);
const own = await renderArtifact(wrap("min-height:100vh;background:#121416;--sc-base-content:#eee"));
const bare = (r) => /<div class="artifact-bare[^"]*"(?: style="([^"]*)")?/.exec(r.html ?? "")?.[1] ?? "";
check("palette : jetons de l'auteur gardés", own.palette?.bg === "#121416" && !/--sc-base:/.test(bare(own)));
const card = await renderArtifact(wrap("background:#222;border-radius:12px;max-width:30rem", [{tagName: "p", textContent: "Pied"}]));
check("palette : une carte ne colore pas la page", card.palette === null && !/--sc-base:/.test(bare(card)));
const themed = await renderArtifact(wrap("min-height:100vh;background:var(--sc-base-100)"));
check("palette : fond du thème ignoré", themed.palette === null);
const pageBg = await renderArtifact({...doc([{tagName: "p", textContent: "Salut"}]), page: {background: "#0b1a10"}});
check("palette : page.background", pageBg.palette?.bg === "#0b1a10" && pageBg.palette?.ink === "#f2efe8" && /--sc-base-50:color-mix/.test(pageBg.html ?? ""));
// Fidélité au viewer : valeurs posées par Concorde au branchement, stores de la vue, composants sans rendu.
const fid = await renderArtifact({
  capabilities: ["microphone"],
  ...doc(
    [
      {tagName: "sonic-store", attributes: {id: "notes", initial: '{"ordre":"—","n":0}'}},
      {tagName: "div", attributes: {style: "display:flex;gap:12px"}, nodes: [
        {tagName: "sonic-listen", attributes: {target: "notes"}},
        {tagName: "sonic-value", attributes: {dataProvider: "notes", key: "ordre"}},
      ]},
      {tagName: "sonic-menu", attributes: {direction: "row", size: "sm"}, nodes: [
        {tagName: "sonic-menu-item", attributes: {formDataProvider: "choix", name: "lieu", value: "a", radio: true}, textContent: "A"},
        {tagName: "sonic-menu-item", attributes: {formDataProvider: "choix", name: "lieu", value: "b", radio: true}, textContent: "B"},
      ]},
      {tagName: "sonic-fieldset", nodes: [{tagName: "sonic-legend", attributes: {label: "Légende"}}, {tagName: "sonic-form-layout", nodes: [
        {tagName: "sonic-input", attributes: {name: "x", label: "X"}},
        {tagName: "sonic-input", attributes: {name: "y", label: "Y"}},
      ]}, {tagName: "sonic-form-layout", nodes: [{tagName: "sonic-input", attributes: {name: "z", label: "Z"}}]}]},
      {tagName: "sonic-graph", attributes: {height: "440", dataProvider: "notes"}},
      {tagName: "sonic-group", nodes: [
        {tagName: "sonic-button", textContent: "1"},
        {tagName: "sonic-button", textContent: "2"},
        {tagName: "sonic-button", textContent: "3"},
      ]},
      {tagName: "sonic-input", attributes: {formDataProvider: "choix", name: "n", label: "N"}},
    ],
    {choix: {initial: {lieu: "b", n: 4}, reducer: "$state"}},
  ),
});
const fh = fid.html ?? "";
const items = (fh.match(/<ssr-sonic-menu-item\s[^>]*value=[^>]*>/g) ?? []).map((t) => `${/value="(\w)"/.exec(t)?.[1]}:${/\sactive[\s>=]/.test(t)}:${/variant="ghost"/.test(t)}:${/size="sm"/.test(t)}:${/shape="default"/.test(t)}`);
check("fidélité : items de menu (ghost, taille du menu, choix actif)", items.join() === "a:false:true:true:true,b:true:true:true:true", items.join());
check("fidélité : store de la vue publié", /—/.test(text(fh)));
check("fidélité : styles des shadow roots renommés", /::slotted\(ssr-sonic-legend\)/.test(fh) && !/::slotted\(sonic-legend\)/.test(fh));
check("fidélité : form-layout deux colonnes en CSS, un seul champ marqué", /@container \(min-width:441px\)/.test(fh) && (fh.match(/one-form-element/g) ?? []).length >= 2 && /<div class="[^"]*one-form-element/.test(fh));
const grp = (fh.match(/<ssr-sonic-button\s[^>]*style="([^"]*)"/g) ?? []).map((t) => (t.match(/rounded-(\w\w):0/g) ?? []).map((x) => x.slice(8, 10)).join(""));
check("fidélité : sonic-group arrondis intérieurs", grp.join() === "trbr,trbrtlbl,tlbl", grp.join());
check("fidélité : valeur d'un champ lue dans son formDataProvider", /<ssr-sonic-input\s[^>]*value="4"/.test(fh));
check("fidélité : hauteur réservée d'un composant dessiné", /<ssr-sonic-graph[^>]*style="display:block;min-height:440px;"/.test(fh));
const loader = await renderLoader();
check("attente : <artifact-loader> inerte", /^(?:<!--[^>]*-->)?<ssr-artifact-loader><template shadowroot/.test(loader.html) && /role="status"/.test(loader.html));
const homeDefault = await renderHome({records: []});
check("accueil : sélection par défaut", /Abysse/.test(text(homeDefault.html ?? "")));

// Pages de l'app : état connecté d'après le cookie indicateur, cadre admin, pages non rendues.
const homeIn = text((await renderApp({path: "/", account: "moi@exemple.fr", records: []})).html ?? "");
check("app : accueil connecté", /Ouvrir la bibliothèque/.test(homeIn) && !/Se connecter/.test(homeIn), homeIn.slice(0, 200));
const admin = await renderApp({path: "/admin", account: "moi@exemple.fr"});
check("app : cadre admin avec le compte", /Bibliothèque/.test(text(admin.html ?? "")) && /moi@exemple\.fr/.test(admin.html ?? "") && /<ssr-artifact-loader/.test(admin.html ?? ""));
check("app : admin sans compte non rendu", (await renderApp({path: "/admin"})).skipped === "route");
check("app : démarrer", /trois étapes/.test(text((await renderApp({path: "/demarrer"})).html ?? "")));
const evil = await renderApp({path: "/cloud", account: '<script>x</script>'});
check("app : compte invalide ignoré", !/<script>x/.test(evil.html ?? "") && /Compte/.test(text(evil.html ?? "")));
check("app : autre chemin non rendu", (await renderApp({path: "/inconnu/x"})).skipped === "route");

process.exit(failed ? 1 : 0);
