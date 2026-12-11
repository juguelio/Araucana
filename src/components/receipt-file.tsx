"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { prepareReceiptFile, ReceiptPreparationError } from "@/lib/payments/receipt-client";
import { receiptAccept } from "@/lib/payments/receipt-validation";

function size(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 ** 2).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`;
}

type Selection = { name: string; message?: string; error?: string };
type Preparation = { submitter?: HTMLElement | null };

/** El archivo preparado queda en el input para todos los envíos, incluso «Solo adjuntar». */
export function useReceiptFile(disabilityDocument = false) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<Preparation | null>(null);
  const [selection, setSelection] = useState<Selection>({ name: "" });

  useEffect(() => {
    const field = input.current;
    const form = field?.form;
    if (!form || !field) return;
    function reset() {
      pending.current = null;
      field?.setCustomValidity("");
      setSelection({ name: "" });
    }
    function waitForPhoto(event: SubmitEvent) {
      if (!pending.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (pending.current.submitter === undefined) pending.current.submitter = event.submitter;
    }
    form.addEventListener("reset", reset);
    form.addEventListener("submit", waitForPhoto);
    return () => {
      pending.current = null;
      form.removeEventListener("reset", reset);
      form.removeEventListener("submit", waitForPhoto);
    };
  }, []);

  function clear() {
    pending.current = null;
    if (input.current) {
      input.current.value = "";
      input.current.setCustomValidity("");
      input.current.focus();
    }
    setSelection({ name: "" });
  }

  async function select(event: ChangeEvent<HTMLInputElement>) {
    const field = event.currentTarget;
    const file = field.files?.[0];
    if (!file) return clear();
    field.setCustomValidity("");
    const job: Preparation = {};
    pending.current = job;
    setSelection({ name: file.name, message: "Preparando comprobante…" });
    try {
      const prepared = await prepareReceiptFile(file, disabilityDocument);
      if (pending.current !== job) return;
      if (prepared !== file) {
        const transfer = new DataTransfer();
        transfer.items.add(prepared);
        field.files = transfer.files;
      }
      setSelection({ name: prepared.name, message: prepared === file ? undefined : `${size(file.size)} → ${size(prepared.size)}` });
    } catch (err) {
      if (pending.current !== job) return;
      const error = err instanceof ReceiptPreparationError ? err.message : "No pudimos preparar la foto. Elegí otro JPG o PDF.";
      field.setCustomValidity(error);
      setSelection({ name: file.name, error });
      pending.current = null;
      return;
    }
    pending.current = null;
    if (field.isConnected && job.submitter !== undefined && (!job.submitter || field.form?.contains(job.submitter))) {
      field.form?.requestSubmit(job.submitter);
    }
  }

  const feedback = selection.error ? <small className="error" role="alert">{selection.error}</small>
    : selection.message ? <small role="status">{selection.message}</small> : null;
  const inputProps = {
    ref: input, type: "file", accept: receiptAccept, onChange: select,
    "aria-invalid": Boolean(selection.error)
  };
  return { inputProps, name: selection.name, feedback, clear };
}

export function ReceiptFile({ label, name, disabilityDocument, required = true }: {
  label: string; name: "file" | "receipt"; disabilityDocument?: boolean; required?: boolean;
}) {
  const { inputProps, feedback } = useReceiptFile(disabilityDocument);
  return <>
    <label>{label}<input {...inputProps} name={name} required={required} /></label>
    {feedback}
  </>;
}
