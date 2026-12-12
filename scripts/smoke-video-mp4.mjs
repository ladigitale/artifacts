/**
 * Smoke test de l'export MP4 de `sonic-video-export` (creative-stack, addon media, container="mp4").
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-video-mp4.mjs
 *
 * Sert dist/ avec la CSP de prod + une fausse API publique (tests/fixtures/video-mp4.json).
 * Mediabunny est téléchargé pour de vrai depuis cdn.jsdelivr.net (version épinglée) ; l'encodeur est
 * celui de Chromium (WebCodecs). Vérifie : export hors temps réel d'un sonic-shader en MP4 (H.264, ou VP9
 * si H.264 manque), fichier « fast start » (ftyp, moov avant mdat), 30 images, téléchargement proposé,
 * aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/video-mp4.json"), "utf8"));
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob: data:; connect-src 'self' https: blob:; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (/^\/api\/public\/artifacts\/([^/]+)/.test(u.pathname)) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: "mp4", slug: "mp4", title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "text/html";
  r.writeHead(200, {"Content-Type": t, "Content-Security-Policy": CSP});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"]});
const errors = [];
const page = await (await browser.newContext({viewport: {width: 800, height: 600}})).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused|sonic-/i.test(m.text())) errors.push(m.text()); });
await page.goto(`http://localhost:${PORT}/mp4?k=tok`);
await page.waitForFunction(() => window.SonicPublisherManager?.get("filmState").get().supported === true, null, {timeout: 30000}).catch(() => {});
await page.waitForTimeout(1500);
await page.evaluate(() => window.SonicPublisherManager.get("ctl").set({start: 1}));
await page.waitForFunction(() => { const s = window.SonicPublisherManager.get("filmState").get(); return !!s.file || s.status === "error" || s.status === "unsupported"; }, null, {timeout: 90000}).catch(() => {});
const st = await page.evaluate(() => window.SonicPublisherManager.get("filmState").get());
check("export terminé sans erreur", st.status === "ready" && !st.error && !!st.file, `${st.status} ${st.error ?? ""}`);
check("conteneur MP4 et codec", st.container === "mp4" && /^(avc1\.|vp09)/.test(st.codec ?? ""), `${st.container} ${st.codec}`);
check("30 images", st.frames === 30, String(st.frames));
check("fichier .mp4 video/mp4", st.file?.name === "degrade.mp4" && st.file?.mime === "video/mp4", JSON.stringify(st.file));
const info = await page.evaluate(async (url) => {
  const b = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const text = new TextDecoder("latin1").decode(b);
  return {size: b.length, ftyp: text.slice(4, 8), moov: text.indexOf("moov"), mdat: text.indexOf("mdat"), avcC: text.includes("avcC"), vpcC: text.includes("vpcC")};
}, st.file?.url ?? "");
check("fast start : ftyp puis moov avant mdat", info.ftyp === "ftyp" && info.moov > 0 && info.moov < info.mdat, JSON.stringify(info));
check("configuration du décodeur écrite", info.avcC || info.vpcC, JSON.stringify(info));
const play = await page.evaluate(async (url) => {
  const v = document.createElement("video");
  v.muted = true;
  v.src = url;
  return await new Promise((res) => {
    v.onloadedmetadata = () => res({ok: true, duration: v.duration, w: v.videoWidth, h: v.videoHeight});
    v.onerror = () => res({ok: false, code: v.error?.code});
    setTimeout(() => res({ok: false, code: "timeout"}), 8000);
  });
}, st.file?.url ?? "");
if (play.ok) check("relu par le navigateur (1 s, 320×180)", Math.abs(play.duration - 1) < 0.05 && play.w === 320 && play.h === 180, JSON.stringify(play));
else console.log(`  (lecture non testée : ce Chromium ne décode pas ${st.codec} — ${JSON.stringify(play)})`);
const link = await page.evaluate(() => {
  const deep = (r, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.tagName === "A" && e.hasAttribute("download")) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, a); }); return a; };
  return deep(document).map((a) => a.getAttribute("download"))[0] ?? null;
});
check("lien de téléchargement", link === "degrade.mp4", String(link));
check("aucune erreur JS / CSP", errors.length === 0, errors.join(" | ").slice(0, 400));
await browser.close();
server.close();
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
process.exit(failures ? 1 : 0);
