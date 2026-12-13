"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { FeedbackTicketStatus } from "@prisma/client";
import { AdminFormAlert, FieldError } from "@/app/admin/form-ui";
import { initialAdminFormState, type AdminFormState } from "@/app/admin/form-state";
import { receiptAccept } from "@/lib/payments/receipt-validation";
import {
  feedbackImageSizeError, feedbackImagesLimit, feedbackImagesTotalMB, feedbackLinksLimit,
  feedbackStatusLabels, feedbackStatuses, feedbackTextLimit, feedbackTitleLimit
} from "@/lib/feedback/tickets";

type TicketAction = (state: AdminFormState, data: FormData) => Promise<AdminFormState>;
type TicketFormProps = { action: TicketAction } & (
  | { requestId: string; ticket?: never }
  | { requestId?: never; ticket: { title: string; description: string } }
) & (
  | { cancelHref: string; onCancel?: never; sourcePath?: never }
  | { cancelHref?: never; onCancel: () => void; sourcePath: string }
);

export function TicketForm({ action, cancelHref, onCancel, requestId, sourcePath, ticket }: TicketFormProps) {
  const [state, submit, pending] = useActionState(action, initialAdminFormState);
  const { title, description } = state.fieldErrors;
  return (
    <form className="admin-form-grid feedback-form" action={submit} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => submit(data));
    }}>
      <AdminFormAlert state={state} />
      {requestId && <input type="hidden" name="requestId" value={requestId} />}
      {sourcePath && <input type="hidden" name="sourcePath" value={sourcePath} />}
      <label>
        Título
        <input name="title" defaultValue={ticket?.title} maxLength={feedbackTitleLimit} required
          aria-invalid={Boolean(title)} aria-describedby={title ? "feedback-title-error" : undefined} />
        <FieldError id="feedback-title-error" message={title} />
      </label>
      <label>
        Descripción
        <textarea name="description" defaultValue={ticket?.description} rows={6} maxLength={feedbackTextLimit} required
          aria-invalid={Boolean(description)} aria-describedby={description ? "feedback-description-error" : undefined} />
        <FieldError id="feedback-description-error" message={description} />
      </label>
      <div className="inline-actions">
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Guardando…" : ticket ? "Guardar cambios" : "Crear ticket"}
        </button>
        {cancelHref ? <Link className="ghost-button" href={cancelHref}>Cancelar</Link>
          : <button className="ghost-button" type="button" onClick={onCancel} disabled={pending}>Cancelar</button>}
      </div>
    </form>
  );
}

export function FeedbackStatusForm({ action, status }: { action: TicketAction; status: FeedbackTicketStatus }) {
  const [state, submit, pending] = useActionState(action, initialAdminFormState);
  return (
    <form className="admin-form-grid feedback-form feedback-status-form" action={submit}>
      <AdminFormAlert state={state} />
      <label>
        Cambiar estado
        <select key={status} name="status" defaultValue={status}>
          {feedbackStatuses.map((value) => <option key={value} value={value}>{feedbackStatusLabels[value]}</option>)}
        </select>
      </label>
      <div>
        <button type="submit" className="ghost-button" disabled={pending}>
          {pending ? "Guardando…" : "Guardar estado"}
        </button>
      </div>
    </form>
  );
}

const imageAccept = receiptAccept.replace("application/pdf,", "");

export function FeedbackCommentForm({ action, requestId }: { action: TicketAction; requestId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const request = useRef(requestId);
  const [state, submit, pending] = useActionState(action, initialAdminFormState);
  useEffect(() => {
    if (state.status === "success") {
      form.current?.reset();
      const field = form.current?.elements.namedItem("requestId");
      request.current = crypto.randomUUID?.() ?? (field instanceof HTMLInputElement ? field.value : request.current);
    }
  }, [state]);
  const { body, links } = state.fieldErrors;
  return (
    <form ref={form} className="admin-form-grid feedback-form" action={submit} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      data.set("requestId", request.current);
      startTransition(() => submit(data));
    }}>
      <input type="hidden" name="requestId" defaultValue={requestId} />
      <AdminFormAlert state={state} />
      <label>
        Comentario
        <textarea name="body" rows={4} maxLength={feedbackTextLimit}
          aria-invalid={Boolean(body)} aria-describedby={body ? "feedback-comment-error" : undefined} />
        <FieldError id="feedback-comment-error" message={body} />
      </label>
      <div className="feedback-field">
        <label htmlFor="feedback-links-input">Enlaces</label>
        <textarea id="feedback-links-input" className="feedback-link-input" name="links" rows={2} maxLength={10240}
          aria-invalid={Boolean(links)} aria-describedby={links ? "feedback-links-help feedback-links-error" : "feedback-links-help"} />
        <small id="feedback-links-help">Hasta {feedbackLinksLimit} enlaces con http:// o https://, uno por línea.</small>
        <FieldError id="feedback-links-error" message={links} />
      </div>
      <div className="feedback-field">
        <label htmlFor="feedback-images-input">Imágenes</label>
        <input id="feedback-images-input" type="file" name="images" accept={imageAccept} multiple
          aria-describedby="feedback-images-help" onChange={({ currentTarget }) => {
            currentTarget.setCustomValidity(feedbackImageSizeError(Array.from(currentTarget.files ?? [])) ?? "");
            currentTarget.reportValidity();
          }} />
        <small id="feedback-images-help">
          Hasta {feedbackImagesLimit} imágenes y {feedbackImagesTotalMB} MB en total. JPG, PNG, WEBP o HEIC/HEIF.
        </small>
      </div>
      <div>
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Publicando…" : "Publicar comentario"}
        </button>
      </div>
    </form>
  );
}
