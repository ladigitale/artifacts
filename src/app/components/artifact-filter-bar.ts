import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/input";
import "@supersoniks/concorde/pop";
import "@supersoniks/concorde/menu";
import "@supersoniks/concorde/menu-item";
import {html, LitElement, css} from "lit";
import {customElement, property} from "lit/decorators.js";
import {hidePop, uiStyles} from "../styles/ui";

export type FilterOption = {
  value: string;
  label: string;
};

export type FilterSelectConfig = {
  name: string;
  label: string;
  triggerLabel: string;
  icon?: string;
  options: readonly FilterOption[];
  value?: string;
  defaultValue?: string;
};

@customElement("artifact-filter-bar")
export class ArtifactFilterBar extends LitElement {
  static styles = [
    uiStyles,
    css`
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--ui-2);
      }
      .toolbar sonic-input {
        flex: 1 1 14rem;
        min-width: 10rem;
        /* Loupe discrète sur fond de surface, au lieu du bloc plein de Concorde. */
        --sc-input-addon-bg: transparent;
        --sc-input-addon-color: var(--ui-muted);
        --sc-input-bg: var(--sc-base);
      }
      .label {
        display: block;
        padding: var(--ui-1) var(--ui-2) var(--ui-2);
        color: var(--ui-muted);
        font-size: var(--ui-fs-xs);
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
    `,
  ];

  @property({type: String}) searchName = "q";
  @property({type: String}) searchPlaceholder = "Rechercher…";
  @property({attribute: false}) selects: FilterSelectConfig[] = [];
  /** Valeur initiale du champ (pages qui ne passent pas par un DataProvider de formulaire). */
  @property({type: String}) searchValue = "";

  /** `search-change` : pour les pages qui gèrent la recherche elles-mêmes (le DataProvider reste écrit). */
  private onSearch = (e: Event) => {
    const value = String((e.currentTarget as {value?: unknown} | null)?.value ?? "");
    this.dispatchEvent(new CustomEvent("search-change", {detail: {value}, bubbles: true, composed: true}));
  };

  private choose(e: Event, name: string, value: string) {
    hidePop(e);
    this.dispatchEvent(
      new CustomEvent("select-change", {detail: {name, value}, bubbles: true, composed: true}),
    );
  }

  private renderOption(select: FilterSelectConfig, option: FilterOption) {
    const on = (select.value ?? select.defaultValue) === option.value;
    return html`
      <sonic-menu-item
        role="menuitemradio"
        aria-checked=${on ? "true" : "false"}
        ?active=${on}
        @click=${(e: Event) => this.choose(e, select.name, option.value)}
      >
        ${option.label}
        ${on ? html`<sonic-icon slot="suffix" library="custom" name="check" size="xs"></sonic-icon>` : null}
      </sonic-menu-item>
    `;
  }

  private renderSelect(select: FilterSelectConfig) {
    const active =
      select.defaultValue !== undefined &&
      select.value !== undefined &&
      select.value !== select.defaultValue;

    return html`
      <sonic-pop placement="bottom-start" shadow="sm">
        <sonic-button variant="outline" size="sm" ?active=${active}>
          <sonic-icon
            slot="prefix"
            library="custom"
            name=${select.icon ?? "filter"}
            size="sm"
          ></sonic-icon>
          ${select.triggerLabel}
          <sonic-icon
            slot="suffix"
            library="custom"
            name="nav-arrow-down"
            size="sm"
          ></sonic-icon>
        </sonic-button>
        <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="12rem" aria-label=${select.label}>
          <span class="label">${select.label}</span>
          ${select.options.map((option) => this.renderOption(select, option))}
        </sonic-menu>
      </sonic-pop>
    `;
  }

  protected render() {
    return html`
      <div class="toolbar">
        <sonic-input
          name=${this.searchName}
          type="search"
          size="sm"
          placeholder=${this.searchPlaceholder}
          .value=${this.searchValue}
          @input=${this.onSearch}
        >
          <sonic-icon
            slot="prefix"
            library="custom"
            name="search"
            size="sm"
          ></sonic-icon>
        </sonic-input>
        ${this.selects.map((select) => this.renderSelect(select))}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-filter-bar": ArtifactFilterBar;
  }
}
