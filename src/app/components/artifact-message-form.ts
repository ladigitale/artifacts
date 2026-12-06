import "@supersoniks/concorde/button";
import "@supersoniks/concorde/alert";
import "@supersoniks/concorde/textarea";
import "@supersoniks/concorde/input";
import "@supersoniks/concorde/fieldset";
import "@supersoniks/concorde/form-layout";
import "@supersoniks/concorde/modal";
import "@supersoniks/concorde/modal-title";
import "@supersoniks/concorde/modal-content";
import "@supersoniks/concorde/modal-actions";
import {html, LitElement, nothing} from "lit";
import {customElement, property, state} from "lit/decorators.js";
import {get, set} from "@supersoniks/concorde/utils";
import {ApiError, postArtifactMessage} from "../cloud/client";

export const MESSAGE_FORM_DP = "artifactMessageForm";
const MAX_TEXT = 1000;
const MAX_CONTACT = 120;

/**
 * Formulaire « Laisser un message » d'une page d'artefact (`data.messages.enabled`), ouvert par
 * `sonic-action target="artifactMessage" type="open"`. Envoi anonyme à Tadaaa ; l'auteur·e lit les
 * messages dans l'app.
 */
@customElement("artifact-message-form")
export class ArtifactMessageForm extends LitElement {
  @property() slug = "";
  @property() linkToken: string | null = null;
  @property() label = "";
  @property({type: Boolean}) open = false;

  @state() private sending = false;
  @state() private sent = false;
  @state() private error = "";

  protected createRenderRoot() {
    return this;
  }

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      this.sent = false;
      this.error = "";
    }
  }

  private close() {
    if (this.sending) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("close"));
  }

  private async submit() {
    if (this.sending) return;
    const form = (get(MESSAGE_FORM_DP) ?? {}) as {text?: unknown; contact?: unknown};
    const text = String(form.text ?? "").trim().slice(0, MAX_TEXT);
    const contact = String(form.contact ?? "").trim().slice(0, MAX_CONTACT);
    if (!text) {
      this.error = "Écris d’abord ton message.";
      return;
    }
    this.sending = true;
    this.error = "";
    try {
      await postArtifactMessage(this.slug, contact ? {text, contact} : {text}, this.linkToken);
      this.sent = true;
      set(MESSAGE_FORM_DP, {text: "", contact: ""});
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      this.error =
        status === 429
          ? "Trop de messages d’un coup : réessaie dans quelques minutes."
          : status === 403
            ? "Cet artefact ne reçoit pas de messages."
            : "Le message n’est pas parti. Vérifie ta connexion et réessaie.";
    } finally {
      this.sending = false;
    }
  }

  render() {
    if (!this.open) return nothing;
    const title = this.label.trim() || "Laisser un message";
    return html`<sonic-modal maxWidth="min(100vw, 28rem)" zIndex="10000" .visible=${true} @hidden=${() => this.close()}>
      <sonic-modal-title>${title}</sonic-modal-title>
      <sonic-modal-content>
        ${this.sent
          ? html`<p class="m-0">Merci ! Ton message est bien parti.</p>`
          : html`<form formDataProvider=${MESSAGE_FORM_DP} @submit=${(e: Event) => (e.preventDefault(), void this.submit())}>
              <sonic-fieldset variant="ghost" tight>
                <sonic-form-layout>
                  <sonic-textarea name="text" label="Ton message" rows="5" maxlength=${MAX_TEXT} required></sonic-textarea>
                  <sonic-input name="contact" label="Pour te répondre (facultatif) : e-mail ou pseudo" maxlength=${MAX_CONTACT}></sonic-input>
                </sonic-form-layout>
              </sonic-fieldset>
              ${this.error ? html`<sonic-alert status="danger" class="mt-2">${this.error}</sonic-alert>` : nothing}
            </form>`}
      </sonic-modal-content>
      <sonic-modal-actions>
        ${this.sent
          ? html`<sonic-button type="primary" @click=${() => this.close()}>Fermer</sonic-button>`
          : html`<sonic-button variant="ghost" ?disabled=${this.sending} @click=${() => this.close()}>Annuler</sonic-button>
              <sonic-button type="primary" ?disabled=${this.sending} @click=${() => void this.submit()}
                >${this.sending ? "Envoi…" : "Envoyer"}</sonic-button
              >`}
      </sonic-modal-actions>
    </sonic-modal>`;
  }
}
