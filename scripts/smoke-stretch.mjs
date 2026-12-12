/**
 * Smoke test de sonic-stretch (addon creative-stack `tape`, Signalsmith Stretch) dans le viewer Artefacts.
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-stretch.mjs
 *
 * Sert dist/ avec la CSP de prod (.mjs en text/javascript, comme Caddy) et un son WAV généré, puis vérifie :
 * le module du worklet est chargé depuis une URL same-origin (pas de blob, refusé par la CSP), le son est
 * donné au nœud (status ready), la lecture avance au ralenti (rate 0.5) et aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https: blob:; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

/** 2 s de la 440 Hz, mono 16 bits. */
function wav(seconds = 2, rate = 44100) {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), 44 + i * 2);
  return b;
}
const SON = wav();

const doc = {
  schema: "artifacts/1", title: "Étirement", defaultView: "main",
  data: {stores: {ctl: {initial: {play: false}, reducer: "$state"}}},
  views: [{id: "main", title: "Étirement", root: {nodes: [
    {tagName: "sonic-stretch", attributes: {id: "st", source: "/son.wav", rate: "0.5", semitones: "3", control: "ctl", "out-data-provider": "etat"}},
    {tagName: "sonic-group", attributes: {formDataProvider: "ctl"}, nodes: [
      {tagName: "sonic-button", attributes: {id: "go", radio: true, name: "play", value: "true"}, textContent: "Lire"},
      {tagName: "sonic-button", attributes: {id: "stop", radio: true, name: "play", value: "false"}, textContent: "Pause"},
    ]},
  ]}}],
};

const served = [];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  served.push(u.pathname);
  if (u.pathname === "/son.wav") { r.writeHead(200, {"Content-Type": "audio/wav"}); return r.end(SON); }
  if (/^\/api\/public\/artifacts\//.test(u.pathname)) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: "etirement", slug: "etirement", title: doc.title, description: "", visibility: "link",
      document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = /\.m?js$/.test(f) ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : f.endsWith(".wasm") ? "application/wasm" : "text/html";
  r.writeHead(200, {"Content-Type": t, "Content-Security-Policy": CSP});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };
const state = (p) => p.evaluate(() => {
  const deep = (r, s, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.matches(s)) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, s, a); }); return a; };
  const el = deep(document, "#st")[0];
  return el && typeof el.getState === "function" ? JSON.parse(JSON.stringify(el.getState())) : null;
});

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--autoplay-policy=no-user-gesture-required"]});
const page = await (await browser.newContext()).newPage();
const errors = [];
const modules = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused|stretch|étirement/i.test(m.text())) errors.push(m.text()); });
page.on("request", (q) => { if (/Signalsmith/i.test(q.url())) modules.push(q.url()); });
await page.goto(`http://localhost:${PORT}/etirement?k=tok`);
await page.waitForTimeout(1500);
await page.locator("#go").click();
let s = null;
for (let i = 0; i < 40; i++) { s = await state(page); if (s?.status === "ready" || s?.status === "error") break; await page.waitForTimeout(250); }
check("sonic-stretch prêt (worklet chargé, son donné au nœud)", s?.status === "ready", JSON.stringify({status: s?.status, error: s?.error, duration: s?.duration}));
check("module du worklet en same-origin (pas de blob)", served.some((u) => /Signalsmith[^/]*\.mjs$/.test(u)), served.filter((u) => /Signalsmith/.test(u)).join(" "));
check("durée du son lue", Math.abs((s?.duration ?? 0) - 2) < 0.05, String(s?.duration));
await page.waitForTimeout(1500);
const s2 = await state(page);
check("lecture en cours, au ralenti", s2?.playing === true && s2.time > 0.2 && s2.time < 1.2, JSON.stringify({playing: s2?.playing, time: s2?.time}));
check("réglages pris des attributs", s2?.settings?.rate === 0.5 && s2?.settings?.semitones === 3, JSON.stringify(s2?.settings));
await page.locator("#stop").click();
await page.waitForTimeout(400);
const s3 = await state(page);
await page.waitForTimeout(400);
const s4 = await state(page);
check("pause", s3?.playing === false && Math.abs((s4?.time ?? -1) - (s3?.time ?? -2)) < 0.01, JSON.stringify({playing: s3?.playing, t3: s3?.time, t4: s4?.time}));
check("aucune erreur JS / CSP", errors.length === 0, errors.slice(0, 5).join(" | "));
await browser.close();
server.close();
if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1); }
console.log("\nOK");
