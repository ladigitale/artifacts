/**
 * Smoke test des Gaussian splats de `sonic-3d` (creative-stack, addon 3d, Spark).
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-splats.mjs
 *
 * Sert dist/ avec la CSP de prod + une fausse API publique (tests/fixtures/splats.json) et un fichier .splat
 * synthétique (boule de 4000 splats colorés) et tests/fixtures/nebuleuse.spz (SPZ gzip, scripts/gen-nebuleuse-spz.py). Vérifie : Spark chargé en morceau séparé, scène prête, pixels
 * colorés à l'écran (rendu réel par SwiftShader), un fichier ouvert (blob: + nom .splat publié dans la clé asset)
 * affiché aussi, un fichier illisible donne une erreur nommée, aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/splats.json"), "utf8"));
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https: blob:; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

/** Format .splat : 32 octets par splat (position f32×3, échelle f32×3, RGBA u8×4, quaternion u8×4). */
function boule(n = 4000) {
  const buf = Buffer.alloc(n * 32);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    const o = i * 32;
    buf.writeFloatLE(Math.cos(a) * r, o); buf.writeFloatLE(y, o + 4); buf.writeFloatLE(Math.sin(a) * r, o + 8);
    for (let k = 0; k < 3; k++) buf.writeFloatLE(0.04, o + 12 + k * 4);
    buf[o + 24] = Math.round(128 + 127 * y); buf[o + 25] = 60; buf[o + 26] = Math.round(128 - 127 * y); buf[o + 27] = 255;
    buf[o + 28] = 255; buf[o + 29] = 128; buf[o + 30] = 128; buf[o + 31] = 128;
  }
  return buf;
}
const SPLAT = boule();

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (/^\/api\/public\/artifacts\/([^/]+)/.test(u.pathname)) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: "splats", slug: "splats", title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
  }
  if (u.pathname === "/splats/nebuleuse.spz") {
    r.writeHead(200, {"Content-Type": "application/octet-stream"});
    return r.end(fs.readFileSync(path.join(ROOT, "tests/fixtures/nebuleuse.spz")));
  }
  if (u.pathname === "/splats/boule.splat") {
    r.writeHead(200, {"Content-Type": "application/octet-stream"});
    return r.end(SPLAT);
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "text/html";
  r.writeHead(200, {"Content-Type": t, "Content-Security-Policy": CSP});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]});
const errors = [];
const scripts = [];
const page = await (await browser.newContext({viewport: {width: 800, height: 600}})).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused|sonic-|spark/i.test(m.text())) errors.push(m.text()); });
page.on("request", (q) => { if (q.resourceType() === "script") scripts.push(new URL(q.url()).pathname); });
await page.goto(`http://localhost:${PORT}/splats?k=tok`);
const st = async (dp) => page.evaluate((id) => window.SonicPublisherManager?.get(id).get() ?? {}, dp);
await page.waitForFunction(() => { const s = window.SonicPublisherManager?.get("vueOut").get(); return s?.status === "ready" || s?.status === "error"; }, null, {timeout: 60000}).catch(() => {});
const s1 = await st("vueOut");
check("scène de splats prête", s1.status === "ready" && !s1.error, `${s1.status} ${s1.error ?? ""}`);
check("Spark chargé dans un morceau séparé", scripts.some((p) => /spark/i.test(p)), scripts.filter((p) => /spark/i.test(p)).join(", ") || scripts.slice(-3).join(", "));
await page.waitForTimeout(1500);

/** Part de pixels lumineux (splats sur fond noir) dans la capture d'un élément. */
async function colored(sel) {
  const png = await page.locator(sel).screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 70) n++;
    return n / (d.length / 4);
  }, png.toString("base64"));
}
const share = await colored("#capture");
check("splats visibles à l'écran", share > 0.03, `${(share * 100).toFixed(1)} % de pixels lumineux`);

// fichier ouvert : URL blob: sans extension, format pris dans le nom (comme sonic-file-open)
await page.evaluate(async () => {
  const blob = await (await fetch("/splats/boule.splat")).blob();
  window.SonicPublisherManager.get("fichier").set({asset: {url: URL.createObjectURL(blob), blob, name: "Ma capture.SPLAT", mime: ""}});
});
await page.waitForFunction(() => { const s = window.SonicPublisherManager.get("ouvertOut").get(); return s?.status === "ready" || s?.status === "error"; }, null, {timeout: 30000}).catch(() => {});
await page.waitForTimeout(1000);
const s2 = await st("ouvertOut");
check("fichier ouvert (blob: + nom) affiché", s2.status === "ready" && !s2.error, `${s2.status} ${s2.error ?? ""}`);
const share2 = await colored("#ouvert");
check("splats du fichier ouvert visibles", share2 > 0.03, `${(share2 * 100).toFixed(1)} %`);

// SPZ (gzip) : nébuleuse procédurale de 9 300 splats
await page.evaluate(() => window.SonicPublisherManager.get("fichier").set({asset: {url: "/splats/nebuleuse.spz"}}));
await page.waitForFunction(() => window.SonicPublisherManager.get("ouvertOut").get()?.status === "loading", null, {timeout: 5000}).catch(() => {});
await page.waitForFunction(() => ["ready", "error"].includes(window.SonicPublisherManager.get("ouvertOut").get()?.status), null, {timeout: 30000}).catch(() => {});
await page.waitForTimeout(1000);
const s4 = await st("ouvertOut");
check("SPZ chargé", s4.status === "ready" && !s4.error, `${s4.status} ${s4.error ?? ""}`);
const share4 = await colored("#ouvert");
check("splats SPZ visibles", share4 > 0.02, `${(share4 * 100).toFixed(1)} %`);

// fichier illisible : erreur nommée
await page.evaluate(() => {
  const blob = new Blob([new Uint8Array(10)]);
  window.SonicPublisherManager.get("fichier").set({asset: {url: URL.createObjectURL(blob), blob, name: "vide.spz"}});
});
await page.waitForFunction(() => window.SonicPublisherManager.get("ouvertOut").get()?.status === "error", null, {timeout: 20000}).catch(() => {});
const s3 = await st("ouvertOut");
check("fichier illisible : erreur nommée", s3.status === "error" && /splats illisibles \(spz\)/.test(s3.error ?? ""), `${s3.status} ${s3.error ?? ""}`);
if (process.env.SHOT) await page.screenshot({path: process.env.SHOT});
const realErrors = errors.filter((e) => !/splats illisibles/.test(e));
check("aucune erreur JS / CSP", realErrors.length === 0, realErrors.join(" | ").slice(0, 400));
await browser.close();
server.close();
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
process.exit(failures ? 1 : 0);
