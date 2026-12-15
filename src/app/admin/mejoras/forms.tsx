"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, type ChangeEvent } from "react";

import { AdminFormAlert, FieldError } from "@/app/admin/form-ui";
import { initialAdminFormState, type AdminFormState } from "@/app/admin/form-state";
import { receiptAccept } from "@/lib/payments/receipt-validation";
import {
  feedbackFileSizeError, feedbackFilesLimit, feedbackFilesTotalMB, feedbackLinksLimit,
  categories, feedbackTextLimit, feedbackTitleLimit
} from "@/lib/feedback/tickets";

const imageAccept = receiptAccept.replace("application/pdf,", "");
const attachmentAccept = `${receiptAccept},.pdf,.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`;

function validateFileSelection({ currentTarget }: ChangeEvent<HTMLInputElement>) {
  currentTarget.setCustomValidity(feedbackFileSizeError(Array.from(currentTarget.files ?? [])) ?? "");
  currentTarget.reportValidity();
}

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
  const { title, description, attachments } = state.fieldErrors;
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
      {requestId && <label>Tipo de ticket
        <select name="category" defaultValue="Mejora">{categories.map(c => <option key={c}>{c}</option>)}</select>
      </label>}
      {requestId && (
        <div className="feedback-field">
          <label htmlFor="feedback-attachments-input">Archivos adjuntos</label>
          <input id="feedback-attachments-input" type="file" name="attachments" accept={attachmentAccept} multiple
            onChange={validateFileSelection} aria-invalid={Boolean(attachments)}
            aria-describedby={attachments ? "feedback-attachments-help feedback-attachments-error" : "feedback-attachments-help"} />
          <small id="feedback-attachments-help">
            Imágenes, Excel (.xlsx o .xls) y PDF. Hasta {feedbackFilesLimit} archivos y {feedbackFilesTotalMB} MB en total.
          </small>
          <FieldError id="feedback-attachments-error" message={attachments} />
        </div>
      )}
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

type Intent = "assign" | "resolve" | "approve" | "reopen" | "dismiss" | "priority";
export function TicketActionForm({ action, intent, label, children, prompt, secondary }: {
  action: TicketAction; intent: Intent; label: string; children?: React.ReactNode; prompt?: string; secondary?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, initialAdminFormState);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (state.status === "success") dialog.current?.close();
  }, [state]);
  const style = secondary ? "ghost-button" : "button";
  const form = (
    <form className="admin-form-grid feedback-form feedback-command" action={submit} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => submit(data));
    }}>
      <input type="hidden" name="intent" value={intent} />
      <AdminFormAlert state={state} />
      {children}
      {prompt && <>
        <label>{prompt}<textarea name="note" required rows={5} maxLength={feedbackTextLimit} /></label>
        <label>Capturas opcionales<input type="file" multiple name="images" accept={imageAccept} onChange={validateFileSelection} />
          <small>Hasta {feedbackFilesLimit} imágenes y {feedbackFilesTotalMB} MB en total.</small>
        </label>
      </>}
      <button className={style} disabled={pending}>{pending ? "Guardando…" : label}</button>
      {prompt && <button type="button" className="ghost-button" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>}
    </form>
  );
  if (!prompt) return form;
  return <>
    <button className={style} type="button" onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog className="feedback-dialog" aria-label={label} ref={dialog}>
      <h2>{label}</h2>
      {form}
    </dialog>
  </>;
}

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
          aria-describedby="feedback-images-help" onChange={validateFileSelection} />
        <small id="feedback-images-help">
          Hasta {feedbackFilesLimit} imágenes y {feedbackFilesTotalMB} MB en total. JPG, PNG, WEBP o HEIC/HEIF.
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
