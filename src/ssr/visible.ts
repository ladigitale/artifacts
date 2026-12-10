/**
 * Ce que le navigateur affichera du HTML rendu (Declarative Shadow DOM), sans exécuter de JavaScript.
 *
 * Un hôte dont la shadow root n'a pas de `<slot>` (ex. `sonic-if` faux) masque ses enfants : leur texte
 * est bien dans le HTML mais ne s'affiche pas. Idem sous `hidden`, `display:none`, `visibility:hidden`.
 */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["style", "script"]);
const MEDIA = new Set(["img", "picture", "video"]);
const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;

type Token = {close: boolean; tag: string; attrs: string} | {text: string};

function tokenize(html: string): Token[] {
  const out: Token[] = [];
  for (const m of html.matchAll(TOKEN)) {
    if (m[0].startsWith("<!--")) continue;
    if (m[2]) out.push({close: m[1] === "/", tag: m[2].toLowerCase(), attrs: m[3] ?? ""});
    else out.push({text: m[0]});
  }
  return out;
}

const hides = (attrs: string): boolean =>
  /(^|\s)hidden(\s|=|$)/i.test(attrs) || /style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs);

type Stage = {tag: string; style: string};
type Scan = {text: string; slot: boolean; media: boolean; tags: Set<string>; stages: Stage[]};

/** Analyse les enfants à partir de `i` jusqu'à la fermeture de `parent` ; rend l'index suivant. */
function children(tokens: Token[], i: number, parent: string, out: Scan): number {
  while (i < tokens.length) {
    const t = tokens[i];
    if ("text" in t) {
      out.text += t.text;
      i++;
      continue;
    }
    if (t.close) {
      if (t.tag === parent) return i + 1;
      i++; // fermeture orpheline
      continue;
    }
    i = element(tokens, i, out);
  }
  return i;
}

function element(tokens: Token[], i: number, out: Scan): number {
  const t = tokens[i] as {tag: string; attrs: string};
  if (t.tag === "slot") out.slot = true;
  if (MEDIA.has(t.tag) && !hides(t.attrs)) out.media = true;
  if (VOID.has(t.tag) || /\/\s*$/.test(t.attrs)) return i + 1;
  if (RAW.has(t.tag)) {
    let j = i + 1;
    while (j < tokens.length && !(!("text" in tokens[j]) && (tokens[j] as {close: boolean; tag: string}).close && (tokens[j] as {tag: string}).tag === t.tag)) j++;
    return j + 1;
  }
  let j = i + 1;
  // Shadow root déclarative : premier enfant `<template shadowrootmode>`.
  let shadow: Scan | null = null;
  while (j < tokens.length && "text" in tokens[j] && !(tokens[j] as {text: string}).text.trim()) j++;
  const first = tokens[j];
  if (first && !("text" in first) && !first.close && first.tag === "template" && /shadowrootmode/i.test(first.attrs)) {
    shadow = {text: "", slot: false, media: false, tags: new Set(), stages: []};
    j = children(tokens, j + 1, "template", shadow);
  } else j = i + 1;
  const light: Scan = {text: "", slot: false, media: false, tags: new Set(), stages: []};
  j = children(tokens, j, t.tag, light);
  if (light.slot && !shadow) out.slot = true;
  if (hides(t.attrs) || t.tag === "template") return j;
  const lightShown = !shadow || shadow.slot;
  out.tags.add(t.tag);
  if (STAGE_TAGS.has(t.tag)) out.stages.push({tag: t.tag, style: /\bstyle\s*=\s*"([^"]*)"/i.exec(t.attrs)?.[1] ?? ""});
  if (shadow) {
    out.text += " " + shadow.text;
    out.media ||= shadow.media;
    for (const tag of shadow.tags) out.tags.add(tag);
    out.stages.push(...shadow.stages);
  }
  if (lightShown) {
    out.text += " " + light.text;
    out.media ||= light.media;
    for (const tag of light.tags) out.tags.add(tag);
    out.stages.push(...light.stages);
  }
  return j;
}

/** Texte affiché (entités non décodées), présence d'une image / vidéo et balises des éléments affichés. */
export function visibleContent(html: string): {text: string; media: boolean; tags: Set<string>; stages: Stage[]} {
  const scan: Scan = {text: "", slot: false, media: false, tags: new Set(), stages: []};
  children(tokenize(html), 0, "", scan);
  return {text: scan.text.replace(/\s+/g, " ").trim(), media: scan.media, tags: scan.tags, stages: scan.stages};
}

/** Le rendu montre-t-il quelque chose : du texte (lettre ou chiffre) ou une image ? */
export function hasVisibleContent(html: string): boolean {
  const {text, media} = visibleContent(html);
  return media || /[\p{L}\p{N}]/u.test(text.replace(/&[#a-z0-9]+;/gi, " "));
}

/**
 * Composants qui dessinent leur contenu dans le navigateur seulement (canvas, WebGL, carte, vidéo, Markdown…) :
 * rendus vides sur le serveur.
 */
export const STAGE_TAGS = new Set([
  "sonic-2d", "sonic-3d", "sonic-map", "sonic-markdown", "sonic-camera", "sonic-video", "sonic-still",
  "sonic-paint", "sonic-physics", "sonic-plot", "sonic-graph", "sonic-procgen", "sonic-shader", "sonic-sketch",
  "sonic-painterly", "sonic-swarm", "sonic-webgpu", "sonic-vectorize", "sonic-qr", "sonic-split-text",
  "sonic-landmarks-overlay", "sonic-face-mesh", "sonic-stage",
]);

/** Texte de la page lui-même (rien d'autre à lire sans lui). */
const TEXT_STAGES = new Set(["sonic-markdown", "sonic-split-text"]);

const decl = (style: string, prop: string): string =>
  new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "i").exec(style.replace(/&#39;|&quot;/g, "'"))?.[1].trim().toLowerCase() ?? "";

/**
 * La scène remplit-elle l'écran ? `position:absolute|fixed` + `inset:0`, ou `width` et `height` à 100 % dans une
 * page sans marge (`page.padding: "none"`, cadre des jeux et des scènes). Une scène invisible ou minuscule (source
 * caméra de 1 px, `opacity:0`) ne compte pas ; dans une page à marge, une scène à 100 % remplit un bloc, pas l'écran.
 */
export function fillsScreen(stage: Stage, padding: string): boolean {
  if (TEXT_STAGES.has(stage.tag)) return true;
  const s = stage.style;
  if (decl(s, "opacity") === "0" || /^[0-2](\.\d+)?px$/.test(decl(s, "width")) || /^[0-2](\.\d+)?px$/.test(decl(s, "height"))) return false;
  if (decl(s, "display") === "none" || decl(s, "visibility") === "hidden") return false;
  if (/^(absolute|fixed)$/.test(decl(s, "position")) && /^0(px)?$/.test(decl(s, "inset"))) return true;
  // Rendu à résolution réduite puis agrandi (`width:60%;height:60%;transform:scale(1.6667)`, coin en haut à gauche) :
  // la scène couvre son cadre comme à 100 %.
  const scale = /^scale\(\s*([\d.]+)\s*\)$/.exec(decl(s, "transform"))?.[1];
  const pct = (v: string) => (/^[\d.]+%$/.test(v) ? parseFloat(v) : NaN);
  if (/^(absolute|fixed)$/.test(decl(s, "position")) && scale && pct(decl(s, "width")) * parseFloat(scale) >= 99 && pct(decl(s, "height")) * parseFloat(scale) >= 99) return true;
  return padding === "none" && decl(s, "width") === "100%" && decl(s, "height") === "100%";
}

/**
 * Scène affichée qui remplit l'écran, ou `null`. Une telle vue garde le chargement du viewer : sa page serveur ne
 * serait qu'un cadre autour d'une scène vide, puis sauterait vers un autre état (écran titre d'un jeu…).
 */
export function stageIn(html: string, padding = "normal"): string | null {
  return visibleContent(html).stages.find((st) => fillsScreen(st, padding))?.tag ?? null;
}
