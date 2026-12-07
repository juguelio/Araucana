"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import "@/components/modulo/modulo.css";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RowModal } from "../reservas/row-modal";
import { SelectorNaveYChofer } from "@/components/asignar-flota/selector-nave-chofer";
import { FleetConflictWarning } from "../fleet-assignment-form";
import { asignarNavesPendientes } from "./asignar-naves";
import { ocupacionDelViaje } from "@/lib/special-trips/rango";
import "./naves-pendientes.css";

type Option = { id: string; name: string; internalNumber?: string | null; licensePlate?: string | null; email?: string };
type Props = {
  id: string; version: string; client: string; start: string; end: string; label: string; tone: string; vehicles: Option[]; drivers: Option[];
  /** El botón común de los módulos («Asignar nave y chofer»), en vez de la pastilla de estado del listado. */
  boton?: boolean;
};

export function NavesPendientes(props: Props) {
  const [open, setOpen] = useState(false);
  return <RowModal trigger={props.label} triggerLabel={`Asignar nave y chofer · ${props.client}`}
    title={props.client} eyebrow="Asignar nave y chofer" open={open} onOpenChange={setOpen}
    triggerClassName={props.boton ? "ghost-button modulo-asignar" : "pill pill-estado trip-assign-trigger"}
    modalClassName="asignar-flota-modal"><AssignmentDialog {...props} close={() => setOpen(false)} /></RowModal>;
}

function AssignmentDialog({ id, version, client, start, end, vehicles, drivers, close }: Props & { close: () => void }) {
  const next = useRef(1);
  const [rows, setRows] = useState([0]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof asignarNavesPendientes>>>({});
  const range = ocupacionDelViaje(start, end);
  const router = useRouter();
  return (
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
      const items = rows.map((key, i) => ({
        vehicleId: data.getAll("vehicleId")[i], driverId: data.getAll("driverId")[i],
        start: data.get("start-" + key), end: data.get("end-" + key)
      }));
      setSaving(true);
      try {
        const response = await asignarNavesPendientes(id, version, items, String(data.get("confirmation") ?? ""));
        if (response.ok) { close(); router.refresh(); } else setResult(response);
      } catch { setResult({ error: "No se pudo guardar. Revisá el listado antes de reintentar." }); }
      finally { setSaving(false); }
    }}>
      <fieldset disabled={saving} className="trip-assign-fields">
        {rows.map((key, i) => <fieldset key={key}><legend>Unidad {i + 1}</legend>
          <SelectorNaveYChofer servicio={`${client} · unidad ${i + 1}`} boton="" showSubmit={false}
            naves={vehicles.map(v => ({ ...v, internalNumber: v.internalNumber ?? null, licensePlate: v.licensePlate ?? null }))}
            choferes={drivers.map(d => ({ id: d.id, label: d.name, email: d.email ?? d.name }))} />
          <div className="admin-form-grid">
            <TemporalField label="Desde" className="span-2" kind="datetime-local" name={"start-" + key} defaultValue={range.start} required />
            <TemporalField label="Hasta" className="span-2" kind="datetime-local" name={"end-" + key} defaultValue={range.end} required />
          </div>
          {rows.length > 1 && <button type="button" className="table-link" onClick={() => setRows(rows.filter(row => row !== key))}>Quitar unidad {i + 1}</button>}
        </fieldset>)}
        {rows.length < 50 && <button type="button" className="ghost-button" onClick={() => setRows([...rows, next.current++])}>Agregar otra nave</button>}
        {result.error && <p role="alert">{result.error}</p>}
        <FleetConflictWarning conflicts={result.conflicts} confirmation={result.confirmation} />
        <div className="inline-actions"><button className="button">{saving ? "Guardando…" : "Guardar asignaciones"}</button><button type="button" className="ghost-button" onClick={close}>Cancelar</button></div>
      </fieldset>
    </form>
  );
}
