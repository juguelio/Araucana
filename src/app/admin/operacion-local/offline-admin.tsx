"use client";

import { useEffect, useState } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { proofNumber, type OfflineOperation } from "@/lib/admin-offline/contracts";
import type { DeviceOperation } from "@/lib/admin-offline/device";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import { AirportPanel, CapacityNotices, type AirportRow } from "./aeropuerto";
import { CashPanel, DeparturesPanel } from "./caja-y-salidas";
import { Field, money, SpecialForm } from "./formularios";
import { ReservationForm } from "./reserva-form";
import { useOfflineAdmin } from "./use-offline-admin";

const tabs = [
  { key: "aeropuerto", label: "Aeropuerto" },
  { key: "reservas", label: "Reservas" },
  { key: "especiales", label: "Viajes especiales" },
  { key: "caja", label: "Caja" },
  { key: "salidas", label: "Salidas del día" },
  { key: "sincronizacion", label: "Sincronización" }
] as const;

type Tab = typeof tabs[number]["key"];
type Print = { mode: "proof"; row: DeviceOperation } | { mode: "order" | "signs"; rows: AirportRow[]; day: string };

const ar = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Salta" });

function currentTab(): Tab {
  const hash = location.hash.slice(1);
  return tabs.find(item => item.key === hash)?.key ?? "aeropuerto";
}

function title(operation: OfflineOperation) {
  const command = operation.command;
  switch (command.kind) {
    case "airport": return `Aeropuerto · ${command.passenger.firstName} ${command.passenger.lastName}`;
    case "reservation": return `Servicio Público · ${command.passenger.firstName} ${command.passenger.lastName}`;
    case "special": return `Viaje especial · ${command.client}`;
    case "expense": return `Egreso · ${money(command.amountCents, "ARS")}`;
    case "special-payment": case "payment": return `Cobro · ${money(command.amountCents, command.currency)}`;
    case "crew": return "Cambio de nave o chofer";
    case "airport-add-vehicle": return "Refuerzo de Aeropuerto";
    case "regular-add-vehicle": return "Refuerzo de Servicio Público";
    case "airport-pickup": return "Verificación de retiro";
    case "airport-order-passenger": return "Orden o nave de pasajero";
    case "airport-flight-new": return `Alta de vuelo · ${command.number}`;
    case "airport-flight-edit": return "Cambio de vuelo";
    case "airport-group": return "Cambio de recorrida de Aeropuerto";
  }
}

function hasProof(row: DeviceOperation) {
  return ["airport", "reservation", "special"].includes(row.operation.command.kind);
}

function Proof({ row, snapshot }: { row: DeviceOperation; snapshot: OfflineSnapshot }) {
  const command = row.operation.command;
  return <article className="local-print-proof">
    <h1>Araucana · Reserva confirmada</h1>
    <p>{title(row.operation)}</p>
    <p>Referencia {proofNumber(row.operation.id)}</p>
    <p>Registrada {ar.format(new Date(row.operation.occurredAt))}</p>
    {command.kind === "airport" && <>
      <p>{command.passengerCount} pasajeros</p>
      {command.legs.map((leg, index) => {
        const flight = snapshot.flights.find(item => item.id === leg.flightId);
        return <section key={leg.flightId}><h2>{flight?.number ?? "Traslado"}{flight && ` · ${flight.day} · ${flight.direction === "ARRIVAL" ? "Arribo" : "Partida"}`}</h2>
          <p>{leg.address}{leg.pickupPending && " · Punto de retiro por verificar"}</p>
          <p>Precio final {money(leg.totalCents, leg.currency)}</p>
          {row.result?.records?.[index]?.shortCode && <p>Código {row.result.records[index].shortCode}</p>}
        </section>;
      })}
    </>}
    {command.kind === "reservation" && <>
      <p>{command.passengerCount} pasajeros · {money(command.totalCents, command.currency)}</p>
      {snapshot.schedules.filter(item => item.id === command.scheduleId).map(item =>
        <p key={item.id}>{command.boardingStop ?? item.route.from} → {command.dropoffStop ?? item.route.to} · {ar.format(new Date(item.departureAt))}</p>)}
      <p>El boleto numerado se emite al sincronizar la reserva.</p>
    </>}
    {command.kind === "special" && <p>{command.serviceDate} · {command.passengers} pasajeros · {money(command.totalCents, command.currency)}</p>}
    <small>{row.state === "synced" ? "Sincronizada" : "Guardada en la computadora de la oficina"}</small>
  </article>;
}

const status = { pending: "Por sincronizar", review: "Requiere revisión", synced: "Sincronizada", resolved: "Revisión cerrada" };

function History({ operations, print, changeReview, retryAttachment }: {
  operations: DeviceOperation[]; print: (row: DeviceOperation) => void;
  changeReview: (row: DeviceOperation, state: "pending" | "resolved") => Promise<void>;
  retryAttachment: (row: DeviceOperation) => Promise<void>;
}) {
  return <section className="local-card">
    <h2>Operaciones de este equipo</h2>
    {!operations.length && <p>Todavía no hay operaciones guardadas.</p>}
    {[...operations].reverse().map(row => <details key={row.operation.id} className="local-record" open={row.state === "review" || undefined}>
      <summary>{title(row.operation)} · <span className={row.state === "review" ? "local-error" : ""}>{status[row.state]}</span></summary>
      <p>{ar.format(new Date(row.operation.occurredAt))}</p>
      {row.error && <p className="local-error">{row.error}</p>}
      {row.attachment && <p>{row.attachment.file.name} · {row.attachment.error ?? "Comprobante por subir"}</p>}
      {row.attachmentUploaded && <p>Comprobante adjuntado.</p>}
      {row.result?.records?.map(item => <p key={item.id}>
        {item.code && <a href={`/admin/reservas/${item.code}`}>{item.shortCode ?? "Reserva sincronizada"} · Abrir en el panel</a>}
        {item.review && <> · {item.review}</>}
      </p>)}
      <div className="local-actions">
        {row.attachment?.error && <button className="ghost-button" type="button" onClick={() => void retryAttachment(row)}>Reintentar archivo</button>}
        {hasProof(row) && <button className="ghost-button" type="button" onClick={() => print(row)}>Imprimir comprobante</button>}
        {row.state === "review" && <>
          <button className="ghost-button" type="button" onClick={() => void changeReview(row, "pending")}>Reintentar</button>
          <button className="ghost-button" type="button" onClick={() => void changeReview(row, "resolved")}>Marcar revisión resuelta</button>
        </>}
      </div>
    </details>)}
  </section>;
}

function ReservationList({ snapshot }: { snapshot: OfflineSnapshot }) {
  const [day, setDay] = useState(snapshot.today);
  const [query, setQuery] = useState("");
  const rows = snapshot.reservations.filter(row => row.day === day &&
    [row.name, row.code, row.phone, row.label].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="local-card">
    <h2>Reservas de la última copia</h2>
    <div className="local-grid">
      <TemporalField kind="date" label="Día de las reservas" value={day} min={snapshot.today} max={snapshot.readyThrough} onValueChange={setDay} />
      <Field label="Buscar pasajero o código"><input value={query} onChange={event => setQuery(event.currentTarget.value)} /></Field>
    </div>
    {rows.map(row => <div key={row.id} className="local-record">{row.code} · {row.name} · {row.label} · {row.size} pax</div>)}
    {!rows.length && <p>La copia de ese día no tiene reservas que coincidan.</p>}
  </section>;
}

export function OfflineAdmin() {
  const device = useOfflineAdmin();
  const { snapshot, operations } = device;
  const [tab, setTab] = useState<Tab>("aeropuerto");
  const [last, setLast] = useState<string>();
  const [printJob, setPrintJob] = useState<Print>();
  useEffect(() => {
    setTab(currentTab());
    const onTab = () => setTab(currentTab());
    window.addEventListener("hashchange", onTab);
    return () => window.removeEventListener("hashchange", onTab);
  }, []);
  const pending = operations.filter(row => row.state === "pending" || (row.state === "synced" && row.attachment && !row.attachment.error)).length;
  const review = operations.filter(row => row.state === "review" || row.attachment?.error || row.result?.records?.some(record => record.review)).length;
  const lastRow = operations.find(row => row.operation.id === last);
  const print = (job: Print) => {
    setPrintJob(job);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
  };
  return <main className="local-admin">
    <header className="local-header">
      <div><p className="local-brand">Araucana</p><h1>Administración</h1></div>
      <a className="ghost-button" href="/admin">Volver al panel</a>
    </header>
    <div className="local-status" role="status">
      <strong>{device.network === "online" ? "Con conexión" : device.network === "local" ? "Trabajando con la copia de este equipo"
        : device.network === "signed-out" ? "Iniciá sesión" : "Comprobando conexión"}</strong>
      {snapshot && <span>{device.ready ? "Equipo preparado" : "Preparando apertura sin internet"} · {snapshot.today} al {snapshot.readyThrough}
        · Copia {ar.format(new Date(snapshot.savedAt))}</span>}
      <span>{pending} por sincronizar · {review} en revisión</span>
    </div>
    {device.error && <p className="local-error" role="alert">{device.error}</p>}
    {!snapshot ? <section className="local-card">
      <h2>Preparar este equipo</h2>
      <p>Iniciá sesión con conexión para descargar las fechas de trabajo. El panel se prepara automáticamente.</p>
      <a className="button" href="/login">Iniciar sesión</a>
    </section> : <>
      <nav className="local-nav" aria-label="Módulos sin conexión">
        {tabs.filter(item => item.key !== "caja" || snapshot.actor.admin).map(item =>
          <a href={`#${item.key}`} key={item.key} aria-current={tab === item.key ? "page" : undefined}>
            {item.label}{item.key === "sincronizacion" && pending + review > 0 ? ` (${pending + review})` : ""}
          </a>)}
      </nav>
      {lastRow && hasProof(lastRow) && <div className="local-receipt">
        <strong>{title(lastRow.operation)} · Confirmada</strong>
        <span>{status[lastRow.state]}</span>
        <button className="ghost-button" type="button" onClick={() => print({ mode: "proof", row: lastRow })}>Imprimir comprobante</button>
      </div>}
      {tab === "aeropuerto" && <AirportPanel snapshot={snapshot} operations={operations} save={device.queue}
        onSaved={setLast} print={(rows, day, mode) => print({ mode, rows, day })} />}
      {tab === "reservas" && <><ReservationForm snapshot={snapshot} save={device.queue} onSaved={setLast} /><ReservationList snapshot={snapshot} /></>}
      {tab === "especiales" && <SpecialForm snapshot={snapshot} save={device.queue} onSaved={setLast} />}
      {tab === "caja" && snapshot.actor.admin && <CashPanel snapshot={snapshot} operations={operations} save={device.queue} />}
      {tab === "salidas" && <><CapacityNotices snapshot={snapshot} save={device.queue} service="regular" />
        <DeparturesPanel snapshot={snapshot} operations={operations} save={device.queue} /></>}
      {tab === "sincronizacion" && <History operations={operations} changeReview={device.changeReview} retryAttachment={device.retryAttachment}
        print={row => print({ mode: "proof", row })} />}
    </>}
    {printJob && snapshot && <div className="local-print">
      {printJob.mode === "proof" && <Proof snapshot={snapshot} row={printJob.row} />}
      {printJob.mode === "order" && <article><h1>Orden de Aeropuerto · {printJob.day}</h1>
        <p>Copia del equipo actual · {ar.format(new Date(snapshot.savedAt))}</p>
        <table><thead><tr><th>Vuelo</th><th>Pasajero</th><th>Pax</th><th>Retiro o destino</th><th>Código</th></tr></thead>
          <tbody>{printJob.rows.map(row => <tr key={row.code}><td>{row.flight}</td><td>{row.name}</td><td>{row.size}</td>
            <td>{row.address}{row.pending && " · Por verificar"}</td><td>{row.code}</td></tr>)}</tbody>
        </table></article>}
      {printJob.mode === "signs" && printJob.rows.map(row =>
        <article key={row.code} className="local-sign"><p>Araucana</p><h1>{row.name}</h1><p>{row.flight}</p></article>)}
    </div>}
  </main>;
}
