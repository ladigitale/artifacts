/**
 * Smoke test de `sonic-sql` (creative-stack, addon sql) : requêtes avec le vrai moteur DuckDB-wasm.
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-sql.mjs
 *
 * Sert dist/ avec la CSP de prod + une fausse API publique (tests/fixtures/sql.json).
 * DuckDB-wasm est téléchargé pour de vrai depuis cdn.jsdelivr.net (version épinglée).
 * Vérifie : tables depuis un DataProvider (lignes) et un CSV français (point-virgule, virgule décimale),
 * paramètre $min lié et relancé quand son DataProvider change, requêtes nommées, SUMMARIZE,
 * graphique sonic-plot alimenté, requête refusée par le garde, aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/sql.json"), "utf8"));
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https: blob:; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (/^\/api\/public\/artifacts\/([^/]+)/.test(u.pathname)) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: "sql", slug: "sql", title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "text/html";
  r.writeHead(200, {"Content-Type": t, "Content-Security-Policy": CSP});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };
const deepEval = (p, sel, fn, arg) => p.evaluate(([sel, fn, arg]) => {
  const deep = (r, s, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.matches(s)) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, s, a); }); return a; };
  const el = deep(document, sel)[0];
  return el ? new Function("el", `return (${fn})(el)`)(el) : null;
}, [sel, fn.toString(), arg]);

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"]});
const errors = [];
const page = await (await browser.newContext({viewport: {width: 900, height: 1200}})).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused|sonic-/i.test(m.text())) errors.push(m.text()); });
await page.addInitScript(() => {
  window.__s = [];
  window.__q = [];
  document.addEventListener("sql-state", (e) => { if (e.detail.status === "ready" || e.detail.status === "error") (e.composedPath()[0]?.id === "libre" ? window.__q : window.__s).push(e.detail); });
});
const waitState = async (n, ms = 120000) => {
  await page.waitForFunction((n) => window.__s.length >= n, n, {timeout: ms}).catch(() => {});
  return page.evaluate(() => window.__s.at(-1));
};
await page.goto(`http://localhost:${PORT}/sql?k=tok`);
let st = await waitState(1);
check("requête exécutée sans erreur", st?.status === "ready", String(st?.error));
check("regroupement filtré par $min", st?.rows?.length === 4 && st.rows.every((r) => typeof r.total === "number"), JSON.stringify(st?.rows));
check("tables chargées", st?.tables?.v?.rows === 24 && st?.tables?.stock?.rows === 3, JSON.stringify(st?.tables));
const stock = st?.results?.stock?.rows ?? [];
check("CSV français lu en nombres", stock.length === 3 && Math.abs(stock.find((r) => r.produit === "Vis")?.valeur - 60) < 1e-9 && stock[0].produit === "Écrou", JSON.stringify(stock));
check("SUMMARIZE lisible", (st?.results?.resume?.rows ?? []).some((r) => r.column_name === "ca"), JSON.stringify(st?.results?.resume?.rows?.[0]));
const bars = await deepEval(page, "sonic-plot", (el) => (el.shadowRoot ?? el).querySelectorAll("rect, path").length);
check("graphique alimenté", bars > 0, String(bars));
const before = st.rows.reduce((a, r) => a + r.mois, 0);
await page.evaluate(() => window.SonicPublisherManager.get("filtre").set({min: 200}));
st = await waitState(2, 20000);
const after = (st?.rows ?? []).reduce((a, r) => a + r.mois, 0);
check("relancée quand le paramètre change", st?.status === "ready" && after < before, `${before} → ${after}`);
await deepEval(page, "sonic-sql", (el) => { el.setAttribute("query", "COPY v TO 'x.csv'"); return 1; });
st = await waitState(3, 20000);
check("écriture refusée par le garde", st?.status === "error" && /COPY|interdit|lecture/i.test(String(st?.error)), String(st?.error));
// Requête lue dans un DataProvider (éditeur), table branchée sur un DataProvider jamais écrit
const waitQuery = async (n, ms = 20000) => {
  await page.waitForFunction((n) => window.__q.length >= n, n, {timeout: ms}).catch(() => {});
  return page.evaluate(() => window.__q.at(-1));
};
let q = await waitQuery(1);
check("query-from exécutée", q?.status === "ready" && q?.rows?.[0]?.n === 24, JSON.stringify(q?.rows ?? q?.error));
check("table vide en attente, sans erreur", q?.tables?.vide?.empty === true && !q?.tables?.vide?.error, JSON.stringify(q?.tables?.vide));
await page.evaluate(() => window.SonicPublisherManager.get("editeur").set({sql: "SELECT * FROM vide"}));
q = await waitQuery(2);
check("lecture d'une table vide expliquée", q?.status === "error" && /pas encore de données/.test(String(q?.error)), String(q?.error));
await page.evaluate(() => window.SonicPublisherManager.get("editeur").set({sql: "DELETE FROM v"}));
q = await waitQuery(3);
check("query-from passe par le garde", q?.status === "error" && /lecture/i.test(String(q?.error)), String(q?.error));
check("aucune erreur JS / CSP", errors.length === 0, errors.join(" | ").slice(0, 400));
await browser.close();
server.close();
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
process.exit(failures ? 1 : 0);
