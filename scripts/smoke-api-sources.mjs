/**
 * Smoke test des sources d'API publiques (`data.sources.<x> = {api, endpoint, params, vary?, key?}`, src/app/api-sources.ts).
 *
 * Prérequis : VITE_API_BASE_URL=http://localhost:4455 yarn build
 * Lancer   : node scripts/smoke-api-sources.mjs
 *
 * Fixture `api-sources` : une source fixe (`meteo`, partie `current`), une source réglée par un choix de la page
 * (`wiki`, `vary: {title: "choix.titre"}`) et une source dont l'API tombe (`panne`). Le serveur du smoke joue
 * Tadaaa (`GET …/sources/{nom}?p[param]=…`) et compte les appels.
 * Vérifie : réponse publiée (et sa partie `key`), état `<nom>State`, source en idle sans valeur de vary,
 * relecture quand le choix change (et seulement alors), premier appel déjà réglé par la valeur initiale d'un store
 * (`ville`, sans second appel), erreur lisible, aucune erreur JS / CSP.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = 4455;
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/api-sources.json"), "utf8"));
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; connect-src 'self' http://localhost:4455 https:; object-src 'none'; base-uri 'self'";

/** Appels reçus par source : {nom: [params…]} ; lien secret reçu (`k`). */
const calls = {};
const keys = new Set();
const json = (r, status, body) => {
  r.writeHead(status, {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"});
  r.end(JSON.stringify(body));
};

const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  const src = u.pathname.match(/^\/api\/public\/artifacts\/[^/]+\/sources\/([^/]+)$/);
  if (src) {
    const name = src[1];
    const p = Object.fromEntries([...u.searchParams].filter(([k]) => k.startsWith("p[")).map(([k, v]) => [k.slice(2, -1), v]));
    (calls[name] ??= []).push(p);
    keys.add(u.searchParams.get("k"));
    if (name === "meteo") return json(r, 200, {data: {latitude: 48.85, current: {time: "2026-12-01T12:00", temperature_2m: 12.5}}});
    if (name === "wiki" || name === "ville") return json(r, 200, {data: {title: p.title, extract: `Résumé de ${p.title}.`}});
    return json(r, 502, {title: "An error occurred", detail: "L’API a répondu 500.", status: 502});
  }
  if (/^\/api\/public\/artifacts\/([^/]+)/.test(u.pathname)) {
    return json(r, 200, {id: "api-sources", slug: "api-sources", title: doc.title, description: "", visibility: "link", document: doc, scriptAssets: [], version: 1, updatedAt: new Date().toISOString(), collections: [], canWrite: false});
  }
  let f = path.join(DIST, u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html");
  const t = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "text/html";
  r.writeHead(200, {"Content-Type": t, "Content-Security-Policy": CSP});
  r.end(fs.readFileSync(f));
}).listen(PORT);

let failures = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? "✔" : "✘"} ${label}${detail ? "  — " + detail : ""}`); if (!ok) failures++; };
const text = (p, id) => p.evaluate((id) => {
  const deep = (r, a = []) => { r.querySelectorAll("*").forEach((e) => { if (e.id === id) a.push(e); if (e.shadowRoot) deep(e.shadowRoot, a); }); return a; };
  const el = deep(document)[0];
  return el ? (el.shadowRoot?.textContent || el.textContent || "").trim() : null;
}, id);

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"]});
const errors = [];
const page = await (await browser.newContext({viewport: {width: 900, height: 700}})).newPage();
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused/i.test(m.text())) errors.push(m.text()); });
await page.goto(`http://localhost:${PORT}/api-sources?k=tok`);
await page.waitForTimeout(2500);

check("source fixe : partie `key` publiée", (await text(page, "temp")) === "12.5", await text(page, "temp"));
check("source fixe : état ready", (await text(page, "meteo-status")) === "ready", await text(page, "meteo-status"));
check("source fixe : aucun paramètre du visiteur", JSON.stringify(calls.meteo) === "[{}]", JSON.stringify(calls.meteo));
check("lien secret de la page transmis", keys.size === 1 && keys.has("tok"), JSON.stringify([...keys]));
check("vary lu dans un store : un seul appel, avec sa valeur initiale", JSON.stringify(calls.ville) === '[{"title":"Nantes"}]', JSON.stringify(calls.ville));
check("vary sans valeur : source en idle, aucun appel", (await text(page, "wiki-status")) === "idle" && !calls.wiki, `${await text(page, "wiki-status")} ${JSON.stringify(calls.wiki)}`);
check("API en panne : état error et message lisible", (await text(page, "panne-status")) === "error" && /500/.test(await text(page, "panne-error")), `${await text(page, "panne-status")} ${await text(page, "panne-error")}`);

await page.locator('sonic-button[value="Lyon"]').click();
await page.waitForTimeout(1200);
check("choix → relecture avec la valeur de vary", JSON.stringify(calls.wiki) === '[{"title":"Lyon"}]', JSON.stringify(calls.wiki));
check("réponse publiée", (await text(page, "wiki-title")) === "Lyon" && (await text(page, "wiki-extract")) === "Résumé de Lyon.", await text(page, "wiki-extract"));

await page.locator('sonic-button[value="Lyon"]').click();
await page.waitForTimeout(1000);
check("même valeur : pas de nouvel appel", calls.wiki?.length === 1, JSON.stringify(calls.wiki));

await page.locator('sonic-button[value="Tours"]').click();
await page.waitForTimeout(1200);
check("autre choix : nouvel appel", JSON.stringify(calls.wiki?.at(-1)) === '{"title":"Tours"}' && (await text(page, "wiki-title")) === "Tours", JSON.stringify(calls.wiki));

await page.screenshot({path: "/tmp/smoke-api-sources.png"});
check("aucune erreur JS / CSP", errors.length === 0, errors.join(" | ").slice(0, 400));
await browser.close();
server.close();
console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
process.exit(failures ? 1 : 0);
