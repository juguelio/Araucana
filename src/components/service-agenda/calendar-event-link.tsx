"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CalendarEvent, EventFact } from "@/lib/admin/calendar-event";
import { placeName, PlanIcon } from "./plan-summary";
import agenda from "./agenda.module.css";
import month from "./month.module.css";
import styles from "./event-dialog.module.css";

const ServiceCrewButton = dynamic(() => import("@/components/asignar-flota/service-crew-button").then(mod => mod.ServiceCrewButton),
  { loading: () => <span role="status">Cargando asignación…</span> });

const paths = {
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  people: "M15 20v-1.5A4.5 4.5 0 0 0 10.5 14h-4A4.5 4.5 0 0 0 2 18.5V20M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a4.5 4.5 0 0 1 4 4.5v1",
  edit: "m16 4 4 4M4 20l4.7-1L21 6.7a1.5 1.5 0 0 0 0-2.1l-1.6-1.6a1.5 1.5 0 0 0-2.1 0L5 15.3Z",
  close: "M6 6l12 12M18 6 6 18"
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function Facts({ rows }: { rows: EventFact[] }) {
  return <dl className={styles.facts}>{rows.map(({ label, value, href }, index) =>
    <div key={index}><dt>{label}</dt><dd>{href ? <a href={href} target="_blank" rel="noreferrer">{value} ↗</a> : value}</dd></div>
  )}</dl>;
}

const dayLabel = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function DailyRoute({ plan, title, onCrewChange }: {
  plan: NonNullable<CalendarEvent["dailyPlan"]>; title: string; onCrewChange: (open: boolean) => void;
}) {
  const selected = useRef<HTMLLIElement>(null);
  const covered = plan.days.filter(day => day.vehicles.length).length;
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [plan.selected]);
  return <section aria-label="Recorrido por día">
    <div className={styles.routeHeading}>
      <h3>Recorrido por día</h3>
      <small>{covered} de {plan.days.length} días con nave</small>
    </div>
    <ol className={styles.route}>
      {plan.days.map(({ date, places, vehicles }) => {
        const active = date === plan.selected;
        return <li key={date} aria-current={active ? "date" : undefined} ref={active ? selected : undefined}>
          <time dateTime={date}>{dayLabel.format(new Date(date)).replace(/[.,]/g, "")}</time>
          <span title={places.join(" → ")} className={styles.places}>
            <PlanIcon name="place" />{places.map(placeName).join(" → ") || "Ubicación pendiente"}
          </span>
          <div className={styles.units} data-missing={!vehicles.length || undefined}>
            {vehicles.length ? vehicles.map((vehicle, i) =>
              <span key={i}><PlanIcon name="van" />{vehicle}</span>
            ) : <span>
              <PlanIcon name="van" />
              {plan.assignTripId ? <ServiceCrewButton kind="ESPECIAL" id={plan.assignTripId} day={date} title={title}
                trigger="Sin nave asignada" className={agenda.assign} onOpenChange={onCrewChange} /> : "Sin nave asignada"}
            </span>}
          </div>
        </li>;
      })}
    </ol>
  </section>;
}

function EventDetails({ data, onCrewChange, close }: {
  data: CalendarEvent; onCrewChange: (open: boolean) => void; close: () => void;
}) {
  return <>
    <div className={styles.summary}>
      <span><Icon name="calendar" /><time>{data.date}</time></span>
      <span><Icon name="time" />{data.time}</span>
      {data.passengers !== undefined && <span><Icon name="people" />
        {data.passengers === null ? "Pasajeros sin informar" : data.passengers + (data.passengers === 1 ? " pasajero" : " pasajeros")}
      </span>}
    </div>
    {data.actions?.length ? <div className={styles.actions}>
      {data.actions.map(action => <Link key={action.href} href={action.href} prefetch={false} onNavigate={close}>{action.label}</Link>)}
    </div> : null}
    {data.alerts.map(({ label, text }, i) => <div key={i} className={styles.alert}><strong>{label}</strong><p>{text}</p></div>)}
    {(data.contact || data.phone) && <div className={styles.contact}>
      <span>Contacto</span>{data.contact && <strong>{data.contact}</strong>}
      {data.phone && <a href={"tel:" + data.phone.replace(/[^+\d]/g, "")}>{data.phone}</a>}
    </div>}
    {data.dailyPlan && <DailyRoute plan={data.dailyPlan} title={data.title} onCrewChange={onCrewChange} />}
    {data.itinerary && <section>
      <h3>Itinerario</h3>
      {data.itinerary.length ? <ol className={styles.legs}>
        {data.itinerary.map((leg, i) => <li key={i}>
          <span aria-hidden="true">{i + 1}</span>
          <div><strong>{leg.title}</strong>
            {leg.schedule && <p>{leg.schedule}</p>}
            {!!leg.stops.length && <ul aria-label="Paradas">{leg.stops.map((stop, j) => <li key={j}>{stop}</li>)}</ul>}
            {leg.description && <p>{leg.description}</p>}
          </div>
        </li>)}
      </ol> : <p>Sin itinerario cargado.</p>}
    </section>}
    {(!data.dailyPlan || data.crew.length > 0) && <section>
      <h3>Naves y choferes</h3>
      {data.crew.length ? <ul className={styles.crew}>{data.crew.map((unit, i) => <li key={i}>
        <strong>{unit.vehicle}</strong>
        <div>{unit.driver}{unit.coDriver && <p>Segundo chofer · {unit.coDriver}</p>}</div>
        {unit.window && <small>{unit.window}</small>}
      </li>)}</ul> : !data.assignment && <p>Sin nave asignada.</p>}
      {data.assignment && <ServiceCrewButton {...data.assignment} title={data.title} className={agenda.assign}
        onOpenChange={onCrewChange} />}
      {data.companion && <p className={styles.companion}>Segunda persona · <strong>{data.companion}</strong></p>}
    </section>}
    {data.notes && <section><h3>Observaciones</h3><p>{data.notes}</p></section>}
    {data.sections.map(({ title, rows, collapsible }) => collapsible
      ? <details key={title}><summary>{title}</summary><Facts rows={rows} /></details>
      : <section key={title}><h3>{title}</h3><Facts rows={rows} /></section>)}
  </>;
}

type EventLinkTarget = { href: string; name: string; detailHref?: string };

function EventDialog({ href, name, detailHref = href + "/detalle", dismiss }: EventLinkTarget & { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const assigning = useRef(false);
  // El selector de flota vive en su propio portal. El diálogo nativo debe dejarle el foco.
  const onCrewChange = useCallback((open: boolean) => {
    if (open) dialog.current?.close();
    else if (assigning.current) dismiss();
    assigning.current = open;
  }, [dismiss]);
  const headingId = useId();
  const [data, setData] = useState<CalendarEvent | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(detailHref, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) {
          setError(response.status === 404 ? "Este servicio ya no está disponible." :
            response.status === 403 ? "Verificá tu sesión para consultar este servicio." : "No se pudo cargar el detalle.");
          return;
        }
        const detail: CalendarEvent = await response.json();
        if (!controller.signal.aborted) setData(detail);
      } catch {
        if (!controller.signal.aborted) setError("No se pudo cargar el detalle. Revisá tu conexión.");
      }
    }
    void read();
    return () => controller.abort();
  }, [detailHref, attempt]);

  function close() {
    dialog.current?.close();
    dismiss();
  }

  return <dialog ref={dialog} aria-labelledby={headingId} className={styles.dialog}
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className={styles.panel}>
      <header className={month.month}>
        <div>
          <div className={styles.eyebrow}>{data?.category ?? "Detalle del servicio"}
            {data && <span className={styles.badge} data-status={data.statusKey}><i className={month.dot} />{data.status}</span>}
          </div>
          <h2 id={headingId}>{data?.title || name}</h2>
        </div>
        <button className={styles.close} type="button" aria-label="Cerrar" onClick={close}><Icon name="close" /></button>
      </header>
      <div className={styles.content}>
        {data ? <EventDetails data={data} onCrewChange={onCrewChange} close={close} /> : error ? <div role="alert" className={styles.error}>
          <p>{error}</p>
          <button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reintentar</button>
        </div> : <p role="status" className={styles.loading}>Cargando detalle…</p>}
      </div>
      <footer>
        <Link href={href} prefetch={false} onNavigate={close}>{data?.recordLabel ?? "Ver ficha completa"}</Link>
        {data?.editLabel && <Link className={styles.edit} href={href + "/editar"} prefetch={false} onNavigate={close}>
          <Icon name="edit" />{data.editLabel}
        </Link>}
      </footer>
    </div>
  </dialog>;
}

/** La navegación normal abre el diálogo. En otra pestaña se puede abrir la ficha directamente. */
export function CalendarEventLink({ href, detailHref, name, title, statusKey, className, children }: EventLinkTarget & {
  title: string; statusKey?: string; className?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const dismiss = useCallback(() => setOpen(false), []);
  return <>
    <Link href={href} prefetch={false} className={className} data-status={statusKey} title={title}
      aria-label={title} aria-haspopup="dialog" onNavigate={event => { event.preventDefault(); setOpen(true); }}>
      {children}
    </Link>
    {open && createPortal(<EventDialog href={href} name={name} detailHref={detailHref} dismiss={dismiss} />, document.body)}
  </>;
}
