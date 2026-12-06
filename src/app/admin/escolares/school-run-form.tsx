"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import { saveSchoolRun } from "./actions";

export function SchoolRunForm({ children }: { children: ReactNode }) {
  const [error, save, pending] = useActionState(saveSchoolRun, "");
  return <form action={save} aria-busy={pending} onSubmit={event => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => save(form));
  }}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {children}
    </fieldset>
  </form>;
}
