import {LitElement, html, css} from "lit";
import {customElement} from "lit/decorators.js";

/**
 * Attente sans mot : trois formes (rond, carré, triangle) aux couleurs décoratives du thème
 * sautent l'une après l'autre, s'écrasent à l'atterrissage et tournent en l'air ; leur
 * ombre se resserre pendant le saut. N'apparaît qu'après 300 ms (un chargement rapide ne
 * clignote pas). Lecteurs d'écran : `role="status"` + libellé. Mouvement réduit : les
 * formes pulsent sur place. Les formes sont des éléments HTML : leurs animations (transform, opacité)
 * passent par le compositeur et restent fluides pendant que le fil principal est occupé.
 */
@customElement("artifact-loader")
export class ArtifactLoader extends LitElement {
  static styles = css`
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: var(--artifact-loader-height, min(60svh, 22rem));
      padding: 1rem;
      box-sizing: border-box;
      --ink: var(--artifact-page-ink, var(--sc-base-content, #17130e));
      /* Couleurs de page de l'artefact attendu (page-color.ts), posées par le viewer : pas de saut de couleur. */
      background: var(--artifact-page-bg, transparent);
      --c1: var(--sc-deco-1, var(--sc-primary, #ff5fa2));
      --c2: var(--sc-deco-2, var(--sc-info, #19d3c5));
      --c3: var(--sc-deco-3, var(--sc-warning, #ffd23f));
    }
    .stage {
      opacity: 0;
      animation: appear 0.3s ease 0.3s forwards;
      /* Formes en HTML (et non en éléments SVG) : leurs animations de transform et d'opacité tournent sur le
         compositeur, elles restent fluides quand le fil principal charge et compile l'artefact. */
      position: relative;
      width: var(--artifact-loader-size, 7.5rem);
      aspect-ratio: 120 / 64;
    }
    .hop,
    .shadow {
      position: absolute;
      will-change: transform;
    }
    .hop {
      top: 42.1875%;
      width: 21.6667%;
      height: 40.625%;
      transform-origin: 50% 100%;
      animation: hop 1.5s cubic-bezier(0.45, 0, 0.55, 1) infinite;
    }
    .s3 {
      top: 39.0625%;
      width: 23.3333%;
      height: 43.75%;
    }
    .s1 { left: 5.8333%; }
    .s2 { left: 39.1667%; }
    .s3 { left: 71.6667%; }
    .spin {
      width: 100%;
      height: 100%;
      transform-origin: 50% 60%;
      will-change: transform;
      animation: spin 1.5s cubic-bezier(0.45, 0, 0.55, 1) infinite;
    }
    .spin svg {
      display: block;
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .spin svg > * {
      stroke: var(--ink);
      stroke-width: 2.5;
      stroke-linejoin: round;
      vector-effect: non-scaling-stroke;
    }
    .shadow {
      top: 85.9375%;
      width: 21.6667%;
      height: 9.375%;
      border-radius: 50%;
      background: var(--ink);
      opacity: 0.15;
      transform-origin: 50% 50%;
      animation: shadow 1.5s cubic-bezier(0.45, 0, 0.55, 1) infinite;
    }
    .d1 { left: 5.8333%; }
    .d2 { left: 39.1667%; }
    .d3 { left: 72.5%; }
    .s1 svg > * { fill: var(--c1); }
    .s2 svg > * { fill: var(--c2); }
    .s3 svg > * { fill: var(--c3); }
    .s2 .spin { --spin: 90deg; }
    .s3 .spin { --spin: -360deg; }
    .s2, .s2 .spin, .d2 { animation-delay: 0.18s; }
    .s3, .s3 .spin, .d3 { animation-delay: 0.36s; }

    @keyframes appear {
      to { opacity: 1; }
    }
    /* Accroupi → bond → atterrissage écrasé → rebond. */
    @keyframes hop {
      0%, 62%, 100% { transform: translateY(0) scale(1, 1); }
      8% { transform: translateY(0) scale(1.18, 0.78); }
      14% { transform: translateY(-6px) scale(0.86, 1.16); }
      30% { transform: translateY(-30px) scale(1, 1); }
      44% { transform: translateY(-4px) scale(0.92, 1.1); }
      50% { transform: translateY(0) scale(1.22, 0.76); }
      56% { transform: translateY(0) scale(0.96, 1.05); }
    }
    /* Tour en l'air, posé à plat (carré d'un quart de tour, triangle d'un tour entier). */
    @keyframes spin {
      0%, 14% { transform: rotate(0); }
      44%, 100% { transform: rotate(var(--spin, 0deg)); }
    }
    @keyframes shadow {
      0%, 8%, 50%, 62%, 100% { transform: scale(1); opacity: 0.15; }
      30% { transform: scale(0.45); opacity: 0.06; }
    }
    @media (prefers-reduced-motion: reduce) {
      .hop, .shadow { animation: pulse 1.6s ease-in-out infinite; }
      .spin { animation: none; }
      .s2, .d2 { animation-delay: 0.25s; }
      .s3, .d3 { animation-delay: 0.5s; }
      @keyframes pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.35; }
      }
    }
  `;

  render() {
    return html`<div class="stage" role="status" aria-label="Chargement">
      <div class="shadow d1" aria-hidden="true"></div>
      <div class="shadow d2" aria-hidden="true"></div>
      <div class="shadow d3" aria-hidden="true"></div>
      <div class="hop s1" aria-hidden="true">
        <div class="spin"><svg viewBox="0 0 26 26" focusable="false"><circle cx="13" cy="13" r="13" /></svg></div>
      </div>
      <div class="hop s2" aria-hidden="true">
        <div class="spin"><svg viewBox="0 0 26 26" focusable="false"><rect x="0" y="0" width="26" height="26" rx="5" /></svg></div>
      </div>
      <div class="hop s3" aria-hidden="true">
        <div class="spin"><svg viewBox="0 0 28 28" focusable="false"><path d="M14 0 L28 28 L0 28 Z" /></svg></div>
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-loader": ArtifactLoader;
  }
}
