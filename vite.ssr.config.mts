/**
 * Rendu serveur des pages d'artefact (src/ssr/entry.ts) → dist/ssr/ssr.mjs, module Node autonome
 * (Lit, Lit SSR et Concorde inclus) chargé par Tadaaa (tools/render-artifact/ssr-artifact.mjs).
 * Lancé après le build du site (`yarn build`), qui vide dist/.
 */
import {defineConfig} from "vite";
import concordeConf from "@supersoniks/concorde/vite-config";
import path from "node:path";

export default defineConfig(
  concordeConf({
    componentPrefix: "sonic",
    viteConfig: {
      publicDir: false,
      build: {
        ssr: path.resolve(import.meta.dirname, "src/ssr/entry.ts"),
        outDir: path.resolve(import.meta.dirname, "dist/ssr"),
        emptyOutDir: true,
        target: "node22",
        rolldownOptions: {output: {format: "es", entryFileNames: "ssr.mjs", codeSplitting: false}},
      },
      ssr: {noExternal: true, target: "node"},
      resolve: {
        alias: [
          // Accueil (src/ssr/home.ts) : les scènes embarquées de `artifact-landing` restent des cadres vides.
          {find: /^\.\/artifact-viewer$/, replacement: path.resolve(import.meta.dirname, "src/ssr/viewer-stub.ts")},
          {find: /^jsonata$/, replacement: "@supersoniks/creative-stack/jsonata"},
          // Hook d'import CSS de Node (test par un import data:) : Rolldown ne sait pas l'empaqueter, inutile ici.
          {find: "@lit-labs/ssr-dom-shim/register-css-hook.js", replacement: path.resolve(import.meta.dirname, "src/ssr/no-css-hook.ts")},
        ],
      },
    },
  }),
);
