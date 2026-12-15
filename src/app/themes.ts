/**
 * Les deux thèmes d'Artefacts, un clair et un sombre (source : `src/css/themes.css`, généré avec ces valeurs).
 * Les anciens identifiants (Tadaaa, Citron) sont ramenés au plus proche.
 */
export type ArtifactTheme = {id: string; label: string; dark: boolean; base: string; ink: string; accent: string};

export const THEMES: ArtifactTheme[] = [
  {id: "affiche", label: "Clair", dark: false, base: "#f7f4ee", ink: "#211c33", accent: "#ff6b2c"},
  {id: "nuit", label: "Sombre", dark: true, base: "#211c33", ink: "#f7f4ee", accent: "#ff8548"},
];

export const DEFAULT_THEME = "affiche";

const LEGACY_DARK = new Set(["dark", "dracula", "nord", "synthwave", "terminal", "coraline", "crepuscule"]);

/** Identifiant connu, ou l'équivalent le plus proche (sombre → `nuit`, le reste → `affiche`). */
export function normalizeTheme(id: string | null | undefined): string {
  const v = (id ?? "").trim();
  if (THEMES.some((t) => t.id === v)) return v;
  return LEGACY_DARK.has(v) ? "nuit" : DEFAULT_THEME;
}

export function isDarkTheme(id: string): boolean {
  return THEMES.find((t) => t.id === id)?.dark ?? false;
}
