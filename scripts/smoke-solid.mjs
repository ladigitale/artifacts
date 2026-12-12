/**
 * Smoke test de `sonic-solid` (creative-stack, addon solid) : objet 3D calculé par le vrai noyau manifold-3d.
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-solid.mjs
 *
 * Sert dist/ avec la CSP de prod + une fausse API publique (tests/fixtures/solid.json).
 * manifold-3d est téléchargé pour de vrai depuis cdn.jsdelivr.net (version épinglée).
 * Vérifie : modèle lu depuis un sonic-store, volume exact, deux pièces, coupe SVG, aperçu sonic-3d chargé
 * depuis le même DataProvider, STL et 3MF téléchargés (taille et en-tête), recalcul quand le modèle change,
 * erreur qui nomme le nœud fautif, aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/solid.json"), "utf8"));
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https: blob:; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (/^\/api\/public\/artifacts\/([^/]+)/.test(u.pathname)) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: "solid", slug: "solid", title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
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

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"]});
const errors = [];
const page = await (await browser.newContext({viewport: {width: 900, height: 1200}, acceptDownloads: true})).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused|sonic-/i.test(m.text())) errors.push(m.text()); });
await page.addInitScript(() => {
  window.__s = [];
  document.addEventListener("solid-state", (e) => { if (e.detail.status === "ready" || e.detail.status === "error") window.__s.push(e.detail); });
});
const waitState = async (n, ms = 90000) => {
  await page.waitForFunction((n) => window.__s.length >= n, n, {timeout: ms}).catch(() => {});
  return page.evaluate(() => window.__s.at(-1));
};
await page.goto(`http://localhost:${PORT}/solid?k=tok`);
let st = await waitState(1);
check("objet calculé sans erreur", st?.status === "ready", String(st?.error));
const support = st?.parts?.find((p) => p.name === "support");
const trous = 4 * Math.PI * 4 * 8; // r = 2 mm, h = 8 mm, à la finesse près
check("volume du support exact", support && Math.abs(support.volume - (60 * 40 * 8 - trous)) < 15, String(support?.volume));
check("deux pièces, cinq trous traversants (4 + le vase)", st?.parts?.length === 2 && st.genus === 5, `${st?.parts?.length} pièces, genus ${st?.genus}`);
check("encombrement (pièce posée par at)", Math.abs(st?.size?.[0] - 104.14) < 0.05 && Math.abs(st?.size?.[2] - 30) < 0.01, JSON.stringify(st?.size));
check("coupe SVG à 1 mm", /^<svg/.test(st?.section?.svg ?? "") && st.section.area > 1000, String(st?.section?.area));
check("fichiers produits", /^blob:/.test(st?.stl?.url ?? "") && /^blob:/.test(st?.threemf?.url ?? "") && st?.asset?.kind === "glb", JSON.stringify({stl: st?.stl, mf: st?.threemf}));
await page.waitForTimeout(1500);
const preview = await deepEval(page, "sonic-3d", (el) => ({canvas: !!(el.shadowRoot ?? el).querySelector("canvas"), status: el.status ?? null, asset: el.asset?.url ?? null}));
const vue = await page.evaluate(() => window.SonicPublisherManager.get("vue").get());
const piece = await page.evaluate(() => window.SonicPublisherManager.get("piece").get());
check("aperçu sonic-3d sur le GLB", preview?.canvas && preview.asset === st?.asset?.url && vue?.status === "ready", JSON.stringify(preview));
check("état du solide intact", piece?.status === "ready" && piece?.asset?.url === st?.asset?.url, String(piece?.status));
const download = async (id) => {
  const [d] = await Promise.all([page.waitForEvent("download", {timeout: 10000}), deepEval(page, `#${id}`, (el) => { const b = (el.shadowRoot ?? el).querySelector("button, a, sonic-button") ?? el; b.click(); return 1; })]);
  const p = await d.path();
  return {name: d.suggestedFilename(), bytes: fs.readFileSync(p)};
};
const stl = await download("stl").catch((e) => ({error: String(e)}));
check("STL téléchargé", stl.name === "support.stl" && stl.bytes?.length === 84 + 50 * st.triangles && stl.bytes.readUInt32LE(80) === st.triangles, stl.error ?? `${stl.name} ${stl.bytes?.length} octets`);
const mf = await download("mf").catch((e) => ({error: String(e)}));
check("3MF téléchargé (zip)", mf.name === "support.3mf" && mf.bytes?.readUInt32LE(0) === 0x04034b50, mf.error ?? `${mf.name} ${mf.bytes?.length} octets`);
await page.evaluate(() => window.SonicPublisherManager.get("forme").set({model: {cylinder: {h: 10, d: 20}}}));
st = await waitState(2, 20000);
check("recalcul quand le modèle change", st?.status === "ready" && st.parts.length === 1 && Math.abs(st.size[0] - 20) < 0.01, JSON.stringify(st?.size));
await page.evaluate(() => window.SonicPublisherManager.get("forme").set({model: {union: [{box: 10}, {cylinder: {h: 5}}]}}));
st = await waitState(3, 20000);
check("erreur qui nomme le nœud", st?.status === "error" && /union\[1\]\.cylinder/.test(String(st?.error)), String(st?.error));
check("aucune erreur JS / CSP", errors.length === 0, errors.join(" | ").slice(0, 400));
await browser.close();
server.close();
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
process.exit(failures ? 1 : 0);
