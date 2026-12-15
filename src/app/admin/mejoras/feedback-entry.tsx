"use client";

import Link from "next/link";
import { FeedbackCount } from "@/components/booking-notifications";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { feedbackPath } from "@/lib/feedback/tickets";
import { createFeedbackTicket } from "./actions";
import { TicketForm } from "./forms";
import "./mejoras.css";

type FeedbackDraft = { requestId: string; sourcePath: string; sourceUrl: string };

export function FeedbackEntry({ label, active }: { label: string; active: boolean }) {
  const count = useContext(FeedbackCount);
  const [draft, setDraft] = useState<FeedbackDraft | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!draft || !element || element.open) return;
    element.showModal();
    element.querySelector<HTMLInputElement>('input[name="title"]')?.focus();
  }, [draft]);

  function open() {
    const { pathname, search, hash, href } = window.location;
    setDraft({ requestId: crypto.randomUUID(), sourcePath: pathname + search + hash, sourceUrl: href });
  }

  function close() {
    dialog.current?.close();
  }

  return (
    <>
      <button type="button" className="admin-nav-feedback" aria-haspopup="dialog" data-active={active || undefined} onClick={open}>
        {label} {count > 0 && <span id="feedback-count" aria-hidden="true"><b>{count}</b></span>}
      </button>
      {draft && createPortal(
        <dialog className="feedback-dialog" ref={dialog} aria-labelledby={headingId} onClose={() => setDraft(null)}>
          <h2 id={headingId}>Nuevo ticket</h2>
          <dl className="feedback-origin">
            <dt>Página de origen</dt>
            <dd>{draft.sourceUrl}</dd>
          </dl>
          <TicketForm action={createFeedbackTicket} onCancel={close} requestId={draft.requestId} sourcePath={draft.sourcePath} />
          <div className="feedback-dialog-footer">
            {count > 0 && <p><Link href={feedbackPath + "?tab=mine"} onClick={close}>Mi bandeja ({count})</Link></p>}
            <Link href={feedbackPath} prefetch={false} onClick={close}>Ver tickets creados</Link>
          </div>
        </dialog>,
        document.body
      )}
    </>
  );
}
