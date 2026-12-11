import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/pop";
import "@supersoniks/concorde/menu";
import "@supersoniks/concorde/menu-item";
import {css, html, LitElement} from "lit";
import {customElement, property, state} from "lit/decorators.js";
import {chooseTheme, loadStoredThemeId} from "../appearance";
import {uiStyles} from "../styles/ui";
import {THEMES, type ArtifactTheme} from "../themes";

type ThemeOption = ArtifactTheme;

@customElement("artifact-theme-switcher")
export class ArtifactThemeSwitcher extends LitElement {
  static styles = [
    uiStyles,
    css`
      :host {
        display: inline-block;
        vertical-align: middle;
      }
      :host([block]) {
        display: block;
      }
      .label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      :host([compact]) .label {
        display: none;
      }
      .sw {
        position: relative;
        flex: none;
        display: inline-grid;
        place-items: center;
        width: 1.75rem;
        height: 1.75rem;
        border-radius: var(--sc-rounded-sm, 0.25rem);
        background: var(--b);
        color: var(--i);
        border: 1px solid var(--ui-line-strong);
        font-family: var(--sc-font-family-headings, inherit);
        font-size: 0.6875rem;
        font-weight: 700;
        line-height: 1;
      }
      .sw::after {
        content: "";
        position: absolute;
        inset-block-end: 2px;
        inset-inline-end: 2px;
        width: 0.4rem;
        height: 0.4rem;
        border-radius: 50%;
        background: var(--p);
      }
      .dot {
        flex: none;
        width: 0.875rem;
        height: 0.875rem;
        border-radius: 50%;
        background: var(--b);
        box-shadow: inset 0 0 0 3px var(--p), 0 0 0 1px var(--ui-line-strong);
      }
    `,
  ];

  /** Icône seule (barre repliée, barre haute mobile). */
  @property({type: Boolean, reflect: true}) compact = false;
  /** Pleine largeur, aligné à gauche (barre latérale). */
  @property({type: Boolean, reflect: true}) block = false;
  @property({type: String}) placement = "bottom-end";

  @state() private themeId = loadStoredThemeId();

  private pick(id: string) {
    this.themeId = id;
    chooseTheme(id);
  }

  private current(): ThemeOption {
    return THEMES.find((t) => t.id === this.themeId) ?? THEMES[0];
  }

  private option(t: ThemeOption) {
    const on = t.id === this.themeId;
    return html`
      <sonic-menu-item
        role="menuitemradio"
        aria-checked=${on ? "true" : "false"}
        ?active=${on}
        @click=${() => this.pick(t.id)}
      >
        <span slot="prefix" class="sw" style=${`--b:${t.base};--i:${t.ink};--p:${t.accent}`} aria-hidden="true">Aa</span>
        ${t.label}
        ${on ? html`<sonic-icon slot="suffix" library="custom" name="check" size="xs"></sonic-icon>` : null}
      </sonic-menu-item>
    `;
  }

  render() {
    const cur = this.current();
    return html`
      <sonic-pop placement=${this.placement} shadow="sm">
        <sonic-button
          variant="ghost"
          size="sm"
          shape=${this.block ? "block" : "default"}
          justify=${this.block && !this.compact ? "flex-start" : "center"}
          title="Apparence" aria-label=${`Apparence : ${cur.label}`}>
          <span
            slot="prefix"
            class="dot"
            style=${`--b:${cur.base};--p:${cur.accent}`}
            aria-hidden="true"
          ></span>
          <span class="label">${cur.label}</span>
        </sonic-button>
        <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="12rem" aria-label="Thème">
          ${THEMES.map((t) => this.option(t))}
        </sonic-menu>
      </sonic-pop>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-theme-switcher": ArtifactThemeSwitcher;
  }
}
