import "@supersoniks/concorde/button";
import "@supersoniks/concorde/icon";
import "@supersoniks/concorde/menu";
import "@supersoniks/concorde/pop";
import "@supersoniks/concorde/tooltip";
import {css, html, LitElement, nothing} from "lit";
import {customElement, state} from "lit/decorators.js";
import {clearArtifactsAccount, loadArtifactsAccount} from "../cloud/account";
import {getAccountRights} from "../cloud/client";
import {navigate} from "../navigate";
import {hidePop, uiStyles} from "../styles/ui";
import "./artifact-logo";
import "./artifact-theme-switcher";

type NavId = "library" | "atelier" | "resources" | "showcase" | "moderation" | "account";

type NavItem = {id: NavId; href: string; label: string; icon: string};

/** Section active, déduite de l'URL. */
export function sectionOf(path: string): NavId | null {
  if (path.startsWith("/cloud")) return "account";
  if (path === "/admin/atelier" || /^\/admin\/[^/]+\/atelier\/?$/.test(path)) return "atelier";
  if (path === "/admin/ressources") return "resources";
  if (path === "/admin/vitrine") return "showcase";
  if (path === "/admin/moderation") return "moderation";
  if (path === "/admin" || path.startsWith("/admin/")) return "library";
  return null;
}

const MAIN: NavItem[] = [
  {id: "library", href: "/admin", label: "Bibliothèque", icon: "book-stack"},
  {id: "atelier", href: "/admin/atelier", label: "Atelier", icon: "chat-bubble"},
  {id: "resources", href: "/admin/ressources", label: "Ressources", icon: "puzzle"},
];
const SHOWCASE: NavItem = {id: "showcase", href: "/admin/vitrine", label: "Vitrine de l’accueil", icon: "star"};
const MODERATION: NavItem = {id: "moderation", href: "/admin/moderation", label: "Modération", icon: "shield-check"};

const COLLAPSED_KEY = "artifacts-nav-collapsed";

/** Choix gardé : true / false, ou null tant que la personne n'a rien choisi. */
function storedCollapsed(): boolean | null {
  try {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem(COLLAPSED_KEY) : null;
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}

/** Sans choix gardé : repliée sur un écran étroit (tablette), déployée au-delà. */
const NARROW = typeof matchMedia !== "undefined" ? matchMedia("(max-width: 1023px)") : null;

/**
 * Coque des pages connectées : barre latérale gauche.
 *
 * Bureau (≥ 768 px) : barre déployée (icône + libellé) ou repliée (icônes + infobulle), choix gardé
 * dans le navigateur ; sans choix, repliée sous 1024 px. L'atelier, plein cadre, replie la barre tant qu'on ne la rouvre pas.
 * Mobile : barre haute (menu · logo · thème) et la même barre latérale en tiroir.
 * Sections : Bibliothèque, Atelier, Ressources ; groupe Administration (Vitrine, Modération) selon
 * les droits ; thème et compte en pied de barre.
 */
@customElement("artifact-shell")
export class ArtifactShell extends LitElement {
  static styles = [
    uiStyles,
    css`
      :host {
        display: block;
        height: 100%;
        min-height: 0;
        --side-w: 15rem;
        --side-w-collapsed: 3.75rem;
      }
      .app {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        background: var(--sc-base-50);
      }

      /* ───── Barre haute (mobile) ───── */
      .topbar {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--ui-2);
        min-height: 3.5rem;
        padding: 0 var(--ui-2);
        background: var(--sc-base);
        border-bottom: 1px solid var(--ui-line);
      }
      .topbar .spacer {
        flex: 1;
      }

      /* ───── Barre latérale ───── */
      .side {
        position: fixed;
        inset: 0 auto 0 0;
        z-index: 20;
        width: min(var(--side-w), 85vw);
        display: flex;
        flex-direction: column;
        gap: var(--ui-4);
        padding: var(--ui-3) var(--ui-2);
        background: var(--sc-base);
        border-right: 1px solid var(--ui-line);
        transform: translateX(-100%);
        visibility: hidden;
        transition:
          transform 0.2s var(--ui-ease),
          visibility 0.2s,
          width 0.2s var(--ui-ease);
        overflow: hidden auto;
        scrollbar-width: thin;
      }
      .app[data-drawer] .side {
        transform: none;
        visibility: visible;
        box-shadow: var(--ui-shadow-pop);
      }
      .scrim {
        position: fixed;
        inset: 0;
        z-index: 19;
        background: color-mix(in srgb, var(--sc-base-content) 30%, transparent);
      }
      .side-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--ui-2);
        min-height: 2.5rem;
        padding-inline-start: var(--ui-2);
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .group-label {
        padding: 0 var(--ui-3) var(--ui-1);
        color: var(--ui-muted);
        font-size: var(--ui-fs-xs);
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        white-space: nowrap;
      }
      .group sonic-tooltip {
        display: block;
      }
      .item .lbl {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .side-foot {
        margin-top: auto;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding-top: var(--ui-3);
        border-top: 1px solid var(--ui-line);
      }
      .avatar {
        flex: none;
        display: inline-grid;
        place-items: center;
        width: 1.5rem;
        height: 1.5rem;
        border-radius: 50%;
        background: var(--sc-primary);
        color: var(--sc-primary-content);
        font-family: var(--sc-font-family-headings, inherit);
        font-size: var(--ui-fs-xs);
        font-weight: 700;
        text-transform: uppercase;
      }
      .who {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--ui-2) var(--ui-3);
        font-size: var(--ui-fs-sm);
      }
      .who small {
        color: var(--ui-muted);
      }
      .who strong {
        overflow-wrap: anywhere;
      }

      /* ───── Contenu ───── */
      .body {
        flex: 1;
        min-height: 0;
        display: flex;
      }
      main {
        flex: 1;
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
        scrollbar-width: thin;
      }
      .content {
        width: 100%;
        max-width: var(--artifacts-content-max-width, 72rem);
        margin: 0 auto;
        padding: var(--ui-6) var(--ui-4) var(--ui-12);
      }
      /* Atelier : plein cadre, la page défile elle-même. */
      main[data-bleed] {
        overflow-y: hidden;
      }
      main[data-bleed] .content {
        max-width: none;
        height: 100%;
        padding: 0;
      }

      @media (min-width: 768px) {
        .app {
          flex-direction: row;
        }
        .topbar,
        .scrim,
        .close {
          display: none;
        }
        .side {
          position: sticky;
          top: 0;
          flex: none;
          height: 100%;
          width: var(--side-w);
          transform: none;
          visibility: visible;
          box-shadow: none;
          /* Pas de débordement masqué : infobulles et menus (sonic-pop) se placent dans la fenêtre. */
          overflow: visible;
        }
        .app[data-collapsed] .side {
          width: var(--side-w-collapsed);
        }
        .app[data-collapsed] .side-head {
          flex-direction: column;
          padding-inline-start: 0;
        }
        .app[data-collapsed] .lbl,
        .app[data-collapsed] .group-label,
        .app[data-collapsed] .wordmark-only {
          display: none;
        }
        .app[data-collapsed] .group-label-rule {
          display: block;
        }
        .content {
          padding: var(--ui-8) var(--ui-6) var(--ui-12);
        }
        main[data-bleed] .content {
          padding: 0;
        }
      }
      .group-label-rule {
        display: none;
        height: 1px;
        margin: var(--ui-1) var(--ui-2);
        background: var(--ui-line);
      }

      @media print {
        .topbar,
        .side,
        .scrim {
          display: none !important;
        }
        .app,
        .body,
        main {
          height: auto !important;
          overflow: visible !important;
        }
        .content {
          max-width: none !important;
          padding: 0 !important;
        }
      }
    `,
  ];

  @state() private path = typeof location !== "undefined" ? location.pathname : "/admin";
  /** Lien « Modération » : compte super admin seulement (vérifié auprès de Tadaaa). */
  @state() private superAdmin = false;
  /** Lien « Vitrine de l'accueil » : compte admin (ROLE_ADMIN), super admin compris. */
  @state() private admin = false;
  /** Choix gardé de l'utilisateur (bureau), null = selon la largeur. */
  @state() private collapsed = storedCollapsed();
  @state() private narrow = NARROW?.matches ?? false;
  /** Atelier : barre repliée tant qu'on ne la rouvre pas pendant la visite. */
  @state() private atelierOpen = false;
  /** Tiroir ouvert (mobile). */
  @state() private drawer = false;

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("popstate", this.sync);
    window.addEventListener("keydown", this.onKey);
    NARROW?.addEventListener("change", this.onNarrow);
    if (loadArtifactsAccount()) {
      void getAccountRights().then((r) => {
        this.superAdmin = r.superAdmin;
        this.admin = r.admin;
      });
    }
  }

  protected firstUpdated(): void {
    // Rendu serveur de la page (`data-ssr="app"`, main.ts) : le cadre est là, il peut laisser la place.
    window.dispatchEvent(new Event("app-ready"));
  }

  disconnectedCallback() {
    window.removeEventListener("popstate", this.sync);
    window.removeEventListener("keydown", this.onKey);
    NARROW?.removeEventListener("change", this.onNarrow);
    super.disconnectedCallback();
  }

  private sync = () => {
    this.path = location.pathname;
    this.drawer = false;
  };

  private onNarrow = (e: MediaQueryListEvent) => {
    this.narrow = e.matches;
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.drawer) this.drawer = false;
  };

  private isCollapsed(): boolean {
    return sectionOf(this.path) === "atelier" ? !this.atelierOpen : (this.collapsed ?? this.narrow);
  }

  private toggleCollapsed() {
    if (sectionOf(this.path) === "atelier") {
      this.atelierOpen = !this.atelierOpen;
      return;
    }
    this.collapsed = !this.isCollapsed();
    try {
      localStorage.setItem(COLLAPSED_KEY, this.collapsed ? "1" : "0");
    } catch {
      /* navigation privée : le choix vaut pour la visite */
    }
  }

  private go(path: string, e: Event) {
    // Clic modifié (nouvel onglet) : on laisse le navigateur faire.
    const m = e as MouseEvent;
    if (m.metaKey || m.ctrlKey || m.shiftKey || m.button) return;
    e.preventDefault();
    navigate(path);
    this.path = location.pathname;
    this.drawer = false;
  }

  private logout() {
    clearArtifactsAccount();
    navigate("/");
  }

  private item(item: NavItem, current: NavId | null, collapsed: boolean) {
    const on = item.id === current;
    return html`
      <sonic-tooltip label=${item.label} placement="right" ?disabled=${!collapsed}>
        <sonic-menu-item
          class="item"
          href=${item.href}
          size="sm"
          align=${collapsed ? "center" : "left"}
          autoActive="disabled"
          ?active=${on}
          aria-current=${on ? "page" : nothing}
          data-aria-label=${collapsed ? item.label : nothing}
          @click=${(e: Event) => this.go(item.href, e)}
        >
          <sonic-icon slot="prefix" library="custom" name=${item.icon} size="md"></sonic-icon>
          <span class="lbl">${item.label}</span>
        </sonic-menu-item>
      </sonic-tooltip>
    `;
  }

  private renderAccount(current: NavId | null, collapsed: boolean) {
    const account = loadArtifactsAccount();
    if (!account) {
      return this.item({id: "account", href: "/cloud", label: "Se connecter", icon: "log-in"}, current, collapsed);
    }
    const email = account.user?.email ?? "Compte";
    return html`
      <sonic-pop placement="top-start" shadow="sm">
        <sonic-tooltip label=${email} placement="right" ?disabled=${!collapsed}>
          <sonic-menu-item
            class="item"
            size="sm"
            align=${collapsed ? "center" : "left"}
            ?active=${current === "account"}
            data-aria-label=${`Menu du compte, ${email}`}
          >
            <span slot="prefix" class="avatar" aria-hidden="true">${email.slice(0, 1)}</span>
            <span class="lbl">${email}</span>
          </sonic-menu-item>
        </sonic-tooltip>
        <sonic-menu slot="content" direction="column" align="left" size="sm" minWidth="15rem">
          <div class="who">
            <small>Connecté avec Tadaaa</small>
            <strong>${email}</strong>
          </div>
          <sonic-menu-item
            href="/cloud"
            autoActive="disabled"
            @click=${(e: Event) => {
              hidePop(e);
              this.go("/cloud", e);
            }}
          >
            <sonic-icon slot="prefix" library="custom" name="user" size="sm"></sonic-icon>
            Compte
          </sonic-menu-item>
          <sonic-menu-item @click=${() => this.logout()}>
            <sonic-icon slot="prefix" library="custom" name="log-out" size="sm"></sonic-icon>
            Déconnexion
          </sonic-menu-item>
        </sonic-menu>
      </sonic-pop>
    `;
  }

  render() {
    const current = sectionOf(this.path);
    const bleed = current === "atelier";
    // Le tiroir mobile montre toujours les libellés.
    const collapsed = this.isCollapsed() && !this.drawer;
    const adminItems = [this.admin ? SHOWCASE : null, this.superAdmin ? MODERATION : null].filter(
      (i): i is NavItem => !!i,
    );
    return html`
      <div class="app" ?data-collapsed=${collapsed} ?data-drawer=${this.drawer}>
        <header class="topbar">
          <sonic-button
            variant="ghost"
            shape="circle"
            size="sm"
            data-aria-label="Ouvrir le menu"
            data-aria-expanded=${this.drawer}
            @click=${() => (this.drawer = true)}
          >
            <sonic-icon library="custom" name="menu" size="md"></sonic-icon>
          </sonic-button>
          <artifact-logo wordmark size="1.75rem" href="/"></artifact-logo>
          <span class="spacer"></span>
          <artifact-theme-switcher compact></artifact-theme-switcher>
        </header>
        ${this.drawer ? html`<div class="scrim" @click=${() => (this.drawer = false)}></div>` : nothing}
        <aside class="side" aria-label="Navigation">
          <div class="side-head">
            <artifact-logo ?wordmark=${!collapsed} size="1.75rem" href="/"></artifact-logo>
            <sonic-tooltip class="toggle" label=${collapsed ? "Déployer le menu" : "Replier le menu"} placement="right">
              <sonic-button
                class="toggle-btn"
                variant="ghost"
                shape="circle"
                size="sm"
                data-aria-label=${collapsed ? "Déployer le menu" : "Replier le menu"}
                @click=${() => (this.drawer ? (this.drawer = false) : this.toggleCollapsed())}
              >
                <sonic-icon
                  library="custom"
                  name=${this.drawer ? "xmark" : collapsed ? "sidebar-expand" : "sidebar-collapse"}
                  size="md"
                ></sonic-icon>
              </sonic-button>
            </sonic-tooltip>
          </div>
          <nav class="group" aria-label="Principal">
            <sonic-menu direction="column" size="sm">${MAIN.map((i) => this.item(i, current, collapsed))}</sonic-menu>
          </nav>
          ${adminItems.length
            ? html`<nav class="group" aria-label="Administration">
                <span class="group-label">Administration</span>
                <span class="group-label-rule" aria-hidden="true"></span>
                <sonic-menu direction="column" size="sm">${adminItems.map((i) => this.item(i, current, collapsed))}</sonic-menu>
              </nav>`
            : nothing}
          <div class="side-foot">
            <artifact-theme-switcher block ?compact=${collapsed} placement="right-end"></artifact-theme-switcher>
            ${this.renderAccount(current, collapsed)}
          </div>
        </aside>
        <main class="custom-scroll" ?data-bleed=${bleed}>
          <div class="content"><slot></slot></div>
        </main>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "artifact-shell": ArtifactShell;
  }
}
