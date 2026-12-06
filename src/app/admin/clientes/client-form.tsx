"use client";

import Link from "next/link";
import { useActionState } from "react";
import { TAX_CONDITIONS, type ClientRow } from "@/lib/clients/referral-clients";
import { useCloseAgencyModal } from "./agency-modal";
import { saveClientAction, type SaveClientState } from "./actions";

/** Ficha fiscal editable. El nombre se bloquea al editar porque es la clave de las reservas. */
/** `nombreSugerido`: al crear la ficha desde un viaje especial, el nombre que ya usa el viaje. */
export function ClientForm({ client, nombreSugerido, contactoSugerido, desdeCliente }: {
  client?: ClientRow | null;
  nombreSugerido?: string;
  desdeCliente?: boolean;
  contactoSugerido?: { contactName: string | null; contactPhone: string | null } | null;
}) {
  const close = useCloseAgencyModal();
  const [state, formAction, pending] = useActionState(async (previous: SaveClientState, data: FormData) => {
    const result = await saveClientAction(previous, data);
    if (result.saved) close?.();
    return result;
  }, {});
  const editing = Boolean(client);

  return (
    <form action={formAction} className={close ? "agencia-fiscal" : "plain-card admin-section"}>
      <input type="hidden" name="originalName" value={client?.name ?? ""} />
      {!close && <h2>{editing ? `Datos fiscales de ${client?.name}` : "Nueva agencia"}</h2>}
      <p className="muted">
        Se usan para facturar. El nombre es el que ya figura en las reservas y en «Derivado por».
      </p>

      {desdeCliente && <p>Cliente de viajes especiales seleccionado. <Link href="/admin/clientes?nuevo=1">Elegir otro cliente</Link></p>}

      <div className="admin-form-grid">
        <label>
          Nombre en el panel
          <input
            name="name"
            defaultValue={client?.name ?? nombreSugerido ?? ""}
            readOnly={editing || Boolean(desdeCliente && nombreSugerido && nombreSugerido.length >= 2 && nombreSugerido.length <= 120)}
            required
            minLength={2}
            maxLength={120}
            placeholder="Ej. 7 Lagos"
          />
        </label>
        <label>
          Razón social
          <input
            name="legalName"
            defaultValue={client?.legalName ?? ""}
            maxLength={160}
            placeholder="Como figura en la factura"
          />
        </label>
        <label>
          CUIT
          <input
            name="cuit"
            defaultValue={client?.cuit ?? ""}
            inputMode="numeric"
            maxLength={16}
            placeholder="30-70959195-5"
          />
        </label>
        <label>
          Condición fiscal
          <select name="taxCondition" defaultValue={client?.taxCondition ?? ""}>
            <option value="">Sin definir</option>
            {TAX_CONDITIONS.map((condition) => <option key={condition} value={condition}>{condition}</option>)}
            {client?.taxCondition && !TAX_CONDITIONS.includes(client.taxCondition as typeof TAX_CONDITIONS[number])
              ? <option value={client.taxCondition}>{client.taxCondition}</option>
              : null}
          </select>
        </label>
        <label className="span-2">
          Domicilio fiscal
          <input
            name="fiscalAddress"
            defaultValue={client?.fiscalAddress ?? ""}
            maxLength={200}
            placeholder="Calle, número, localidad y provincia"
          />
        </label>
        <label>
          Email
          <input name="email" type="email" defaultValue={client?.email ?? ""} maxLength={160} />
        </label>
        <label>
          Teléfono
          <input name="phone" type="tel" defaultValue={client?.phone ?? contactoSugerido?.contactPhone ?? ""} maxLength={60} />
        </label>
        <label>
          Contacto
          <input name="contactName" defaultValue={client?.contactName ?? contactoSugerido?.contactName ?? ""} maxLength={120} placeholder="Persona de contacto" />
        </label>
        <label className="span-2">
          Notas
          <textarea name="notes" defaultValue={client?.notes ?? ""} maxLength={1000} rows={3} />
        </label>
      </div>

      {state.error ? <p className="field-error" role="alert">{state.error}</p> : null}

      <div className="form-actions">
        <button className="button" type="submit" disabled={pending}>{pending ? "Guardando…" : "Guardar agencia"}</button>
        {close ? <button type="button" className="ghost-button" onClick={close} disabled={pending}>Cancelar</button> : <Link className="ghost-button" href="/admin/clientes">Cancelar</Link>}
      </div>
    </form>
  );
}
