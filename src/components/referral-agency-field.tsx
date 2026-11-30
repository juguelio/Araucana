"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createReferralAgency, listReferralAgencies } from "@/app/admin/reservas/agency-actions";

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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    listReferralAgencies().then(list => {
      if (active) setNames(current => [...new Set([...list, ...current])]);
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  return <div style={{ gridColumn: "1 / -1" }}>
    <label>Derivado por (opcional)
      <select name="referredBy" value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
        <option value="">Venta directa</option>
        {[...new Set([...names, ...(value ? [value] : [])])].sort((a,b) => a.localeCompare(b, "es")).map(item =>
          <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    {loadFailed && <button type="button" onClick={() => { setLoadFailed(false); setAttempt(n => n + 1); }}>Reintentar carga de agencias</button>}
    <button type="button" disabled={disabled} onClick={() => { setError(""); setName(""); setOpen(true); }}>Crear agencia</button>
    {open && createPortal(<dialog ref={dialog} aria-label="Crear agencia" style={{ margin: "auto", padding: "1.5rem" }}
      onCancel={event => { if (saving) event.preventDefault(); }} onClose={() => setOpen(false)}>
      <form onSubmit={async event => {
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
        <h3>Crear agencia</h3>
        <label>Nombre de la agencia<input autoFocus required maxLength={120} value={name} disabled={saving} onChange={event => setName(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={saving} onClick={() => dialog.current?.close()}>Cancelar</button>
        <button type="submit" disabled={saving || !name.trim()}>{saving ? "Guardando…" : "Guardar agencia"}</button>
      </form>
    </dialog>, document.body)}
  </div>;
}
