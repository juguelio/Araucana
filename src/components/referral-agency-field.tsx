"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createReferralAgency, listReferralAgencies } from "@/app/admin/reservas/agency-actions";

import "@/app/admin/reservas/row-modal.css";
import "./referral-agency-field.css";

export function ReferralAgencyField({ value, onChange, disabled }: {
  value: string; onChange: (name: string) => void; disabled?: boolean;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const fieldId = useId();
  const dialogTitleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    listReferralAgencies().then(list => {
      if (active) setNames(current => [...new Set([...list, ...current])]);
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    nameInput.current?.focus();
  }, [open]);

  return <div className="referral-field">
    <label htmlFor={fieldId}>Derivado por <span className="referral-optional">(opcional)</span></label>
    <div className="referral-controls">
      <div className="referral-picker">
        <span className="referral-search-icon" aria-hidden="true" />
        <select id={fieldId} name="referredBy" value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
          <option value="">Venta directa</option>
          {[...new Set([...names, ...(value ? [value] : [])])].sort((a, b) => a.localeCompare(b, "es")).map(item =>
            <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      <button className="ghost-button referral-create" type="button" disabled={disabled} aria-haspopup="dialog"
        onClick={() => { setError(""); setName(""); setOpen(true); }}>
        <span aria-hidden="true">+</span> Crear agencia
      </button>
    </div>
    {loadFailed && <button type="button" className="ghost-button" onClick={() => { setLoadFailed(false); setAttempt(n => n + 1); }}>Reintentar carga de agencias</button>}
    {open && createPortal(<dialog ref={dialog} aria-labelledby={dialogTitleId} className="fleet-docs-modal referral-dialog"
      onCancel={event => { if (saving) event.preventDefault(); }} onClose={() => setOpen(false)}>
      <div className="fleet-docs-head">
        <h2 id={dialogTitleId}>Crear agencia</h2>
        <button type="button" className="fleet-docs-close" aria-label="Cerrar" disabled={saving} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form className="reservas-modal-form referral-dialog-form" onSubmit={async event => {
        event.preventDefault();
        event.stopPropagation();
        if (saving || !name.trim()) return;
        setSaving(true);
        try {
          const selected = await createReferralAgency(name);
          setNames(current => [...new Set([...current, selected])]);
          onChange(selected);
          dialog.current?.close();
        } catch { setError("No se pudo guardar la agencia. Intentá nuevamente."); }
        finally { setSaving(false); }
      }}>
        <label>Nombre de la agencia<input ref={nameInput} placeholder="Ej. Patagonia Viajes" required maxLength={120} value={name} disabled={saving} onChange={event => setName(event.target.value)} /></label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="referral-dialog-actions">
          <button type="button" className="ghost-button" disabled={saving} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="submit" className="button" disabled={saving || !name.trim()}>{saving ? "Guardando…" : "Guardar agencia"}</button>
        </div>
      </form>
    </dialog>, document.body)}
  </div>;
}
