/**
 * Paquet de l'app autonome (export « Télécharger l'app ») : copie de `dist/embed/` dont chaque
 * module ne cite plus ses voisins par chemin relatif mais par une adresse virtuelle absolue
 * (`https://afx.invalid/embed/…`). Le fichier HTML exporté crée un blob par module et une
 * import map adresse virtuelle → blob : les imports statiques et dynamiques marchent sans
 * serveur (file://), cycles compris. `import.meta.url` devient l'adresse virtuelle du module
 * (le chargeur du fichier traduit `new Worker`, `fetch`, `addModule` vers les blobs).
 *
 * Sortie : `dist/standalone/manifest.json` + `dist/standalone/files/<chemin>`.
 * manifest = {virtual, entry, files: {<chemin>: {size, deps, lazy, addon?}}} : `deps` = imports statiques
 * (toujours nécessaires), `lazy` = imports dynamiques, workers et assets (choisis à l'export d'après
 * les addons du document), `addon` = id de l'addon creative-stack dont c'est le module d'entrée.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "dist/embed");
const out = path.join(root, "dist/standalone");
const VIRTUAL = "https://afx.invalid/embed/";
const ENTRY = "artifact-embed.js";

if (!fs.existsSync(path.join(src, ENTRY))) {
  console.error(
    `build-standalone : ${path.relative(root, src)}/${ENTRY} absent (lancer d'abord build:embed)`
  );
  process.exit(1);
}

const all = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f);
    else all.push(path.relative(src, f).split(path.sep).join("/"));
  }
})(src);
const known = new Set(all);

/** Imports et réexports statiques : `import{a}from"./x.js"`, `import"./x.js"`, `export*from"./x.js"`. */
const STATIC =
  /(?:^|[;}\s])(?:import|export)\s*(?:[\w$\s{},*]*?\bfrom\s*)?(["'`])(\.{1,2}\/[^"'`\s]+?)\1/g;

/** Chaînes relatives entre guillemets, apostrophes ou accents graves : `./x.js`, `../assets/y.js`. */
const REL = /(["'`])(\.{1,2}\/[^"'`\s]+?)\1/g;

const files = {};
fs.rmSync(out, {recursive: true, force: true});
for (const rel of all) {
  const dest = path.join(out, "files", rel);
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  if (!rel.endsWith(".js")) {
    fs.copyFileSync(path.join(src, rel), dest);
    files[rel] = {size: fs.statSync(dest).size, deps: [], lazy: []};
    continue;
  }
  const dir = path.posix.dirname(rel);
  const deps = new Set();
  let code = fs.readFileSync(path.join(src, rel), "utf8");
  const statics = new Set();
  for (const m of code.matchAll(STATIC))
    statics.add(path.posix.normalize(path.posix.join(dir, m[2])));
  code = code.replace(REL, (m, q, spec) => {
    const target = path.posix.normalize(path.posix.join(dir, spec));
    if (!known.has(target)) return m;
    deps.add(target);
    return `${q}${VIRTUAL}${target}${q}`;
  });
  // import.meta.resolve résoudrait par rapport au blob : on retombe sur new URL(x, import.meta.url).
  code = code
    .replaceAll("import.meta.resolve", "(void 0)")
    .replaceAll("import.meta.url", JSON.stringify(VIRTUAL + rel));
  fs.writeFileSync(dest, code);
  const addon = /^chunks\/addon-([\w-]+?)-[\w-]{8}\.js$/.exec(rel)?.[1];
  const sorted = [...deps].sort();
  files[rel] = {
    size: Buffer.byteLength(code),
    deps: sorted.filter((d) => statics.has(d)),
    lazy: sorted.filter((d) => !statics.has(d)),
    ...(addon ? {addon} : {}),
  };
}

fs.writeFileSync(
  path.join(out, "manifest.json"),
  JSON.stringify({virtual: VIRTUAL, entry: ENTRY, files})
);
const total = Object.values(files).reduce((s, f) => s + f.size, 0);
console.log(
  `standalone : ${all.length} fichiers, ${(total / 1e6).toFixed(1)} Mo → ${path.relative(root, out)}`
);
