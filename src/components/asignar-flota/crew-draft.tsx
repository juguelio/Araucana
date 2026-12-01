"use client";

import { useState } from "react";
import { RowModal } from "@/app/admin/reservas/row-modal";
import { SelectorNaveYChofer, type NaveOpcion, type ChoferOpcion } from "./selector-nave-chofer";
import type { EstadoDeOpcion } from "@/lib/fleet/ocupacion";

export type CrewPair = { vehicleId: string; driverId: string };
type Props = {
  title: string; naves: NaveOpcion[]; choferes: ChoferOpcion[]; initial: CrewPair[];
  onChange?: (pairs: CrewPair[]) => void;
  action?: (form: FormData) => Promise<void>; fields?: Record<string, string>;
  trigger?: string; triggerClassName?: string; allowEmpty?: boolean;
  ocupacionNaves?: Record<string, EstadoDeOpcion>; ocupacionChoferes?: Record<string, EstadoDeOpcion>;
};

/** El borrador se descarta al cerrar. En un alta se envía con el formulario padre. */
export function CrewDraft(props: Props) {
  const [saved, setSaved] = useState(props.initial);
  const [open, setOpen] = useState(false);
  const pairs = props.action ? props.initial : saved;
  return <>
    {!props.action && <>
      <input type="hidden" name="crew" value={JSON.stringify(pairs)} />
      <input type="hidden" name="vehicleId" value={pairs[0]?.vehicleId ?? ""} />
      <input type="hidden" name="driverId" value={pairs[0]?.driverId ?? ""} />
      {pairs.map((pair, i) => <p key={i}>{props.naves.find(v => v.id === pair.vehicleId)?.name ?? "Sin nave"} · {props.choferes.find(d => d.id === pair.driverId)?.label ?? "Sin chofer"}</p>)}
    </>}
    <RowModal trigger={props.trigger ?? "Asignar nave y chofer"} triggerLabel={`Asignar nave y chofer · ${props.title}`}
      triggerClassName={props.triggerClassName ?? "ghost-button"} modalClassName="asignar-flota-modal"
      eyebrow="Asignar nave y chofer" title={props.title} open={open} onOpenChange={setOpen}>
      <DraftFields {...props} initial={pairs} onApply={next => { setSaved(next); props.onChange?.(next); setOpen(false); }} />
    </RowModal>
  </>;
}

export function DraftFields({ title, naves, choferes, initial, action, fields, onApply, allowEmpty = true, ocupacionNaves, ocupacionChoferes }: Props & { onApply?: (pairs: CrewPair[]) => void }) {
  const [pairs, setPairs] = useState(initial);
  const [editing, setEditing] = useState<number | null>(initial.length ? null : 0);
  const current = editing === null ? undefined : pairs[editing];
  return <>
    {pairs.map((p, i) => <div className="inline-actions" key={i}>
      <strong>{naves.find(v => v.id === p.vehicleId)?.name ?? "Sin nave"}</strong> · {choferes.find(d => d.id === p.driverId)?.label ?? "Sin chofer"}
      <button type="button" className="ghost-button" onClick={() => setEditing(i)}>Cambiar</button>
      <button type="button" className="text-button" onClick={() => { setPairs(pairs.filter((_, j) => i !== j)); setEditing(null); }}>Quitar</button>
    </div>)}
    {editing === null ? <button className="ghost-button" type="button" onClick={() => setEditing(pairs.length)}>{pairs.length ? "Sumar otra nave" : "Elegir nave y chofer"}</button> :
      <form key={editing} onSubmit={e => {
        e.preventDefault(); e.stopPropagation();
        const data = new FormData(e.currentTarget);
        const pair = { vehicleId: String(data.get("vehicleId")), driverId: String(data.get("driverId") ?? "") };
        setPairs(editing === pairs.length ? [...pairs, pair] : pairs.map((p, i) => i === editing ? pair : p));
        setEditing(null);
      }}>
        <SelectorNaveYChofer servicio={title} naves={naves.filter(v => !pairs.some((p, i) => i !== editing && p.vehicleId === v.id))}
          choferes={choferes.filter(d => !pairs.some((p, i) => i !== editing && p.driverId === d.id))}
          naveActual={current?.vehicleId} choferActual={current?.driverId}
          ocupacionNaves={ocupacionNaves} ocupacionChoferes={ocupacionChoferes} boton="Confirmar nave y chofer" />
        {pairs.length > 0 && <button type="button" className="ghost-button" onClick={() => setEditing(null)}>Cancelar cambio</button>}
      </form>}
    {editing === null && <form action={action} onSubmit={e => {
      e.stopPropagation();
      if (!action) { e.preventDefault(); onApply?.(pairs); }
    }}>
      {Object.entries(fields ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <input type="hidden" name="crew" value={JSON.stringify(pairs)} />
      <input type="hidden" name="vehicleId" value={pairs[0]?.vehicleId ?? ""} />
      <input type="hidden" name="driverId" value={pairs[0]?.driverId ?? ""} />
      <button className="button" disabled={!allowEmpty && !pairs.length}>{action ? "Guardar asignación" : "Listo"}</button>
    </form>}
  </>;
}
