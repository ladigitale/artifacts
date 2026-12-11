import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/badge";
import "@supersoniks/concorde/checkbox";
import "@supersoniks/concorde/pop";
import "@supersoniks/concorde/menu";
import "@supersoniks/concorde/menu-item";
import "@supersoniks/concorde/divider";
import "@supersoniks/concorde/tooltip";
import "@supersoniks/concorde/input";
import "@supersoniks/concorde/modal";
import "@supersoniks/concorde/modal-title";
import "@supersoniks/concorde/modal-content";
import "@supersoniks/concorde/modal-actions";
import {SonicToast} from "@supersoniks/concorde/toast";
import {css, html, LitElement, nothing} from "lit";
import {customElement, state} from "lit/decorators.js";
import {handle} from "@supersoniks/concorde/decorators";
import {dp, set} from "@supersoniks/concorde/utils";
import {repeat} from "lit/directives/repeat.js";
import {fullDate, hidePop, relativeTime, uiStyles, VISIBILITY_LABELS} from "../styles/ui";
import {
  artifactListFilterKey,
  emptyArtifactListFilter,
  type ArtifactListFilter,
} from "../dp";
import {loadArtifactsAccount} from "../cloud/account";
import {
  artifactSharePath,
  deleteArtifact,
  getAccountRights,
  listMyArtifacts,
  patchArtifact,
  tadaaaLoginUrl,
  type ArtifactSummary,
} from "../cloud/client";
import {explainFetchError, loadApiBaseUrl} from "../cloud/api-base";
import {navigate} from "../navigate";
import "./artifact-filter-bar";
import type {FilterSelectConfig} from "./artifact-filter-bar";

const VISIBILITY_OPTS = [
  {value: "all", label: "Toutes"},
  {value: "public", label: "Public"},
  {value: "link", label: "Lien"},
  {value: "private", label: "Privé"},
] as const;

const SORT_OPTS = [
  {value: "updatedAt", label: "Date de modification"},
  {value: "title", label: "Titre"},
  {value: "slug", label: "Slug"},
  {value: "visibility", label: "Visibilité"},
  {value: "version", label: "Version"},
] as const;

const PERIOD_OPTS = [
  {value: "all", label: "Toutes les dates"},
  {value: "7", label: "7 derniers jours"},
  {value: "30", label: "30 derniers jours"},
  {value: "90", label: "3 derniers mois"},
] as const;

/** Sens naturel à la première demande d'un tri : le plus récent ou le plus haut d'abord. */
const DEFAULT_DIR: Record<string, "asc" | "desc"> = {updatedAt: "desc", version: "desc"};
const VIS_RANK: Record<string, number> = {public: 0, link: 1, private: 2};

/** Filtre ↔ adresse : `?q=&vis=&cat=&periode=&tri=&ordre=`, pour partager ou retrouver une vue. */
const URL_KEYS: [keyof ArtifactListFilter, string][] = [
  ["q", "q"],
  ["visibility", "vis"],
  ["tag", "cat"],
  ["period", "periode"],
  ["sort", "tri"],
  ["dir", "ordre"],
];

function filterFromUrl(): Partial<ArtifactListFilter> {
  const p = new URLSearchParams(location.search);
  const out: Record<string, string> = {};
  for (const [k, u] of URL_KEYS) {
    const v = p.get(u);
    if (v) out[k] = v;
  }
  return out as Partial<ArtifactListFilter>;
}

function writeFilterToUrl(f: ArtifactListFilter): void {
  const empty = emptyArtifactListFilter();
  const p = new URLSearchParams(location.search);
  for (const [k, u] of URL_KEYS) {
    const v = String(f[k] ?? "");
    if (v && v !== String(empty[k])) p.set(u, v);
    else p.delete(u);
  }
  const qs = p.toString();
  const next = location.pathname + (qs ? `?${qs}` : "") + location.hash;
  if (next !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", next);
}

type Confirm = {title: string; text: string; action: string; danger?: boolean; run: () => Promise<void>};

const libraryStyles = css`
  .grow {
    flex: 1;
  }
  .list {
    overflow: hidden;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--ui-fs-sm);
  }
  th {
    padding: var(--ui-2) var(--ui-3);
    border-bottom: 1px solid var(--ui-line);
    color: var(--ui-muted);
    font-size: var(--ui-fs-xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-align: start;
    text-transform: uppercase;
    white-space: nowrap;
  }
  td {
    padding: var(--ui-2) var(--ui-3);
    vertical-align: middle;
  }
  tbody tr {
    border-bottom: 1px solid var(--ui-line);
    transition: background-color 0.12s;
  }
  tbody tr:last-child {
    border-bottom: 0;
  }
  tbody tr:hover {
    background: var(--ui-hover);
  }
  tbody tr[data-selected="true"] {
    background: var(--ui-selected);
  }
  .c-check {
    width: 3rem;
    padding-inline: var(--ui-1) 0;
  }
  .check {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    cursor: pointer;
  }
  .check input {
    width: 1.1rem;
    height: 1.1rem;
    margin: 0;
    cursor: pointer;
  }
  .c-title {
    min-width: 0;
  }
  .title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: var(--ui-fs-md);
    font-weight: 600;
    line-height: 1.35;
    text-decoration: none;
  }
  .title:hover {
    text-decoration: underline;
  }
  .slug {
    display: block;
    overflow: hidden;
    color: var(--ui-muted);
    font-size: var(--ui-fs-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .c-vis,
  .c-ver,
  .c-date {
    display: none;
    white-space: nowrap;
  }
  .c-date {
    color: var(--ui-muted);
  }
  .c-act {
    width: 3rem;
    padding-inline: 0 var(--ui-2);
    text-align: end;
    white-space: nowrap;
  }
  .refresh {
    order: 2;
  }
  .open {
    display: none;
  }
  .more {
    display: inline-block;
  }
  .meta-m {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ui-1) var(--ui-3);
    margin-top: var(--ui-1);
    color: var(--ui-muted);
    font-size: var(--ui-fs-xs);
  }
  /* Mobile : pas d'en-tête de colonnes, une ligne = case · titre · menu. */
  thead {
    display: none;
  }
  .bulk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ui-1) var(--ui-2);
    padding: var(--ui-2) var(--ui-3);
    background: var(--ui-selected);
    border-bottom: 1px solid var(--ui-line);
    font-size: var(--ui-fs-sm);
  }
  .bulk .count {
    font-weight: 600;
    margin-inline-end: var(--ui-2);
  }
  .bulk .short {
    display: none;
  }
  /* Mobile : une seule ligne, actions réduites à leur icône (libellé gardé en aria-label). */
  @media (max-width: 40rem) {
    .bulk {
      flex-wrap: nowrap;
      white-space: nowrap;
    }
    .bulk .lbl,
    .bulk .caret {
      display: none;
    }
    .bulk .short {
      display: inline;
    }
  }
  .count-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ui-2);
  }
  th .sort {
    display: inline-flex;
    align-items: center;
    gap: var(--ui-1);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    cursor: pointer;
  }
  th .sort:hover,
  th[aria-sort] .sort {
    color: var(--sc-base-content);
  }
  .tag {
    margin-inline-start: var(--ui-2);
    vertical-align: 0.1em;
  }
  .menu-head {
    padding: var(--ui-2) var(--ui-3) var(--ui-1);
    color: var(--ui-muted);
    font-size: var(--ui-fs-xs);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .menu-form {
    display: flex;
    gap: var(--ui-2);
    padding: var(--ui-2);
  }
  .menu-form sonic-input {
    flex: 1;
  }
  .sk-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ui-4);
    padding: var(--ui-4);
    border-bottom: 1px solid var(--ui-line);
  }
  .sk-row:last-child {
    border-bottom: 0;
  }
  @media (min-width: 768px) {
    .refresh {
      order: 0;
    }
    thead {
      display: table-header-group;
    }
    .meta-m {
      display: none;
    }
    .c-vis,
    .c-date {
      display: table-cell;
    }
    .c-ver {
      display: table-cell;
    }
    .c-title {
      width: 100%;
    }
    .c-act {
      width: 6.5rem;
    }
    .open {
      display: inline-block;
    }
  }
  @media (min-width: 768px) and (max-width: 959px) {
    .c-ver {
      display: none;
    }
  }
`;

@customElement("artifact-library-page")
export class ArtifactLibraryPage extends LitElement {
  static styles = [uiStyles, libraryStyles];

  @state() filter: ArtifactListFilter = emptyArtifactListFilter();

  /**
   * Le champ de recherche (sonic-input) écrit `q` seul : un abonnement à la racine du DataProvider ne
   * voit pas cette écriture, d'où une écoute par clé (les menus, qui écrivent tout l'objet, passent aussi).
   */
  @handle(artifactListFilterKey.q)
  onQuery(v: string | null | undefined): void {
    this.patchFilter({q: v ?? ""});
  }

  @handle(artifactListFilterKey.visibility)
  onVisibility(v: string | null | undefined): void {
    this.patchFilter({visibility: v || "all"});
  }

  @handle(artifactListFilterKey.tag)
  onTag(v: string | null | undefined): void {
    this.patchFilter({tag: v || "all"});
  }

  @handle(artifactListFilterKey.period)
  onPeriod(v: string | null | undefined): void {
    this.patchFilter({period: v || "all"});
  }

  @handle(artifactListFilterKey.sort)
  onSort(v: string | null | undefined): void {
    this.patchFilter({sort: v || "updatedAt"});
  }

  @handle(artifactListFilterKey.dir)
  onDir(v: string | null | undefined): void {
    this.patchFilter({dir: v === "asc" ? "asc" : "desc"});
  }

  @state() private items: ArtifactSummary[] = [];
  @state() private error = "";
  @state() private loading = true;
  @state() private selected = new Set<string>();
  @state() private busy = false;
  @state() private confirm: Confirm | null = null;
  @state() private newTag = "";

  /** Admin : « Mettre sur l'accueil » dans le menu d'une ligne. */
  @state() private admin = false;

  connectedCallback() {
    super.connectedCallback();
    set(artifactListFilterKey, {...emptyArtifactListFilter(), ...(dp(artifactListFilterKey).get() ?? {}), ...filterFromUrl()});
    void this.refresh();
    if (loadArtifactsAccount()) void getAccountRights().then((r) => (this.admin = r.admin)).catch(() => {});
  }

  private patchFilter(p: Partial<ArtifactListFilter>) {
    this.filter = {...this.filter, ...p};
    writeFilterToUrl(this.filter);
  }

  private setFilter(p: Partial<ArtifactListFilter>) {
    set(artifactListFilterKey, {...emptyArtifactListFilter(), ...this.filter, ...p});
  }

  /** La sélection ne garde que les lignes visibles : une action par lot ne touche jamais une ligne cachée par un filtre. */
  protected willUpdate(changed: Map<string, unknown>): void {
    if ((changed.has("filter") || changed.has("items")) && this.selected.size) {
      const visible = new Set(this.filtered().map((a) => a.id));
      const kept = [...this.selected].filter((id) => visible.has(id));
      if (kept.length !== this.selected.size) this.selected = new Set(kept);
    }
  }

  private async refresh() {
    this.loading = true;
    this.error = "";
    if (!loadArtifactsAccount()) {
      this.items = [];
      this.loading = false;
      return;
    }
    try {
      this.items = await listMyArtifacts();
    } catch (e) {
      this.error = explainFetchError(e, loadApiBaseUrl());
      this.items = [];
    } finally {
      this.loading = false;
    }
  }

  private login() {
    sessionStorage.setItem("artifacts-return-after-login", "/admin");
    location.assign(tadaaaLoginUrl(`${location.origin}/cloud`));
  }

  /** Catégories présentes dans la bibliothèque, par fréquence. */
  private allTags(): string[] {
    const n = new Map<string, number>();
    for (const a of this.items) for (const t of a.tags ?? []) n.set(t.name, (n.get(t.name) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr")).map(([k]) => k);
  }

  private filtered(): ArtifactSummary[] {
    const f = this.filter ?? emptyArtifactListFilter();
    const q = (f.q ?? "").trim().toLowerCase();
    let rows = [...this.items];
    if (f.visibility && f.visibility !== "all") rows = rows.filter((a) => a.visibility === f.visibility);
    if (f.tag && f.tag !== "all") rows = rows.filter((a) => (a.tags ?? []).some((t) => t.name === f.tag));
    if (f.period && f.period !== "all") {
      const since = Date.now() - Number(f.period) * 86_400_000;
      rows = rows.filter((a) => new Date(a.updatedAt).getTime() >= since);
    }
    if (q) {
      rows = rows.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.slug.toLowerCase().includes(q) ||
          (a.description ?? "").toLowerCase().includes(q) ||
          (a.tags ?? []).some((t) => t.name.toLowerCase().includes(q)),
      );
    }
    const sign = f.dir === "asc" ? 1 : -1;
    const cmp: Record<string, (a: ArtifactSummary, b: ArtifactSummary) => number> = {
      title: (a, b) => a.title.localeCompare(b.title, "fr"),
      slug: (a, b) => a.slug.localeCompare(b.slug, "fr"),
      visibility: (a, b) => (VIS_RANK[a.visibility] ?? 9) - (VIS_RANK[b.visibility] ?? 9),
      version: (a, b) => (a.currentVersion ?? 0) - (b.currentVersion ?? 0),
      updatedAt: (a, b) => (a.updatedAt || "").localeCompare(b.updatedAt || ""),
    };
    const by = cmp[f.sort] ?? cmp.updatedAt;
    rows.sort((a, b) => sign * by(a, b) || a.title.localeCompare(b.title, "fr"));
    return rows;
  }

  private sortBy(key: string) {
    const same = this.filter.sort === key;
    const dir = same ? (this.filter.dir === "asc" ? "desc" : "asc") : (DEFAULT_DIR[key] ?? "asc");
    this.setFilter({sort: key, dir});
  }

  private th(cls: string, key: string, label: string) {
    const on = this.filter.sort === key;
    const sort = on ? (this.filter.dir === "asc" ? "ascending" : "descending") : nothing;
    return html`<th class=${cls} aria-sort=${sort}>
      <button type="button" class="sort" @click=${() => this.sortBy(key)}>
        ${label}
        ${on
          ? html`<sonic-icon library="custom" name=${this.filter.dir === "asc" ? "nav-arrow-up" : "nav-arrow-down"} size="xs"></sonic-icon>`
          : nothing}
      </button>
    </th>`;
  }

  private openArtifact(a: ArtifactSummary) {
    window.open(artifactSharePath(a), "_blank", "noopener,noreferrer");
  }

  private async copyLink(a: ArtifactSummary) {
    const url = new URL(artifactSharePath(a), location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      SonicToast.add({text: "Lien copié dans le presse-papiers", status: "success"});
    } catch {
      SonicToast.add({text: `Copie impossible. Lien : ${url}`, status: "warning", ghost: true});
    }
  }

  private menuIcon(name: string) {
    return html`<sonic-icon slot="prefix" library="custom" name=${name} size="sm"></sonic-icon>`;
  }

  private renderActions(a: ArtifactSummary) {
    return html`
      <sonic-button
        class="open"
        type="default"
        shape="circle"
        size="sm"
        variant="ghost"
        title="Ouvrir l’artefact"
        data-aria-label=${`Ouvrir ${a.title}`}
        @click=${() => this.openArtifact(a)}
      >
        <sonic-icon library="custom" name="open-new-window" size="md"></sonic-icon>
      </sonic-button>
      <sonic-pop class="more" placement="bottom-end" shadow="sm">
        <sonic-tooltip label="Actions" placement="left">
          <sonic-button
            type="default"
            shape="circle"
            size="sm"
            variant="ghost"
            ?disabled=${this.busy}
            data-aria-label=${`Actions pour ${a.title}`}
          >
            <sonic-icon library="custom" name="more-vert" size="lg"></sonic-icon>
          </sonic-button>
        </sonic-tooltip>
        <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="13rem">
          <sonic-menu-item @click=${(e: Event) => { hidePop(e); this.openArtifact(a); }}>
            ${this.menuIcon("open-new-window")} Ouvrir l’artefact
          </sonic-menu-item>
          <sonic-menu-item @click=${(e: Event) => { hidePop(e); void this.copyLink(a); }}>
            ${this.menuIcon("copy")} Copier le lien
          </sonic-menu-item>
          <sonic-menu-item @click=${(e: Event) => { hidePop(e); navigate(`/admin/${a.slug}/edit`); }}>
            ${this.menuIcon("edit-pencil")} Modifier
          </sonic-menu-item>
          <sonic-menu-item @click=${(e: Event) => { hidePop(e); navigate(`/admin/${a.slug}/atelier`); }}>
            ${this.menuIcon("chat-bubble")} Modifier avec l’atelier
          </sonic-menu-item>
          <sonic-menu-item @click=${(e: Event) => { hidePop(e); navigate(`/admin/${a.slug}/versions`); }}>
            ${this.menuIcon("clock")} Historique des versions
          </sonic-menu-item>
          ${this.admin
            ? html`<sonic-menu-item @click=${(e: Event) => { hidePop(e); navigate(`/admin/vitrine?ajouter=${encodeURIComponent(a.slug)}`); }}>
                ${this.menuIcon("star")} Mettre sur l’accueil
              </sonic-menu-item>`
            : nothing}
          <sonic-divider size="xs"></sonic-divider>
          <sonic-menu-item
            type="danger"
            ?disabled=${this.busy}
            @click=${(e: Event) => { hidePop(e); this.askDelete([a]); }}
          >
            ${this.menuIcon("trash")} Supprimer
          </sonic-menu-item>
        </sonic-menu>
      </sonic-pop>
    `;
  }

  private toggle(id: string, on: boolean) {
    const next = new Set(this.selected);
    if (on) next.add(id);
    else next.delete(id);
    this.selected = next;
  }

  private toggleAll(rows: ArtifactSummary[], on: boolean) {
    this.selected = on ? new Set(rows.map((r) => r.id)) : new Set();
  }

  private plural(n: number): string {
    return n === 1 ? "1 artefact" : `${n} artefacts`;
  }

  /** Applique une opération à chaque artefact, puis résume (toast) et relit la liste. */
  private async runBulk(rows: ArtifactSummary[], op: (a: ArtifactSummary) => Promise<unknown>, done: string) {
    this.busy = true;
    const results = await Promise.allSettled(rows.map(op));
    const failed = results.filter((r) => r.status === "rejected").length;
    this.busy = false;
    if (failed) {
      SonicToast.add({text: `${rows.length - failed} sur ${rows.length} : ${done}. ${failed} en échec.`, status: "error"});
    } else {
      SonicToast.add({text: `${this.plural(rows.length)} : ${done}.`, status: "success"});
    }
    await this.refresh();
  }

  private askDelete(rows: ArtifactSummary[]) {
    if (!rows.length) return;
    this.confirm = {
      title: rows.length === 1 ? `Supprimer « ${rows[0].title} » ?` : `Supprimer ${this.plural(rows.length)} ?`,
      text: "Leurs données et leurs versions sont supprimées avec eux. Les liens déjà partagés ne mèneront plus nulle part.",
      action: "Supprimer",
      danger: true,
      run: async () => {
        await this.runBulk(rows, (a) => deleteArtifact(a.id), "supprimé(s)");
        this.selected = new Set();
      },
    };
  }

  private setVisibility(rows: ArtifactSummary[], visibility: string) {
    const todo = rows.filter((a) => a.visibility !== visibility);
    const label = VISIBILITY_LABELS[visibility]?.label.toLowerCase() ?? visibility;
    if (!todo.length) {
      SonicToast.add({text: `Déjà en ${label}.`, status: "info"});
      return;
    }
    const run = () => this.runBulk(todo, (a) => patchArtifact(a.id, {visibility}), `passé(s) en ${label}`);
    if (visibility === "public") {
      this.confirm = {
        title: `Rendre public ${todo.length === 1 ? `« ${todo[0].title} »` : this.plural(todo.length)} ?`,
        text: "Toute personne qui a l’adresse pourra l’ouvrir, et la page pourra être trouvée.",
        action: "Rendre public",
        run,
      };
      return;
    }
    void run();
  }

  private editTags(rows: ArtifactSummary[], name: string, add: boolean) {
    const tag = name.trim();
    if (!tag) return;
    const todo = rows.filter((a) => (a.tags ?? []).some((t) => t.name === tag) !== add);
    if (!todo.length) {
      SonicToast.add({text: add ? `Toutes ont déjà « ${tag} ».` : `Aucune n’a « ${tag} ».`, status: "info"});
      return;
    }
    void this.runBulk(
      todo,
      (a) => {
        const names = (a.tags ?? []).map((t) => t.name).filter((n) => n !== tag);
        return patchArtifact(a.id, {tags: add ? [...names, tag] : names});
      },
      add ? `catégorie « ${tag} » ajoutée` : `catégorie « ${tag} » retirée`,
    );
    this.newTag = "";
  }

  private selects(): FilterSelectConfig[] {
    const f = this.filter ?? emptyArtifactListFilter();
    const label = <T extends {value: string; label: string}>(opts: readonly T[], v: string, dflt: string) =>
      opts.find((o) => o.value === v)?.label ?? dflt;
    const tags = this.allTags();
    const out: FilterSelectConfig[] = [
      {
        name: "visibility",
        label: "Visibilité",
        triggerLabel: f.visibility !== "all" ? label(VISIBILITY_OPTS, f.visibility, "Visibilité") : "Visibilité",
        icon: "eye",
        options: [...VISIBILITY_OPTS],
        value: f.visibility,
        defaultValue: "all",
      },
    ];
    if (tags.length) {
      out.push({
        name: "tag",
        label: "Catégorie",
        triggerLabel: f.tag !== "all" ? f.tag : "Catégorie",
        icon: "label",
        options: [{value: "all", label: "Toutes"}, ...tags.map((t) => ({value: t, label: t}))],
        value: f.tag,
        defaultValue: "all",
      });
    }
    out.push(
      {
        name: "period",
        label: "Modifié",
        triggerLabel: f.period !== "all" ? label(PERIOD_OPTS, f.period, "Date") : "Date",
        icon: "calendar",
        options: [...PERIOD_OPTS],
        value: f.period,
        defaultValue: "all",
      },
      {
        name: "sort",
        sort: true,
        label: "Trier par",
        triggerLabel: label(SORT_OPTS, f.sort, "Tri"),
        icon: f.dir === "asc" ? "sort-up" : "sort-down",
        options: [...SORT_OPTS],
        value: f.sort,
        // Un tri n'est pas un filtre : jamais affiché comme actif.
        defaultValue: f.sort,
      },
    );
    return out;
  }

  private onSelect = (e: Event) => {
    const {name, value} = (e as CustomEvent<{name: string; value: string}>).detail;
    if (name === "sort") {
      this.setFilter({sort: value, dir: value === this.filter.sort ? this.filter.dir : (DEFAULT_DIR[value] ?? "asc")});
      return;
    }
    this.setFilter({[name]: value} as Partial<ArtifactListFilter>);
  };

  private hasFilters(): boolean {
    const f = this.filter;
    return !!(f.q?.trim() || f.visibility !== "all" || f.tag !== "all" || f.period !== "all");
  }

  private resetFilters() {
    set(artifactListFilterKey, {...emptyArtifactListFilter(), sort: this.filter.sort, dir: this.filter.dir});
  }

  private pill(visibility: string) {
    const v = VISIBILITY_LABELS[visibility];
    return html`<span class="pill" data-tone=${visibility} title=${v?.hint ?? ""}>${v?.label ?? visibility}</span>`;
  }

  private renderSkeleton() {
    return html`
      <div class="panel" aria-hidden="true">
        ${[0, 1, 2, 3].map(
          () => html`<div class="sk-row">
            <span class="skeleton" style="width: min(22rem, 60%)"></span>
            <span class="skeleton" style="width: 4rem"></span>
          </div>`,
        )}
      </div>
    `;
  }

  private renderEmpty(hasItems: boolean) {
    if (hasItems) {
      return html`
        <div class="panel empty">
          <h2>Aucun artefact ne correspond</h2>
          <p>Essayez un autre mot, ou retirez les filtres pour revoir toute la bibliothèque.</p>
          <sonic-button type="default" size="sm" variant="outline" @click=${() => this.resetFilters()}>
            Effacer les filtres
          </sonic-button>
        </div>
      `;
    }
    return html`
      <div class="panel empty">
        <h2>Aucun artefact pour l’instant</h2>
        <p>
          Branchez votre assistant (Claude, Claude Code, Cursor) et demandez-lui de publier un
          artefact : le parcours guidé vous y amène en trois étapes. L’atelier fait la même chose dans
          le navigateur, avec votre propre clé de modèle.
        </p>
        <div class="empty-actions">
          <sonic-button type="primary" data-empty-start @click=${() => navigate("/demarrer")}>
            Démarrer en trois étapes
          </sonic-button>
          <sonic-button type="default" variant="outline" @click=${() => navigate("/admin/atelier")}>
            <sonic-icon slot="prefix" library="custom" name="chat-bubble" size="sm"></sonic-icon>
            Créer avec l’atelier
          </sonic-button>
        </div>
      </div>
    `;
  }

  private renderBulk(rows: ArtifactSummary[]) {
    const sel = rows.filter((a) => this.selected.has(a.id));
    if (!sel.length) return nothing;
    const allOn = sel.length === rows.length;
    const tags = this.allTags();
    return html`
      <div class="bulk" role="region" aria-label="Actions sur la sélection">
        <sonic-button size="sm" variant="ghost" shape="circle" icon aria-label="Désélectionner" @click=${() => this.toggleAll(rows, false)}>
          <sonic-icon library="custom" name="xmark" size="sm"></sonic-icon>
        </sonic-button>
        <span class="count num" aria-live="polite">${sel.length}<span class="lbl"> sélectionné${sel.length > 1 ? "s" : ""}</span></span>
        ${allOn
          ? nothing
          : html`<sonic-button size="xs" variant="link" @click=${() => this.toggleAll(rows, true)}
              ><span class="lbl">Sélectionner les ${rows.length} résultats</span><span class="short">Tout (${rows.length})</span></sonic-button
            >`}
        <span class="grow"></span>
        <sonic-pop placement="bottom-end" shadow="sm">
          <sonic-button size="sm" variant="outline" ?disabled=${this.busy} aria-label="Visibilité de la sélection">
            <sonic-icon slot="prefix" library="custom" name="eye" size="sm"></sonic-icon>
            <span class="lbl">Visibilité</span>
            <sonic-icon class="caret" slot="suffix" library="custom" name="nav-arrow-down" size="xs"></sonic-icon>
          </sonic-button>
          <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="13rem">
            ${(["public", "link", "private"] as const).map(
              (v) => html`<sonic-menu-item @click=${(e: Event) => { hidePop(e); this.setVisibility(sel, v); }}>
                ${VISIBILITY_LABELS[v].label}
              </sonic-menu-item>`,
            )}
          </sonic-menu>
        </sonic-pop>
        <sonic-pop placement="bottom-end" shadow="sm">
          <sonic-button size="sm" variant="outline" ?disabled=${this.busy} aria-label="Catégories de la sélection">
            <sonic-icon slot="prefix" library="custom" name="label" size="sm"></sonic-icon>
            <span class="lbl">Catégories</span>
            <sonic-icon class="caret" slot="suffix" library="custom" name="nav-arrow-down" size="xs"></sonic-icon>
          </sonic-button>
          <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="16rem">
            <form
              class="menu-form"
              @submit=${(e: Event) => {
                e.preventDefault();
                hidePop(e);
                this.editTags(sel, this.newTag, true);
              }}
            >
              <sonic-input
                size="sm"
                placeholder="Nouvelle catégorie"
                .value=${this.newTag}
                @input=${(e: Event) => (this.newTag = (e.target as HTMLInputElement).value ?? "")}
              ></sonic-input>
              <sonic-button size="sm" type="primary" ?disabled=${!this.newTag.trim()} @click=${(e: Event) => { hidePop(e); this.editTags(sel, this.newTag, true); }}
                >Ajouter</sonic-button
              >
            </form>
            ${tags.length
              ? html`<span class="menu-head">Ajouter</span>
                  ${tags.map(
                    (t) => html`<sonic-menu-item @click=${(e: Event) => { hidePop(e); this.editTags(sel, t, true); }}>
                      ${this.menuIcon("plus")} ${t}
                    </sonic-menu-item>`,
                  )}
                  <span class="menu-head">Retirer</span>
                  ${tags
                    .filter((t) => sel.some((a) => (a.tags ?? []).some((x) => x.name === t)))
                    .map(
                      (t) => html`<sonic-menu-item @click=${(e: Event) => { hidePop(e); this.editTags(sel, t, false); }}>
                        ${this.menuIcon("minus")} ${t}
                      </sonic-menu-item>`,
                    )}`
              : nothing}
          </sonic-menu>
        </sonic-pop>
        <sonic-button size="sm" variant="outline" type="danger" ?disabled=${this.busy} aria-label="Supprimer la sélection" @click=${() => this.askDelete(sel)}>
          <sonic-icon slot="prefix" library="custom" name="trash" size="sm"></sonic-icon>
          <span class="lbl">Supprimer</span>
        </sonic-button>
      </div>
    `;
  }

  private renderConfirm() {
    const c = this.confirm;
    return html`<sonic-modal maxWidth="min(100vw, 30rem)" .visible=${!!c} @hidden=${() => (this.confirm = null)}>
      <sonic-modal-title>${c?.title ?? ""}</sonic-modal-title>
      <sonic-modal-content><p>${c?.text ?? ""}</p></sonic-modal-content>
      <sonic-modal-actions>
        <sonic-button variant="ghost" @click=${() => (this.confirm = null)}>Annuler</sonic-button>
        <sonic-button
          type=${c?.danger ? "danger" : "primary"}
          ?loading=${this.busy}
          @click=${async () => {
            const run = c?.run;
            this.confirm = null;
            await run?.();
          }}
          >${c?.action ?? "Confirmer"}</sonic-button
        >
      </sonic-modal-actions>
    </sonic-modal>`;
  }

  private renderRow(a: ArtifactSummary) {
    const on = this.selected.has(a.id);
    const tag = a.tags?.[0]?.name;
    return html`
      <tr data-selected=${on ? "true" : "false"}>
        <td class="c-check">
          <label class="check">
            <input
              type="checkbox"
              .checked=${on}
              @change=${(e: Event) => this.toggle(a.id, (e.target as HTMLInputElement).checked)}
              aria-label=${`Sélectionner ${a.title}`}
            />
          </label>
        </td>
        <td class="c-title">
          <a
            class="title"
            href=${`/admin/${a.slug}/edit`}
            @click=${(e: Event) => {
              e.preventDefault();
              navigate(`/admin/${a.slug}/edit`);
            }}
            >${a.title}${tag ? html`<sonic-badge class="tag" size="xs" variant="outline">${tag}</sonic-badge>` : nothing}</a
          >
          <code class="slug">${a.slug}</code>
          <span class="meta-m">
            ${this.pill(a.visibility)}
            <span class="num">v${a.currentVersion}</span>
            <time datetime=${a.updatedAt} title=${fullDate(a.updatedAt)}>${relativeTime(a.updatedAt)}</time>
          </span>
        </td>
        <td class="c-vis">${this.pill(a.visibility)}</td>
        <td class="c-ver num">v${a.currentVersion}</td>
        <td class="c-date">
          <time datetime=${a.updatedAt} title=${fullDate(a.updatedAt)}>${relativeTime(a.updatedAt)}</time>
        </td>
        <td class="c-act">${this.renderActions(a)}</td>
      </tr>
    `;
  }

  render() {
    const account = loadArtifactsAccount();
    if (!account) {
      return html`
        <div class="page page-narrow">
          <h1>Bibliothèque</h1>
          <div class="panel empty">
            <h2>Connectez-vous pour gérer vos artefacts</h2>
            <p>Votre bibliothèque est liée à votre compte Tadaaa.</p>
            <sonic-button type="primary" @click=${() => this.login()}>
              <sonic-icon slot="prefix" library="custom" name="log-in" size="sm"></sonic-icon>
              Se connecter avec Tadaaa
            </sonic-button>
          </div>
        </div>
      `;
    }

    const rows = this.filtered();
    const allOn = rows.length > 0 && rows.every((r) => this.selected.has(r.id));
    const count = this.loading
      ? "Chargement…"
      : rows.length === this.items.length
        ? this.plural(rows.length)
        : `${rows.length} sur ${this.plural(this.items.length)}`;

    return html`
      <div class="page" formDataProvider=${artifactListFilterKey.path} dataFilterProvider=${artifactListFilterKey.path}>
        <div class="page-head">
          <div class="titles">
            <h1>Bibliothèque</h1>
            <p class="sub count-line" aria-live="polite">
              ${count}
              ${this.hasFilters()
                ? html`<sonic-button size="xs" variant="link" @click=${() => this.resetFilters()}>Effacer les filtres</sonic-button>`
                : nothing}
            </p>
          </div>
          <div class="actions">
            <sonic-button
              class="refresh"
              type="default"
              variant="ghost"
              size="sm"
              ?disabled=${this.loading}
              title="Actualiser"
              data-aria-label="Actualiser la liste"
              @click=${() => this.refresh()}
            >
              <sonic-icon library="custom" name="refresh" size="sm"></sonic-icon>
            </sonic-button>
            <sonic-button type="primary" @click=${() => navigate("/admin/atelier")}>
              <sonic-icon slot="prefix" library="custom" name="chat-bubble" size="sm"></sonic-icon>
              Créer avec l’atelier
            </sonic-button>
          </div>
        </div>

        ${this.items.length || this.loading
          ? html`<artifact-filter-bar
                searchPlaceholder="Titre, slug, description ou catégorie…"
                .selects=${this.selects()}
                @select-change=${this.onSelect}
              ></artifact-filter-bar>`
          : nothing}
        ${this.error
          ? html`<div class="notice" data-tone="danger" role="alert">
              <sonic-icon library="custom" name="warning-triangle" size="sm"></sonic-icon>
              <span class="grow">${this.error}</span>
              <sonic-button size="xs" variant="outline" @click=${() => this.refresh()}>Réessayer</sonic-button>
            </div>`
          : nothing}
        ${this.loading
          ? this.renderSkeleton()
          : rows.length === 0 && !this.error
            ? this.renderEmpty(this.items.length > 0)
            : rows.length === 0
              ? nothing
              : html`
                  <div class="panel list">
                    ${this.renderBulk(rows)}
                    <table>
                      <thead>
                        <tr>
                          <th class="c-check">
                            <label class="check">
                              <input
                                type="checkbox"
                                .checked=${allOn}
                                .indeterminate=${!allOn && this.selected.size > 0}
                                @change=${(e: Event) => this.toggleAll(rows, (e.target as HTMLInputElement).checked)}
                                aria-label="Tout sélectionner"
                              />
                            </label>
                          </th>
                          ${this.th("c-title", "title", "Titre")} ${this.th("c-vis", "visibility", "Visibilité")}
                          ${this.th("c-ver", "version", "Version")} ${this.th("c-date", "updatedAt", "Modifié")}
                          <th class="c-act"><span class="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        ${repeat(rows, (a) => a.id, (a) => this.renderRow(a))}
                      </tbody>
                    </table>
                  </div>
                `}
        ${this.renderConfirm()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-library-page": ArtifactLibraryPage;
  }
}
