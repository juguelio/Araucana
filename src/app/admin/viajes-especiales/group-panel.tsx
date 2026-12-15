"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { GroupItem } from "@/lib/special-trips/group";
import { RowModal } from "../reservas/row-modal";
import { findGroupItems, saveGroup } from "./group-actions";

type Props = { id: string; client: string; passengers: number | null; linked: GroupItem[]; cancelled: boolean };

function Totals({ items, pax }: { items: GroupItem[]; pax: number | null }) {
  if (!items.some(i => i.kind !== "Especial")) return null;
  return <div className="inline-actions" aria-live="polite">{["IN", "OUT"].map(kind => {
    const n = items.reduce((sum,i) => i.active && i.kind === kind ? sum + (i.passengers ?? 0) : sum, 0);
    return <strong key={kind} style={{ color: n === pax ? "var(--primary)" : "var(--accent)" }}>
      {kind} {n}/{pax ?? "—"} {n === pax ? "✓" : pax ? "· Revisar" : ""}
    </strong>;
  })}</div>;
}

function Summary({ item }: { item: GroupItem }) {
  return <span className="grupo-resumen">
    <strong>{item.kind} · {item.label}</strong>
    <span>{item.route}</span>
    <small>{item.day.split("-").reverse().join("/")} {item.time} · {item.passengers ?? "—"} pax · {item.active ? item.status : "Fuera del voucher"}</small>
  </span>;
}

function GroupPicker({ id, linked, passengers, cancelled, client, close }: Props & { close: () => void }) {
  const [selected, setSelected] = useState(linked);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const [results, setResults] = useState<Awaited<ReturnType<typeof findGroupItems>>>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (cancelled) return;
    let live = true;
    setResults(undefined);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await findGroupItems(id, query, limit);
        if (live) setResults(response);
      } catch {
        if (live) setError("No pudimos buscar reservas. Volvé a intentar.");
      }
    }, query ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [id, query, limit, cancelled]);

  const checked = (item: GroupItem) => selected.some(i => i.key === item.key);
  const available = results?.items ?? [];
  const air = available.filter(i => i.kind !== "Especial");
  const sameGroup = air.filter(i => i.reference?.trim().toLowerCase() === client.trim().toLowerCase());
  const bulk = sameGroup.length ? sameGroup : query.trim() ? air : [];
  const choices = (items: GroupItem[]) => items.map(item =>
    <label className="grupo-fila" key={item.key}>
      <input type="checkbox" checked={checked(item)} onChange={e => setSelected(e.target.checked
        ? [...selected, item] : selected.filter(i => i.key !== item.key))} />
      <Summary item={item} />
    </label>);
  async function save() {
    setSaving(true);
    try {
      const message = await saveGroup(id, linked.map(i => i.key), selected.map(i => i.key));
      if (message) setError(message);
      else close();
    } catch {
      setError("No pudimos guardar. Actualizá la ficha y revisá los vínculos.");
    } finally { setSaving(false); }
  }

  const pinned = [...linked, ...selected.filter(i => !linked.some(l => l.key === i.key) && !available.some(a => a.key === i.key))];
  return <fieldset disabled={saving} className="grupo-form">
    {!cancelled && <label>Buscar por grupo, vuelo, código, recorrido o teléfono
      <input type="search" maxLength={120} value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} />
      <small>{query.trim() ? "Todas las fechas" : "Desde 7 días antes hasta 7 días después del viaje"}</small>
    </label>}
    {pinned.length > 0 && <div><h3>Vinculadas o seleccionadas</h3>{choices(pinned)}</div>}
    {!cancelled && !results && !error && <span role="status">Buscando reservas…</span>}
    {air.length > 0 && <div>
      <div className="grupo-cabecera"><h3>Privados de aeropuerto</h3>
        {bulk.length > 0 && <button type="button" className="ghost-button" onClick={() => setSelected(bulk.every(checked)
          ? selected.filter(i => !bulk.some(a => a.key === i.key))
          : [...selected, ...bulk.filter(i => !checked(i))])}>
          {bulk.every(checked) ? "Desmarcar" : "Seleccionar"} privados {sameGroup.length ? "del grupo" : "visibles"} ({bulk.length})
        </button>}
      </div>{choices(air)}
    </div>}
    {available.length > air.length && <div><h3>Otros viajes especiales</h3>{choices(available.filter(i => i.kind === "Especial"))}</div>}
    {results && !available.length && <p>No hay más reservas disponibles para esta búsqueda.</p>}
    {results?.more && (limit < 500 ? <button type="button" className="ghost-button" onClick={() => setLimit(Math.min(limit + 30, 500))}>Mostrar más</button> : <small>Refiná la búsqueda para ver más resultados.</small>)}
    <div className="grupo-pie">
      <Totals items={selected} pax={passengers} />
      <small>Quienes tengan el enlace del voucher verán los recorridos vinculados. Desmarcar una reserva la desvincula sin cancelarla. Los cobros siguen separados.</small>
      {error && <p role="alert" className="form-alert error">{error}</p>}
      <div className="inline-actions">
        <button type="button" className="ghost-button" onClick={close}>Cancelar</button>
        <button type="button" className="button" disabled={!linked.length && !selected.length} onClick={save}>
          {saving ? "Guardando…" : linked.length ? "Guardar cambios" : "Vincular reservas"} ({selected.length})
        </button>
      </div>
    </div>
  </fieldset>;
}

export function GroupPanel(props: Props) {
  const [open, setOpen] = useState(false);
  const { linked, client, cancelled, passengers } = props;
  if (cancelled && !linked.length) return null;
  const label = linked.length ? "Gestionar vínculos" : "Agrupar reservas";
  return <section className="plain-card admin-section grupo-reservas">
    <div className="grupo-cabecera">
      <div><h2>Reservas vinculadas{linked.length ? " (" + linked.length + ")" : ""}</h2>
        {linked.length ? <Totals items={linked} pax={passengers} /> :
          <small>Sumá traslados privados u otros viajes especiales al voucher.</small>}
      </div>
      <RowModal open={open} onOpenChange={setOpen} trigger={(linked.length ? "" : "＋ ") + label}
        triggerLabel={label} triggerClassName={linked.length ? "ghost-button" : "button"}
        eyebrow={client} title={label} modalClassName="grupo-modal">
        <GroupPicker {...props} close={() => setOpen(false)} />
      </RowModal>
    </div>
    {linked.map(item => <div key={item.key} className="grupo-fila">
      <Summary item={item} /><Link className="table-link" href={item.href}>Ver ficha</Link>
    </div>)}
  </section>;
}
