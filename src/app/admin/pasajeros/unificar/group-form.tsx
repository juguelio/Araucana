"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { MatchGroup } from "@/lib/crm/passenger-matches";
import { unificarPasajeros } from "./actions";

function ConfirmButton() {
  const { pending } = useFormStatus();
  return <button className="button" type="submit" disabled={pending}>{pending ? "Unificando…" : "Confirmar unificación"}</button>;
}

export function GroupForm({ group }: { group: MatchGroup }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const entries = group.candidates.map((candidate, index) => ({ ...candidate, number: index + 1 }));
  const visible = review ? entries.filter(c => selected.includes(c.id)) : entries;
  return (
    <section className="crm-match">
      <header>
        <span className="muted">Coincidencia por {group.reason.toLowerCase()}</span>
        <h2>{group.value}</h2>
      </header>
      <form action={unificarPasajeros}>
        <fieldset>
          <legend>{review ? "Elegí la ficha principal que se mostrará en el CRM" : "Marcá las fichas que pertenecen a la misma persona"}</legend>
          <div className="table-scroll listado-panel"><table className="data-table">
            <thead><tr><th>{review ? "Principal" : "Unir"}</th><th>Pasajero</th><th>Documento</th><th>Teléfono</th><th>Email</th></tr></thead>
            <tbody>{visible.map(c => (
              <tr key={c.id}>
                <td data-label={review ? "Principal" : "Unir"}>{review ? (
                  <label><input key="principal" type="radio" name="primary" required value={c.id} aria-label={`Usar ficha ${c.number} como principal`} /> {c.number}</label>
                ) : (
                  <label><input key="seleccion" type="checkbox" checked={selected.includes(c.id)} aria-label={`Seleccionar ficha ${c.number} de ${c.firstName} ${c.lastName}`}
                    onChange={e => setSelected(e.target.checked ? [...selected, c.id] : selected.filter(id => id !== c.id))} /> {c.number}</label>
                )}</td>
                <th scope="row" data-label="Pasajero">{c.firstName} {c.lastName}{c.records > 1 && <small>Incluye {c.records} fichas originales</small>}</th>
                <td data-label="Documento">{c.documentId ? `${c.documentType} ${c.documentId}` : "—"}</td>
                <td data-label="Teléfono">{c.phone || "—"}</td><td data-label="Email">{c.email || "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </fieldset>
        {review ? (
          <>
            <input type="hidden" name="key" value={group.key} />
            {visible.map(c => <span key={c.id}><input type="hidden" name="id" value={c.id} /><input type="hidden" name={"version-" + c.id} value={c.version} /></span>)}
            <p>Estas {visible.length} fichas pasarán a contar como un contacto. Las reservas y excursiones conservarán sus datos originales.</p>
            <div className="form-actions">
              <button type="button" className="ghost-button" onClick={() => setReview(false)}>Volver a la selección</button>
              <ConfirmButton />
            </div>
          </>
        ) : <button type="button" className="ghost-button" disabled={selected.length < 2} onClick={() => setReview(true)}>Revisar selección ({selected.length})</button>}
      </form>
    </section>
  );
}
