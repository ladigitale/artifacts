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

type Scan = {text: string; slot: boolean; media: boolean};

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
    shadow = {text: "", slot: false, media: false};
    j = children(tokens, j + 1, "template", shadow);
  } else j = i + 1;
  const light: Scan = {text: "", slot: false, media: false};
  j = children(tokens, j, t.tag, light);
  if (light.slot && !shadow) out.slot = true;
  if (hides(t.attrs) || t.tag === "template") return j;
  const lightShown = !shadow || shadow.slot;
  if (shadow) {
    out.text += " " + shadow.text;
    out.media ||= shadow.media;
  }
  if (lightShown) {
    out.text += " " + light.text;
    out.media ||= light.media;
  }
  return j;
}

/** Texte affiché (entités non décodées) et présence d'une image / vidéo visible. */
export function visibleContent(html: string): {text: string; media: boolean} {
  const scan: Scan = {text: "", slot: false, media: false};
  children(tokenize(html), 0, "", scan);
  return {text: scan.text.replace(/\s+/g, " ").trim(), media: scan.media};
}

/** Le rendu montre-t-il quelque chose : du texte (lettre ou chiffre) ou une image ? */
export function hasVisibleContent(html: string): boolean {
  const {text, media} = visibleContent(html);
  return media || /[\p{L}\p{N}]/u.test(text.replace(/&[#a-z0-9]+;/gi, " "));
}
