/**
 * Smoke test de l'invite « navigateur intégré ».
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : CHROME_PATH=…/chrome node scripts/smoke-in-app.mjs
 *
 * Vérifie : modale affichée sous un agent Instagram (Android : lien intent, iOS : x-safari-https), absente dans un
 * navigateur ordinaire, et une seule fois par session après « Ignorer ».
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/nav.json"), "utf8"));

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  const m = /^\/api\/public\/artifacts\/([^/]+)/.exec(u.pathname);
  if (m) {
    r.writeHead(200, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
    if (u.pathname.includes("/collections/")) return r.end('{"member":[]}');
    return r.end(JSON.stringify({id: m[1], slug: m[1], title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false}));
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "text/html";
  r.writeHead(200, {"Content-Type": t});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"]});
const notice = (p) => p.evaluate(() => {
  const deep = (r, s, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.matches(s)) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, s, a); }); return a; };
  const m = deep(document, "sonic-modal").find((e) => e.textContent.includes("navigateur intégré"));
  if (!m || !m.visible) return null;
  const out = deep(m, "sonic-button[type=primary]")[0];
  return {text: m.textContent.replace(/\s+/g, " ").trim(), href: out?.getAttribute("href") ?? null};
});
const stay = (p) => p.evaluate(() => {
  const deep = (r, s, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.matches(s)) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, s, a); }); return a; };
  const b = deep(document, "sonic-button").find((e) => e.textContent.trim() === "Ignorer");
  (b.shadowRoot?.querySelector("button") ?? b).click();
});
const errors = [];
const open = async (ua) => {
  const ctx = await browser.newContext({viewport: {width: 390, height: 760}, userAgent: ua});
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/nav?k=tok`);
  await page.waitForTimeout(1500);
  return page;
};

const android = await open("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36 Instagram 340.0.0.0 Android");
let n = await notice(android);
check("Instagram Android : modale", !!n, n?.text);
check("Instagram Android : lien intent", n?.href === "intent://localhost:4455/nav?k=tok#Intent;scheme=http;action=android.intent.action.VIEW;S.browser_fallback_url=" + encodeURIComponent(`http://localhost:${PORT}/nav?k=tok`) + ";end", String(n?.href));
await stay(android);
await android.waitForTimeout(300);
check("« Ignorer » ferme la modale", !(await notice(android)));
await android.reload();
await android.waitForTimeout(1500);
check("une seule fois par session", !(await notice(android)));

const ios = await open("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0]");
n = await notice(ios);
check("Facebook iOS : modale + lien Safari", !!n && n.text.includes("Facebook") && n.href === "x-safari-http://localhost:4455/nav?k=tok", n?.text + " " + n?.href);

const plain = await open("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1");
check("Safari : pas de modale", !(await notice(plain)));

check("aucune erreur de page", errors.length === 0, errors.join(" | "));
await browser.close();
server.close();
process.exit(failures ? 1 : 0);
