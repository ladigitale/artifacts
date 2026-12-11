import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/input";
import "@supersoniks/concorde/textarea";
import "@supersoniks/concorde/form-layout";
import "@supersoniks/concorde/group";
import "@supersoniks/concorde/tooltip";
import "@supersoniks/concorde/fieldset";
import "@supersoniks/concorde/states";
import "@supersoniks/concorde/modal";
import {css, html, LitElement, nothing} from "lit";
import {customElement, property, state} from "lit/decorators.js";
import {dp, set} from "@supersoniks/concorde/utils";
import {handle} from "@supersoniks/concorde/decorators";
import {fullDate, uiStyles, VISIBILITY_LABELS} from "../styles/ui";
import {
  artifactEditFormKey,
  artifactTabKey,
  emptyArtifactEditForm,
  type ArtifactEditForm,
  type ArtifactTab,
} from "../dp";
import "./artifact-versions-page";
import {getArtifact, patchArtifact} from "../cloud/client";
import {loadArtifactsAccount} from "../cloud/account";
import {explainFetchError, loadApiBaseUrl} from "../cloud/api-base";
import {navigate} from "../navigate";
import {SonicToast} from "@supersoniks/concorde/toast";

const VIS_ICONS: Record<string, string> = {public: "globe", link: "link", private: "lock"};

type Tab = ArtifactTab["tab"];
const TABS: {value: Tab; label: string; icon: string}[] = [
  {value: "infos", label: "Infos", icon: "edit-pencil"},
  {value: "versions", label: "Versions", icon: "clock"},
  {value: "partage", label: "Partage", icon: "share-android"},
];

/** Adresse d'un onglet : `/versions` garde son chemin historique, `partage` passe en paramètre. */
function tabUrl(slug: string, tab: Tab): string {
  if (tab === "versions") return `/admin/${slug}/versions`;
  return `/admin/${slug}/edit${tab === "partage" ? "?onglet=partage" : ""}`;
}

const editStyles = css`
  .tabs {
    border-bottom: 1px solid var(--sc-border-color);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs sonic-group {
    --sc-btn-rounded: var(--sc-rounded) var(--sc-rounded) 0 0;
  }
  .tabs sonic-button {
    white-space: nowrap;
  }
  .dot {
    display: inline-block;
    width: 0.4rem;
    height: 0.4rem;
    margin-left: 0.35rem;
    border-radius: 50%;
    background: var(--sc-warning, currentColor);
    vertical-align: middle;
  }
  sonic-states {
    display: block;
    margin-top: var(--ui-5);
  }
  .form,
  .stack {
    max-width: 44rem;
  }
  .form sonic-fieldset {
    background: var(--sc-base);
    --sc-_mb: 0;
  }

  .stack {
    display: grid;
    gap: var(--ui-6);
  }
  .slug-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ui-2) var(--ui-3);
    color: var(--ui-muted);
    font-size: var(--ui-fs-sm);
  }
  .vis {
    display: flex;
    flex-direction: column;
    gap: var(--ui-2);
  }
  .snippet {
    margin: 0;
    padding: var(--ui-3) var(--ui-4);
    border: 1px solid var(--ui-line);
    border-radius: var(--ui-radius);
    background: var(--sc-base-50);
    font-size: var(--ui-fs-xs);
    line-height: 1.6;
    overflow-x: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  details {
    font-size: var(--ui-fs-sm);
    color: var(--ui-muted);
  }
  summary {
    cursor: pointer;
    padding: var(--ui-1) 0;
    color: var(--sc-base-content);
    font-weight: 500;
  }
  details ul {
    display: flex;
    flex-direction: column;
    gap: var(--ui-1);
    margin-top: var(--ui-2);
  }
`;

/** « Jeu, 3D » → ["Jeu", "3D"] (vides et doublons retirés, 6 au plus comme l'API). */
export function splitTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out.slice(0, 6);
}

@customElement("artifact-edit-page")
export class ArtifactEditPage extends LitElement {
  static styles = [uiStyles, editStyles];

  @state() form: ArtifactEditForm = emptyArtifactEditForm();

  /** Chaque champ (sonic-input) écrit sa clé seule : écoute par clé, la racine ne voit pas ces écritures. */
  @handle(artifactEditFormKey.title)
  onTitle(v: string | null | undefined): void {
    this.form = {...this.form, title: v ?? ""};
  }

  @handle(artifactEditFormKey.description)
  onDescription(v: string | null | undefined): void {
    this.form = {...this.form, description: v ?? ""};
  }

  @handle(artifactEditFormKey.slug)
  onSlug(v: string | null | undefined): void {
    this.form = {...this.form, slug: v ?? ""};
  }

  @handle(artifactEditFormKey.tags)
  onTags(v: string | null | undefined): void {
    this.form = {...this.form, tags: v ?? ""};
  }

  @handle(artifactEditFormKey.visibility)
  onVisibility(v: string | null | undefined): void {
    this.form = {...this.form, visibility: v || "private"};
  }

  @property({type: String}) slug = "";
  /** Onglet ouvert ; posé par la route (`/versions`) ou par `?onglet=`. */
  @property({type: String}) tab: Tab = "infos";

  @state() private error = "";
  @state() private loading = true;
  @state() private saving = false;
  @state() private artifactId = "";
  @state() private visibility = "private";
  @state() private linkToken: string | null = null;
  @state() private copied = false;
  /** Export de l'app autonome en cours : étape affichée dans le bouton. */
  @state() private exporting = "";
  /** Changement d'adresse en attente de confirmation (modale). */
  @state() private askSlug = false;
  @state() private heading = "";
  @state() private updatedAt = "";
  /** Photographie du formulaire à l'ouverture : sert à savoir s'il y a quelque chose à enregistrer. */
  @state() private initial = "";

  connectedCallback() {
    super.connectedCallback();
    dp(artifactEditFormKey);
    set(artifactEditFormKey, emptyArtifactEditForm());
    const asked = new URLSearchParams(location.search).get("onglet");
    if (asked === "partage" || asked === "versions") this.tab = asked;
    set(artifactTabKey, {tab: this.tab});
    void this.load();
  }

  @handle(artifactTabKey.tab)
  onTab(v: string | null | undefined): void {
    if (v !== "infos" && v !== "versions" && v !== "partage") return;
    if (v === this.tab) return;
    this.tab = v;
    const url = tabUrl(this.slug, v);
    if (location.pathname + location.search !== url) history.replaceState(history.state, "", url);
  }

  private async load() {
    this.loading = true;
    this.error = "";
    if (!loadArtifactsAccount()) {
      this.error = "Connectez-vous pour éditer.";
      this.loading = false;
      return;
    }
    try {
      const a = await getArtifact(this.slug);
      this.artifactId = a.id;
      this.visibility = a.visibility ?? "private";
      this.linkToken = a.linkToken ?? null;
      this.heading = a.title ?? a.slug;
      this.updatedAt = a.updatedAt ?? "";
      const next = {
        title: a.title ?? "",
        description: a.description ?? "",
        slug: a.slug ?? "",
        visibility: a.visibility ?? "private",
        tags: (a.tags ?? []).map((t) => t.name).join(", "),
      };
      set(artifactEditFormKey, next);
      this.initial = JSON.stringify(next);
    } catch (e) {
      this.error = explainFetchError(e, loadApiBaseUrl());
    } finally {
      this.loading = false;
    }
  }

  private dirty(): boolean {
    const f = this.form;
    if (!f) return false;
    return (
      JSON.stringify({
        title: f.title ?? "",
        description: f.description ?? "",
        slug: f.slug ?? "",
        visibility: f.visibility ?? "",
        tags: f.tags ?? "",
      }) !== this.initial
    );
  }

  private async save(e: Event | null, slugConfirmed = false) {
    e?.preventDefault();
    if (this.saving) return;
    const form = dp(artifactEditFormKey).get() as ArtifactEditForm | undefined;
    if (!form || !this.artifactId) return;
    // Changer l'adresse casse les liens déjà partagés : on le dit au moment d'enregistrer.
    if (!slugConfirmed && form.slug && form.slug !== this.slug) {
      this.askSlug = true;
      return;
    }
    this.askSlug = false;
    this.saving = true;
    this.error = "";
    try {
      const updated = await patchArtifact(this.artifactId, {
        title: form.title,
        description: form.description || null,
        slug: form.slug,
        visibility: form.visibility,
        tags: splitTags(form.tags ?? ""),
      });
      navigate(`/admin/${updated.slug}/edit`);
      this.slug = updated.slug;
      await this.load();
      SonicToast.add({text: "Modifications enregistrées.", status: "success"});
    } catch (err) {
      this.error = explainFetchError(err, loadApiBaseUrl());
    } finally {
      this.saving = false;
    }
  }

  /** Balise d'intégration (embed.js) ; un artefact « lien » embarque son jeton. */
  private embedSnippet(): string {
    const src = new URL("/embed.js", location.origin).href;
    const key = this.visibility === "link" && this.linkToken ? ` data-key="${this.linkToken}"` : "";
    return `<script src="${src}" data-artifact="${this.slug}"${key} async></script>`;
  }

  private async copySnippet() {
    try {
      await navigator.clipboard.writeText(this.embedSnippet());
      this.copied = true;
      setTimeout(() => (this.copied = false), 1800);
    } catch {
      /* presse-papiers refusé : le texte reste sélectionnable */
    }
  }

  private renderEmbed() {
    return html`
      <section class="panel panel-pad section" aria-labelledby="embed-title">
        <div class="section-head">
          <h2 id="embed-title">Intégrer sur un site</h2>
          <p class="sub">Collez cette balise dans la page où l’artefact doit apparaître.</p>
        </div>
        ${this.visibility === "private"
          ? html`<p class="hint">
              Cet artefact est privé. Passez-le en « Public » ou « Lien » pour l’intégrer ailleurs.
            </p>`
          : html`
              <pre class="snippet"><code>${this.embedSnippet()}</code></pre>
              <div class="actions">
                <sonic-button type="primary" size="sm" @click=${() => this.copySnippet()}>
                  <sonic-icon
                    slot="prefix"
                    library="custom"
                    name=${this.copied ? "check" : "copy"}
                    size="sm"
                  ></sonic-icon>
                  ${this.copied ? "Balise copiée" : "Copier la balise"}
                </sonic-button>
              </div>
              ${this.visibility === "link"
                ? html`<p class="hint">Le jeton de lien est visible dans le code de la page hôte.</p>`
                : nothing}
              <details>
                <summary>Options de la balise</summary>
                <ul>
                  <li><code>data-theme</code> — thème de l’intégration</li>
                  <li><code>data-view</code> — vue affichée au démarrage</li>
                  <li><code>data-height</code> — hauteur fixe</li>
                  <li><code>data-target</code> — élément qui accueille l’artefact</li>
                  <li><code>data-transparent</code> — fond transparent</li>
                  <li><code>data-open-link="false"</code> — pas de lien vers la page de l’artefact</li>
                </ul>
              </details>
            `}
      </section>
    `;
  }

  /** « Télécharger l'app » : un fichier HTML qui ouvre l'artefact sans le site (`standalone-export.ts`). */
  private async downloadApp() {
    if (this.exporting) return;
    this.exporting = "Préparation";
    try {
      const {exportStandaloneApp} = await import("../standalone-export");
      const result = await exportStandaloneApp(this.slug, {
        linkToken: this.visibility === "link" ? this.linkToken : null,
        progress: (step) => (this.exporting = step),
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const mo = (result.size / 1e6).toFixed(1).replace(".", ",");
      SonicToast.add({
        text:
          this.visibility === "private"
            ? `${result.filename} (${mo} Mo) : version ${result.version}, elle ne se mettra pas à jour tant que l'artefact reste privé.`
            : `${result.filename} (${mo} Mo) : version ${result.version}, mise à jour au lancement quand il y a du réseau.`,
        status: "success",
      });
    } catch (err) {
      SonicToast.add({text: `Export impossible : ${err instanceof Error ? err.message : String(err)}`, status: "error"});
    } finally {
      this.exporting = "";
    }
  }

  private renderStandalone() {
    return html`
      <section class="panel panel-pad section" aria-labelledby="standalone-title">
        <div class="section-head">
          <h2 id="standalone-title">App autonome</h2>
          <p class="sub">Un fichier à envoyer : il s’ouvre dans un navigateur, sans le site ni réseau.</p>
        </div>
        <div class="actions">
          <sonic-button type="primary" size="sm" ?disabled=${!!this.exporting} @click=${() => this.downloadApp()}>
            <sonic-icon slot="prefix" library="custom" name="download" size="sm"></sonic-icon>
            ${this.exporting ? `${this.exporting}…` : "Télécharger l’app"}
          </sonic-button>
        </div>
      </section>
    `;
  }

  private renderSkeleton() {
    return html`
      <div class="page" aria-busy="true">
        <div class="titles">
          <span class="skeleton" style="width: 7rem"></span>
          <span class="skeleton" style="width: min(20rem, 70%); height: 1.75rem; margin-top: 0.5rem"></span>
        </div>
        <div class="panel panel-pad form">
          ${[0, 1, 2].map(() => html`<span class="skeleton" style="height: 2.5rem"></span>`)}
        </div>
      </div>
    `;
  }

  render() {
    if (this.loading && !this.artifactId) return this.renderSkeleton();
    if (!this.artifactId && this.error) {
      return html`
        <div class="page page-narrow">
          <a class="crumb" href="/admin" @click=${(e: Event) => this.back(e)}>
            <sonic-icon library="custom" name="nav-arrow-left" size="sm"></sonic-icon>
            Bibliothèque
          </a>
          <div class="notice" data-tone="danger" role="alert">
            <sonic-icon library="custom" name="warning-triangle" size="sm"></sonic-icon>
            <span class="grow">${this.error}</span>
          </div>
        </div>
      `;
    }

    const dirty = this.dirty();

    return html`
      <div class="page" formDataProvider=${artifactEditFormKey.path}>
        <div class="page-head">
          <div class="titles">
            <a class="crumb" href="/admin" @click=${(e: Event) => this.back(e)}>
              <sonic-icon library="custom" name="nav-arrow-left" size="sm"></sonic-icon>
              Bibliothèque
            </a>
            <h1>${this.heading || this.slug}</h1>
            <p class="slug-line">
              <code>/${this.slug}</code>
              <span class="pill" data-tone=${this.visibility}
                >${VISIBILITY_LABELS[this.visibility]?.label ?? this.visibility}</span
              >
              ${this.updatedAt
                ? html`<span>Modifié le <time datetime=${this.updatedAt}>${fullDate(this.updatedAt)}</time></span>`
                : nothing}
            </p>
          </div>
          <div class="actions">
            <sonic-button
              size="sm"
              variant="outline"
              @click=${() => window.open(`/${this.slug}/`, "_blank", "noopener,noreferrer")}
            >
              <sonic-icon slot="prefix" library="custom" name="open-new-window" size="sm"></sonic-icon>
              Ouvrir
            </sonic-button>
            <sonic-button size="sm" variant="outline" @click=${() => navigate(`/admin/${this.slug}/atelier`)}>
              <sonic-icon slot="prefix" library="custom" name="chat-bubble" size="sm"></sonic-icon>
              Atelier
            </sonic-button>
          </div>
        </div>

        ${this.error
          ? html`<div class="notice" data-tone="danger" role="alert">
              <sonic-icon library="custom" name="warning-triangle" size="sm"></sonic-icon>
              <span class="grow">${this.error}</span>
            </div>`
          : nothing}

        <div class="tabs">
          <sonic-group formDataProvider=${artifactTabKey.path} role="tablist" aria-label="Sections de la fiche">
            ${TABS.map(
              (t) => html`<sonic-button radio name="tab" value=${t.value} size="sm" variant="ghost" role="tab"
                aria-selected=${String(this.tab === t.value)}>
                <sonic-icon slot="prefix" library="custom" name=${t.icon} size="sm"></sonic-icon>
                ${t.label}${t.value === "infos" && dirty ? html`<span class="dot" aria-label="(non enregistré)"></span>` : nothing}
              </sonic-button>`,
            )}
          </sonic-group>
        </div>

        <sonic-states
          dataProvider=${artifactTabKey.path}
          data-path="tab"
          .states=${{
            infos: () => this.renderForm(dirty),
            versions: () => html`<artifact-versions-page slug=${this.slug}></artifact-versions-page>`,
            partage: () => html`<div class="stack">${this.renderEmbed()} ${this.renderStandalone()}</div>`,
          }}
        ></sonic-states>
      </div>
    `;
  }

  private renderForm(dirty: boolean) {
    return html`
          <form class="form" @submit=${(e: Event) => this.save(e)} novalidate>
            <sonic-fieldset>
            <sonic-form-layout>
              <sonic-input name="title" label="Titre" required></sonic-input>
              <sonic-input name="slug" label="Adresse" required><span slot="prefix">/</span></sonic-input>
              <sonic-textarea name="description" label="Description" rows="3"></sonic-textarea>
              <sonic-input name="tags" label="Catégories" placeholder="Jeu, 3D"></sonic-input>
            <div class="vis form-item-container">
              <span class="label" id="vis-label">Visibilité</span>
              <sonic-group role="radiogroup" aria-labelledby="vis-label">
                ${(["public", "link", "private"] as const).map(
                  (k) => html`<sonic-tooltip label=${VISIBILITY_LABELS[k].hint}>
                    <sonic-button radio name="visibility" value=${k} size="sm" variant="outline">
                      <sonic-icon slot="prefix" library="custom" name=${VIS_ICONS[k]} size="sm"></sonic-icon>
                      ${VISIBILITY_LABELS[k].label}
                    </sonic-button>
                  </sonic-tooltip>`,
                )}
              </sonic-group>
            </div>
            <div class="form-actions">
              <sonic-button
                type="primary"
                ?disabled=${!dirty || this.saving}
                ?loading=${this.saving}
                @click=${(e: Event) => this.save(e)}
              >
                ${this.saving ? "Enregistrement…" : "Enregistrer"}
              </sonic-button>
              <sonic-button variant="ghost" @click=${() => navigate("/admin")}>
                ${dirty ? "Abandonner" : "Retour"}
              </sonic-button>
            </div>
            </sonic-form-layout>
            </sonic-fieldset>
          </form>
          <sonic-modal maxWidth="min(100vw, 28rem)" .visible=${this.askSlug} @hidden=${() => (this.askSlug = false)}>
            <sonic-modal-title>Changer l’adresse ?</sonic-modal-title>
            <sonic-modal-content>
              <p>L’ancienne adresse <code>/${this.slug}</code> ne mènera plus à l’artefact : les liens déjà partagés cesseront de fonctionner.</p>
            </sonic-modal-content>
            <sonic-modal-actions>
              <sonic-button variant="ghost" @click=${() => (this.askSlug = false)}>Annuler</sonic-button>
              <sonic-button type="primary" @click=${() => void this.save(null, true)}>Changer l’adresse</sonic-button>
            </sonic-modal-actions>
          </sonic-modal>
    `;
  }

  private back(e: Event) {
    e.preventDefault();
    navigate("/admin");
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-edit-page": ArtifactEditPage;
  }
}
