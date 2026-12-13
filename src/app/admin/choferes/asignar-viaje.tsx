"use client";

import { useFinDeLista } from "@/components/admin-list/scroll-continuo";
import { TemporalField } from "@/components/temporal/temporal-field";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ServiceCrewButton, type FleetKind } from "@/components/asignar-flota/service-crew-button";
import { SelectorNaveYChofer, type NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import { FleetConflictWarning } from "@/app/admin/fleet-assignment-form";
import { RowModal } from "@/app/admin/reservas/row-modal";
import type { PendingTrip } from "@/lib/driver/assign-trip-types";

import { asignarViajeAction, cargarViajesPendientes } from "./asignar-viaje-action";

type Props = { dia: string; fechaTexto: string; driverId: string; nombre: string; origen: "listado" | "ficha" | "calendario"; vista?: "mensual" | "semanal" };
const clave = (trip: PendingTrip) => `${trip.day}:${trip.kind}:${trip.id}`;
const normalizar = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").trim();
const rubroPorTipo = {
  airport: "Aeropuerto", private: "Aeropuerto", schedule: "Servicio público",
  special: "Viajes especiales", school: "Concesiones", chapelco: "Chapelco"
} satisfies Record<PendingTrip["kind"], string>;

const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function detalle(viaje: PendingTrip) {
  const conHora = viaje.kind === "airport" || viaje.kind === "private";
  return [viaje.day.split("-").reverse().join("/"), conHora ? hora.format(viaje.startsAt) : null, viaje.detail].filter(Boolean).join(" · ");
}

const kind = { schedule: "RUTA", airport: "AEROPUERTO", private: "AEROPUERTO", chapelco: "CHAPELCO", school: "CONCESION", special: "ESPECIAL" } satisfies Record<PendingTrip["kind"], FleetKind>;

export function FlotaDelViajeAsignado({ query, day }: { query: Record<string, string | string[] | undefined>; day: string }) {
  const tipo = query.flota;
  const id = query.servicio;
  if (typeof tipo !== "string" || !Object.hasOwn(kind, tipo) || typeof id !== "string" || !id) return null;
  const servicio = tipo as PendingTrip["kind"];
  return <ServiceCrewButton kind={kind[servicio]} day={day} id={id} privateId={typeof query.privada === "string" ? query.privada : undefined}
    title={rubroPorTipo[servicio]} trigger="Sumar otra nave" />;
}

export function AsignarViaje(props: Props) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [opciones, setOpciones] = useState<Awaited<ReturnType<typeof cargarViajesPendientes>> | null>(null);
  const [cargando, iniciarCarga] = useTransition();
  function cargar() {
    iniciarCarga(async () => {
      try {
        setOpciones(await cargarViajesPendientes(props.dia, props.origen === "calendario"));
      } catch {
        setOpciones(null);
      }
    });
  }
  function abrir(abierto: boolean) {
    setOpen(abierto);
    if (abierto) cargar();
  }
  function mostrarAsignacion(trip: PendingTrip) {
    const day = trip.day;
    setOpen(false);
    const params = new URLSearchParams({ dia: day, notice: "Viaje asignado al chofer con la nave elegida." });
    if (props.origen === "calendario") {
      params.set("vista", props.vista ?? "semanal");
      router.push(`/admin/choferes/calendario?${params}#agenda`);
      router.refresh();
      return;
    }
    params.set("flota", trip.kind);
    params.set("servicio", trip.flightId ?? trip.id);
    if (trip.kind === "private") params.set("privada", trip.id);
    const destino = props.origen === "listado" ? "/admin/choferes" : `/admin/choferes/${props.driverId}/actividad`;
    router.push(`${destino}?${params}`);
  }
  return (
    <RowModal trigger="Asignar viaje" triggerLabel={`Asignar viaje a ${props.nombre}`}
      triggerClassName="ghost-button choferes-asignar" modalClassName="asignar-flota-modal jornada-modal" eyebrow={props.fechaTexto}
      title={`Asignar viaje a ${props.nombre}`} open={open} onOpenChange={abrir}>
      {open && (cargando
        ? <p role="status">Buscando viajes sin nave…</p>
        : opciones ? <ElegirViaje {...props} {...opciones} onSaved={mostrarAsignacion} />
        : <div><p role="alert">No se pudieron cargar los viajes.</p><button type="button" className="ghost-button" onClick={cargar}>Reintentar</button></div>)}
    </RowModal>
  );
}

type AlGuardar = { onSaved: (trip: PendingTrip) => void };

function ElegirViaje({ dia, driverId, nombre, origen, viajes, naves, onSaved }: Props & { viajes: PendingTrip[]; naves: NaveOpcion[] } & AlGuardar) {
  const [elegido, elegir] = useState<PendingTrip | null>(null);
  if (!viajes.length) return <p role="status">No hay viajes pendientes de nave {origen === "calendario" ? "para el" : "desde el"} {dia.split("-").reverse().join("/")}.</p>;
  return <>
    <div hidden={elegido !== null}>
      <BuscarViaje dia={dia} soloDia={origen === "calendario"} viajes={viajes} onElegir={elegir} />
    </div>
    {elegido && <div className="jornada-pasos">
      <div className="jornada-elegido"><div><strong>{elegido.title}</strong><br /><small>{elegido.service} · {detalle(elegido)}</small></div>
        <button type="button" className="jornada-cambiar" onClick={() => elegir(null)}>Cambiar viaje</button>
      </div>
      <ElegirNave viaje={elegido} driverId={driverId} nombre={nombre} naves={naves} onSaved={onSaved} />
    </div>}
  </>;
}

type SelectorDeViajes = { viajes: PendingTrip[]; onElegir: (viaje: PendingTrip) => void };

function BuscarViaje({ dia, soloDia, viajes, onElegir }: SelectorDeViajes & { dia: string; soloDia: boolean }) {
  const [buscar, setBuscar] = useState("");
  const [fecha, setFecha] = useState("");
  const consulta = normalizar(buscar);
  const porRubro = new Map<string, PendingTrip[]>();
  for (const viaje of viajes) {
    if (fecha && viaje.day !== fecha) continue;
    const rubro = rubroPorTipo[viaje.kind];
    if (consulta && !normalizar(`${viaje.title} ${viaje.service} ${detalle(viaje)} ${rubro}`).includes(consulta)) continue;
    const grupo = porRubro.get(rubro);
    if (grupo) grupo.push(viaje);
    else porRubro.set(rubro, [viaje]);
  }
  const grupos = [...porRubro].sort(([a], [b]) => a.localeCompare(b, "es"));
  return <section className="jornada-paso">
    <h3>Viajes sin nave</h3>
    {!soloDia && <TemporalField label="Filtrar por día" className="jornada-fecha" kind="date" value={fecha} min={dia} onValueChange={setFecha} />}
    <input type="search" className="jornada-buscar" aria-label="Buscar viaje" placeholder="Buscar por recorrido, servicio u horario"
      autoFocus value={buscar} onChange={(e) => setBuscar(e.target.value)} />
    {grupos.length ? <div className="jornada-rubros" key={`${fecha}:${consulta}`}>
      {grupos.map(([rubro, pendientes]) => <ViajesDelRubro key={rubro} rubro={rubro} viajes={pendientes}
        abiertoAlInicio={Boolean(consulta || fecha) || grupos.length === 1} onElegir={onElegir} />)}
    </div> : <p role="status">Ningún viaje coincide con la búsqueda.</p>}
  </section>;
}

function ViajesDelRubro({ rubro, viajes, abiertoAlInicio, onElegir }: SelectorDeViajes & { rubro: string; abiertoAlInicio: boolean }) {
  const [limite, setLimite] = useState(40);
  const cargar = () => setLimite(limite + 40);
  const fin = useFinDeLista(viajes.length > limite ? limite : undefined, cargar);
  return <details className="jornada-rubro" open={abiertoAlInicio}>
    <summary>{rubro} <small>{viajes.length} {viajes.length === 1 ? "viaje" : "viajes"}</small></summary>
    <ul className="jornada-opciones" aria-label={rubro}>
      {viajes.slice(0, limite).map((viaje) => <li key={clave(viaje)}>
        <button type="button" className="jornada-opcion" onClick={() => onElegir(viaje)}>
          <strong>{viaje.title}</strong><small>{viaje.kind === "private" && "Privado · "}{detalle(viaje)}</small>
        </button>
      </li>)}
    </ul>
    {viajes.length > limite && <span ref={fin}><button type="button" className="ghost-button" onClick={cargar}>Ver más viajes</button></span>}
  </details>;
}

function ElegirNave({ viaje, driverId, nombre, naves, onSaved }: Pick<Props, "driverId" | "nombre"> & { viaje: PendingTrip; naves: NaveOpcion[] } & AlGuardar) {
  const [estado, enviar, guardando] = useActionState(async (_previo: unknown, form: FormData) => {
    const resultado = await asignarViajeAction(form);
    if ("saved" in resultado) onSaved(viaje);
    return resultado;
  }, null);
  return <form action={enviar}>
    <input type="hidden" name="kind" value={viaje.kind} />
    <input type="hidden" name="id" value={viaje.id} />
    <input type="hidden" name="day" value={viaje.day} />
    <fieldset className="jornada-pasos" disabled={guardando}>
      <SelectorNaveYChofer servicio={viaje.title} naves={naves} choferActual={driverId}
        choferes={[{ id: driverId, label: nombre, email: "" }]} boton="Asignar viaje" requireDriver />
      {estado && "error" in estado && <p className="form-alert error" role="alert">{estado.error}</p>}
      {estado && "conflicts" in estado && <FleetConflictWarning {...estado} />}
    </fieldset>
  </form>;
}
