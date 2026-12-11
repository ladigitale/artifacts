import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/input";
import "@supersoniks/concorde/pop";
import "@supersoniks/concorde/menu";
import "@supersoniks/concorde/menu-item";
import "@supersoniks/concorde/modal";
import "@supersoniks/concorde/fieldset";
import "@supersoniks/concorde/form-layout";
import {html, LitElement, css, nothing} from "lit";
import {customElement, property, state} from "lit/decorators.js";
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
  /** Tri : toujours son propre sélecteur, jamais compté parmi les filtres ni rappelé en puce. */
  sort?: boolean;
};

/** Au-delà d'un filtre, ils passent dans une modale : la barre ne s'empile pas. */
const INLINE_MAX = 1;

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
      .toolbar sonic-input[hidden] {
        display: none;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-1) var(--ui-2);
        margin-top: var(--ui-2);
      }
      .chip-name {
        color: var(--ui-muted);
      }
      .count {
        font-variant-numeric: tabular-nums;
      }
      /* Sur mobile, le tri se réduit à son icône : la barre tient sur une ligne. */
      @media (max-width: 40rem) {
        .toolbar {
          flex-wrap: nowrap;
        }
        .toolbar sonic-input {
          flex: 1 1 auto;
          min-width: 0;
        }
        .sort .trigger-label,
        .sort .caret {
          display: none;
        }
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
  /** Sans champ de recherche (ex. Modération). */
  @property({type: Boolean}) noSearch = false;
  @state() private modalOpen = false;

  /** `search-change` : pour les pages qui gèrent la recherche elles-mêmes (le DataProvider reste écrit). */
  private onSearch = (e: Event) => {
    const value = String((e.currentTarget as {value?: unknown} | null)?.value ?? "");
    this.dispatchEvent(new CustomEvent("search-change", {detail: {value}, bubbles: true, composed: true}));
  };

  private choose(e: Event | null, name: string, value: string) {
    if (e) hidePop(e);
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

  /** `block` : pleine largeur, libellé = valeur courante (dans la modale de filtres). */
  private renderSelect(select: FilterSelectConfig, block = false) {
    const active =
      select.defaultValue !== undefined &&
      select.value !== undefined &&
      select.value !== select.defaultValue;

    return html`
      <sonic-pop
        placement=${select.sort ? "bottom-end" : "bottom-start"}
        shadow="sm"
        class=${select.sort ? "sort" : ""}
        style=${block ? "display: block" : ""}
      >
        <sonic-button
          variant="outline"
          size="sm"
          ?active=${active && !block}
          shape=${block ? "block" : "default"}
          align=${block ? "left" : nothing}
          aria-label=${select.sort || block ? `${select.label} : ${this.currentLabel(select)}` : nothing}
        >
          <sonic-icon
            slot="prefix"
            library="custom"
            name=${select.icon ?? "filter"}
            size="sm"
          ></sonic-icon>
          <span class="trigger-label">${block ? this.currentLabel(select) : select.triggerLabel}</span>
          <sonic-icon
            class="caret"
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

  private currentLabel(select: FilterSelectConfig): string {
    const v = select.value ?? select.defaultValue;
    return select.options.find((o) => o.value === v)?.label ?? select.triggerLabel;
  }

  private isActive(select: FilterSelectConfig): boolean {
    return select.defaultValue !== undefined && select.value !== undefined && select.value !== select.defaultValue;
  }

  private renderModal(filters: FilterSelectConfig[], activeCount: number) {
    return html`
      <sonic-modal
        maxWidth="min(100vw, 32rem)"
        .visible=${this.modalOpen}
        @hidden=${() => (this.modalOpen = false)}
      >
        <sonic-modal-title>Filtres</sonic-modal-title>
        <sonic-modal-content>
          <sonic-fieldset variant="ghost" tight style="--sc-_py: 0; --sc-_mb: 0">
            <sonic-form-layout>
              ${filters.map(
                (f) => html`<div>
                  <div style="margin: 0 0 0.375rem; font-size: 0.875rem; font-weight: 600">${f.label}</div>
                  ${this.renderSelect(f, true)}
                </div>`,
              )}
            </sonic-form-layout>
          </sonic-fieldset>
        </sonic-modal-content>
        <sonic-modal-actions>
          <sonic-button
            variant="ghost"
            ?disabled=${activeCount === 0}
            @click=${() => this.resetAll(filters)}
            >Réinitialiser</sonic-button
          >
          <sonic-button type="primary" @click=${() => (this.modalOpen = false)}>Terminé</sonic-button>
        </sonic-modal-actions>
      </sonic-modal>
    `;
  }

  private resetAll(filters: FilterSelectConfig[]) {
    for (const f of filters) if (this.isActive(f)) this.choose(null, f.name, f.defaultValue!);
  }

  /** Rappel léger des filtres actifs ; la croix remet la valeur par défaut. */
  private renderChips(active: FilterSelectConfig[]) {
    if (!active.length) return nothing;
    return html`<div class="chips" aria-label="Filtres actifs">
      ${active.map((f) => {
        const label = f.options.find((o) => o.value === f.value)?.label ?? f.value;
        return html`<sonic-button
          size="xs"
          variant="outline"
          shape="pill"
          aria-label=${`Retirer le filtre ${f.label} : ${label}`}
          @click=${() => this.choose(null, f.name, f.defaultValue!)}
        >
          <span class="chip-name">${f.label} :</span>&nbsp;${label}
          <sonic-icon slot="suffix" library="custom" name="xmark" size="xs"></sonic-icon>
        </sonic-button>`;
      })}
    </div>`;
  }

  protected render() {
    const filters = this.selects.filter((s) => !s.sort);
    const sorts = this.selects.filter((s) => s.sort);
    const inModal = filters.length > INLINE_MAX;
    const active = filters.filter((f) => this.isActive(f));
    return html`
      <div class="toolbar">
        <sonic-input
          ?hidden=${this.noSearch}
          name=${this.searchName}
          type="search"
          size="sm"
          placeholder=${this.searchPlaceholder}
          .value=${this.searchValue}
          @input=${this.onSearch}
        >
          <sonic-icon slot="prefix" library="custom" name="search" size="sm"></sonic-icon>
        </sonic-input>
        ${inModal
          ? html`<sonic-button variant="outline" size="sm" ?active=${active.length > 0} @click=${() => (this.modalOpen = true)}>
              <sonic-icon slot="prefix" library="custom" name="filter-list" size="sm"></sonic-icon>
              Filtres${active.length ? html`&nbsp;<span class="count">(${active.length})</span>` : nothing}
            </sonic-button>`
          : filters.map((select) => this.renderSelect(select))}
        ${sorts.map((select) => this.renderSelect(select))}
      </div>
      ${inModal ? this.renderChips(active) : nothing}
      ${inModal && this.modalOpen ? this.renderModal(filters, active.length) : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-filter-bar": ArtifactFilterBar;
  }
}
