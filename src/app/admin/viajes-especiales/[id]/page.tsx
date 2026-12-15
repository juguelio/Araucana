import { groupFields, groupItems } from "@/lib/special-trips/group";
import { GroupPanel } from "../group-panel";
import { legRoute, pendingDeparture } from "@/lib/special-trips/itinerary";
import { ReceiptFile } from "@/components/receipt-file";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import {
  billingModes, legSchema, parseMoney, paymentSchema,
  pointsForLeg, statuses, tripContactLabel, tripPaymentTotals
} from "@/lib/special-trips/data";
import { parseTripLegs, planillaKindsForSpecialTrip } from "@/lib/departure-sheets/applicability";
import { listDepartureSheetsForSpecialTrip } from "@/lib/departure-sheets/repository";
import { clientFiscalText, getClient } from "@/lib/clients/referral-clients";
import { CopyFiscalButton } from "@/app/admin/clientes/copy-fiscal-button";
import { PlanillasSection } from "./planillas-section";
import { PassengerReview } from "./passenger-review";
import { isAdminRole } from "@/lib/auth/roles";
import { cadenaDeDias, cantidadDias, esDeVariosDias, estadoDelDia, etiquetaRango, etiquetaRangoLarga, motivoParaNoUnir, ultimoDia } from "@/lib/special-trips/rango";
import { dateOnly, localInput } from "@/lib/special-trips/data";
import { unirViajesAction } from "../unir-actions";
import { CobrosDelViaje } from "../cobros-del-viaje";
import { claveDeCobro, comprobantesDe, type ComprobanteGuardado } from "@/lib/accounting/attachments";
import { MonedaDelCobro } from "@/components/moneda-del-cobro";
import { marcarViajePagadoAction } from "../actions";
import { TripCancellation } from "../trip-cancellation";
import { PedidoWebDelViaje } from "./pedido-web";
import { getTripRecord, horaTramo, shortDateTime } from "./trip-record";
import "./ficha.css";

const dateFormat = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });

const capitalizar = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const tonoEstado: Record<string, string> = { PENDING: "atencion", CONFIRMED: "ok", COMPLETED: "normal", CANCELLED: "normal" };
const paises: Record<string, string> = { AR: "Argentina", CL: "Chile", AR_CL: "Argentina y Chile" };

export default async function TripPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ guardado?: string; planilla?: string; aviso?: string; cobro?: string; cancelado?: string }> }) {
  const user = await getCurrentReservationsUserOrRedirect();
  const [{ id }, { guardado, planilla, aviso, cobro, cancelado }] = await Promise.all([params, searchParams]);
  const trip = await getTripRecord(id);
  if (!trip) notFound();
  const { voucherParent, voucherLinks } = await prisma.specialTrip.findUniqueOrThrow({
    where: { id }, select: {
      voucherParent: { select: { parent: { select: { id: true, client: true } } } },
      voucherLinks: { select: groupFields }
    }
  });
  const linked = groupItems(voucherLinks);
  const fiscalClient = await getClient(prisma, trip.client);
  const legs = z.array(legSchema).safeParse(trip.legs).data ?? [];
  // Varios días: el viaje figura en cada día del rango. Y si la planilla lo cargó un renglón por día
  // (mismo cliente, mismo servicio, días seguidos), se ofrece unirlo.
  const hoy = dateOnly(localInput(new Date()).slice(0, 10))!;
  const variosDias = esDeVariosDias(trip);
  const estadoHoy = estadoDelDia(trip, hoy);
  const vecinos = trip.status === "CANCELLED" ? [] : await prisma.specialTrip.findMany({
    where: {
      id: { not: trip.id }, status: { not: "CANCELLED" },
      client: { equals: trip.client.trim(), mode: "insensitive" },
      serviceDate: { gte: new Date(+trip.serviceDate - 62 * 86_400_000), lte: new Date(+ultimoDia(trip) + 62 * 86_400_000) }
    },
    select: { id: true, client: true, destinationSearch: true, serviceDate: true, endDate: true, status: true, totalCents: true, payments: true, _count: { select: { assignments: true, departureSheets: true } } }
  });
  const cadena = cadenaDeDias({ ...trip, _count: { assignments: trip.assignments.length, departureSheets: 0 } }, vecinos as typeof vecinos);
  const noUnir = cadena.length ? motivoParaNoUnir(cadena.slice(1).map((t) => ({
    totalCents: t.totalCents, payments: t.payments, assignments: t._count.assignments, planillas: t._count.departureSheets, client: t.client
  }))) : null;
  const cadenaRango = cadena.length ? { serviceDate: cadena[0].serviceDate, endDate: cadena.reduce((max, t) => +ultimoDia(t) > +max ? ultimoDia(t) : max, ultimoDia(cadena[0])) } : null;
  // Naves que quedan libres antes de que el viaje vuelva: el tablero las mostraría disponibles.
  const ultimoDiaClave = ultimoDia(trip).toISOString().slice(0, 10);
  const navesCortas = variosDias && trip.status !== "CANCELLED" ? trip.assignments.filter((a) => localInput(a.startsAt).slice(0, 10) > trip.serviceDate.toISOString().slice(0, 10) || localInput(a.endsAt).slice(0, 10) < ultimoDiaClave) : [];
  const departureSheets = await listDepartureSheetsForSpecialTrip(trip.id);
  const planillaKinds = planillaKindsForSpecialTrip({
    destinationSearch: trip.destinationSearch,
    legs: parseTripLegs(trip.legs)
  });
  const payments = z.array(paymentSchema).safeParse(trip.payments).data ?? [];
  // Comprobantes de cada cobro (la foto de la transferencia): se piden acá y se pasan ya armados.
  const comprobantes = Object.fromEntries(
    (await comprobantesDe("TRIP_PAYMENT", payments.filter((p) => p.id).map((p) => claveDeCobro(trip.id, p.id!)))).entries()
  ) as Record<string, ComprobanteGuardado[]>;
  const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: trip.currency });
  const total = trip.totalCents === null ? "Por confirmar" : money.format(trip.totalCents / 100);
  const { paid, balance } = tripPaymentTotals(trip.totalCents, payments);
  const contact = tripContactLabel(trip);

  const estadoTexto = statuses[trip.status as keyof typeof statuses] ?? trip.status;
  const sinNave = trip.assignments.length === 0 && trip.status !== "CANCELLED" && trip.status !== "COMPLETED";
  const sinPrecio = trip.totalCents === null && trip.billingMode !== "INCLUDED";
  // Lo que todavía no está cargado, para no tener que recorrer la ficha buscándolo.
  const faltan = [
    sinNave ? { href: "#naves", texto: "nave y chofer" } : null,
    sinPrecio ? { href: "#facturacion", texto: "precio" } : null,
    !contact ? { href: `/admin/viajes-especiales/${id}/editar`, texto: "contacto" } : null,
    trip.passengers === null ? { href: `/admin/viajes-especiales/${id}/editar`, texto: "cantidad de pasajeros" } : null,
    legs.length === 0 ? { href: `/admin/viajes-especiales/${id}/editar`, texto: "itinerario" } : null
  ].filter((f): f is { href: string; texto: string } => f !== null);

  return (
    <AdminShell title={trip.client} eyebrow="Viaje especial" role={user.role}
      notice={aviso ? decodeURIComponent(aviso) : planilla ? decodeURIComponent(planilla) : cancelado ? "Viaje cancelado." : cobro ? "Cobro registrado." : guardado ? "Viaje guardado." : undefined}
      action={<div className="inline-actions">
        <Link className="ghost-button" href="/admin/viajes-especiales">Volver a Viajes especiales</Link>
        <Link className="ghost-button" href={`/admin/viajes-especiales/${id}/voucher`} prefetch={false}>{linked.some(i => i.active) ? "Voucher unificado" : "Voucher"}</Link>
        <Link className="ghost-button" href={`/admin/viajes-especiales/${id}/orden-de-servicio`}>Orden de servicio</Link>
        <Link className="button" href={`/admin/viajes-especiales/${id}/editar`}>Editar viaje</Link>
        {trip.status !== "CANCELLED" && <TripCancellation tripId={id} version={trip.updatedAt.toISOString()} client={trip.client} />}
      </div>}>
      {/* Cabecera: lo que se consulta de un vistazo. Los mismos datos que abajo, resumidos. */}
      <header className="viaje-cabecera">
        <div className="viaje-cabecera-fecha">
          {variosDias ? <>
            <span className="viaje-dia-semana">{cantidadDias(trip)} días{estadoHoy ? ` · ${estadoHoy}` : ""}</span>
            <strong>{capitalizar(etiquetaRangoLarga(trip))}</strong>
          </> : <>
            <span className="viaje-dia-semana">{weekdayFormat.format(trip.serviceDate)}</span>
            <strong>{capitalizar(dateFormat.format(trip.serviceDate))}</strong>
          </>}
        </div>
        <div className="viaje-cabecera-datos">
          <span className="pill pill-estado" data-tono={tonoEstado[trip.status] ?? "normal"}>{estadoTexto}</span>
          <span className="viaje-dato"><strong>{trip.passengers ?? "—"}</strong> pasajeros</span>
          <span className="viaje-dato"><strong>{total}</strong></span>
          {trip.contactName || trip.contactPhone ? (
            <span className="viaje-dato viaje-contacto">
              {trip.contactName}{trip.contactName && trip.contactPhone ? " · " : ""}
              {trip.contactPhone ? <a href={`tel:${trip.contactPhone.replace(/[^+\d]/g, "")}`}>{trip.contactPhone}</a> : null}
            </span>
          ) : trip.contact ? <span className="viaje-dato viaje-contacto">{trip.contact}</span> : null}
        </div>
        {trip.status === "CANCELLED" ? (
          <p><strong>Motivo de cancelación</strong> · {trip.cancellationReason ?? "Sin motivo registrado"}</p>
        ) : faltan.length > 0 ? (
          <p className="viaje-faltan">
            <span>Falta:</span>
            {faltan.map((f, i) => (
              <Link key={f.texto} href={f.href}>{f.texto}{i < faltan.length - 1 ? "," : ""}</Link>
            ))}
          </p>
        ) : null}
      </header>

      {voucherParent ? <p className="plain-card admin-section">Viaje principal · <Link className="table-link"
        href={`/admin/viajes-especiales/${voucherParent.parent.id}`}>{voucherParent.parent.client}</Link></p>
        : <GroupPanel id={id} client={trip.client} passengers={trip.passengers} linked={linked} cancelled={trip.status === "CANCELLED"} />}

      {cadena.length > 1 && cadenaRango ? (
        <section className="plain-card admin-section viaje-unir" aria-label="Mismo viaje cargado por día">
          <h2>¿Es un solo viaje de {cantidadDias(cadenaRango)} días?</h2>
          <p>
            La planilla lo cargó un renglón por día: {cadena.length} viajes de <strong>{trip.client}</strong> con el mismo servicio,{" "}
            {etiquetaRangoLarga(cadenaRango).replace(/^Del /, "del ")}.
            {" "}Si es el mismo viaje, unilo y va a figurar como un bloque en cada día, con la nave y el chofer ocupados todo el período.
          </p>
          <ul className="viaje-unir-dias">{cadena.map((t) => (
            <li key={t.id} aria-current={t.id === trip.id ? "true" : undefined}>
              {t.id === trip.id ? <strong>{etiquetaRango({ serviceDate: t.serviceDate }, hoy)} (este)</strong> : <Link href={`/admin/viajes-especiales/${t.id}`}>{etiquetaRango({ serviceDate: t.serviceDate }, hoy)}</Link>}
            </li>
          ))}</ul>
          {noUnir ? <p className="viaje-unir-no">No se une solo: {noUnir.charAt(0).toLowerCase() + noUnir.slice(1)} Si igual es un único viaje, cargá la vuelta en el primero y cancelá los otros.</p> : (
            <form action={unirViajesAction}>
              {cadena.map((t) => <input key={t.id} type="hidden" name="ids" value={t.id} />)}
              <button className="button" type="submit">Unir en un viaje · {etiquetaRangoLarga(cadenaRango).replace(/^Del /, "del ")}</button>
              <p className="muted">El primer día conserva su importe y sus datos. Los demás viajes quedan cancelados por la unión y sus filas de la planilla pasan al primer viaje.</p>
            </form>
          )}
        </section>
      ) : null}

      <div className="viaje-columnas">
        <div className="viaje-principal">
          {trip.agencyLink && <PassengerReview tripId={id} reference={trip.agencyLink.reference}
            agency={trip.agencyLink.integration.agencyName} passengers={trip.passengers} changes={trip.agencyLink.changes}
            canReview={isAdminRole(user.role)} />}
          <PedidoWebDelViaje trip={trip} legs={legs} />
          <section className="plain-card admin-section" id="itinerario">
            <h2>Itinerario</h2>
            {legs.length ? (
              <ol className="viaje-tramos">
                {legs.map((leg, index) => (
                  <li key={index} className="viaje-tramo">
                    <span className="viaje-tramo-numero" aria-hidden="true">{index + 1}</span>
                    <div className="viaje-tramo-cuerpo">
                      <h3>{legRoute(leg) || `Tramo ${index + 1}`}</h3>
                      <p className="viaje-tramo-meta">
                        {leg.departure ? <span>Sale {horaTramo(leg.departure)}</span> : leg.departureDate && <span>{pendingDeparture(leg)}</span>}
                        {leg.arrival ? <span>{leg.legKind === "outing" ? "Regresa" : "Llega"} {horaTramo(leg.arrival)}</span> : null}
                        {leg.country !== "AR" ? <span>{paises[leg.country] ?? leg.country}</span> : null}
                        {leg.included ? <span>Incluido</span> : null}
                      </p>
                      {pointsForLeg(leg).length > 0 ? (
                        <ul className="viaje-puntos" aria-label="Puntos intermedios">{pointsForLeg(leg).map((point, pointIndex) => {
                          const amount = parseMoney(point.amount);
                          return <li key={pointIndex}>
                            {point.name}{point.date ? ` · ${point.date.split("-").reverse().join("/")}` : ""}
                            {amount === null ? "" : ` · ${money.format(amount / 100)}`}
                          </li>;
                        })}</ul>
                      ) : null}
                      {leg.description ? <p className="viaje-tramo-descripcion">{leg.description}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">{trip.destinationSearch.replaceAll("\n", " · ") || "Sin itinerario cargado."}</p>}
            {trip.notes ? <p className="viaje-notas"><strong>Notas:</strong> {trip.notes}</p> : null}
          </section>

          <PlanillasSection tripId={trip.id} sheets={departureSheets} kinds={planillaKinds} />

          {trip.sources.length > 0 ? <section className="plain-card admin-section">
            <h2>Filas de origen</h2>
            <p className="muted">De dónde salió este viaje en la planilla importada.</p>
            {trip.sources.map((source) => <details key={source.id} className="viaje-origen">
              <summary>{source.sheet} · fila {source.row}</summary>
              {Array.isArray(source.issues) && source.issues.map((issue, index) => <p key={index}>{String(issue)}</p>)}
              {Array.isArray(source.original) && <p className="muted">{source.original.map((cell) => String(cell ?? "")).join(" · ")}</p>}
            </details>)}
          </section> : null}
        </div>

        <aside className="viaje-lateral">
          <section className="plain-card admin-section" id="naves" data-falta={sinNave || undefined}>
            <h2>Naves y choferes</h2>
            {navesCortas.length ? <p className="viaje-aviso-naves">
              {navesCortas.map((a) => a.vehicle.name).join(", ")} no {navesCortas.length === 1 ? "queda ocupada" : "quedan ocupadas"} los {cantidadDias(trip)} días del viaje: en el tablero {navesCortas.length === 1 ? "aparece libre" : "aparecen libres"} mientras está afuera.{" "}
              <Link className="table-link" href={`/admin/viajes-especiales/${id}/editar`}>Corregir</Link>
            </p> : null}
            {trip.assignments.length ? <ul className="viaje-asignaciones">{trip.assignments.map((assignment) => (
              <li key={assignment.id}>
                <strong>{assignment.vehicle.name}</strong>
                <span>{assignment.driver?.name ?? assignment.driver?.email ?? "Sin chofer"}</span>
                {assignment.coDriver && <span className="muted">2.º chofer · {assignment.coDriver.name ?? assignment.coDriver.email}</span>}
                <span className="muted">{shortDateTime.format(assignment.startsAt)} → {shortDateTime.format(assignment.endsAt)}</span>
              </li>
            ))}</ul> : (
              <p className="muted">
                Sin nave asignada.{sinNave ? <> <Link className="table-link" href={`/admin/viajes-especiales/${id}/editar`}>Asignar</Link></> : null}
              </p>
            )}
          </section>

          {fiscalClient ? (
            <section className="plain-card admin-section" id="cliente-fiscal">
              <h2>Cliente</h2>
              <div className="summary-list viaje-resumen">
                <div><span>Ficha</span><strong>{fiscalClient.legalName || fiscalClient.name}</strong></div>
                {fiscalClient.cuit ? <div><span>CUIT</span><strong>{fiscalClient.cuit}</strong></div> : null}
                {fiscalClient.taxCondition ? <div><span>Condición fiscal</span><strong>{fiscalClient.taxCondition}</strong></div> : null}
                {fiscalClient.fiscalAddress ? <div><span>Domicilio fiscal</span><strong>{fiscalClient.fiscalAddress}</strong></div> : null}
                {fiscalClient.email ? <div><span>Email</span><strong>{fiscalClient.email}</strong></div> : null}
                {fiscalClient.phone ? <div><span>Teléfono</span><strong>{fiscalClient.phone}</strong></div> : null}
                {fiscalClient.contactName ? <div><span>Contacto</span><strong>{fiscalClient.contactName}</strong></div> : null}
              </div>
              <div className="inline-actions">
                <CopyFiscalButton text={clientFiscalText(fiscalClient)} />
                <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(fiscalClient.name)}`}>Editar ficha</Link>
              </div>
            </section>
          ) : null}

          <section className="plain-card admin-section" id="facturacion" data-falta={sinPrecio || undefined}>
            <h2>Facturación</h2>
            <div className="summary-list viaje-resumen">
              <div><span>Modalidad</span><strong>{billingModes[trip.billingMode as keyof typeof billingModes] ?? trip.billingMode}</strong></div>
              <div><span>Total</span><strong>{total}</strong></div>
              <div><span>{payments.some(payment => payment.appliedAmount) ? "Aplicado al saldo" : "Cobrado"}</span><strong>{money.format(paid / 100)}</strong></div>
              <div><span>{balance !== null && balance < 0 ? "Saldo a favor" : "Saldo pendiente"}</span><strong>{balance === null ? "Por determinar" : money.format(Math.abs(balance) / 100)}</strong></div>
              {trip.paymentStatus ? <div><span>Nota de pago</span><strong>{trip.paymentStatus}</strong></div> : null}
              {trip.supplier ? <div><span>Proveedor</span><strong>{trip.supplier}</strong></div> : null}
              {trip.invoice ? <div><span>Factura</span><strong>{trip.invoice}{trip.invoiceDate ? ` · ${dateFormat.format(trip.invoiceDate)}` : ""}</strong></div> : null}
            </div>
            <CobrosDelViaje
                viaje={{
                  id: trip.id, currency: trip.currency, status: trip.status, billingMode: trip.billingMode,
                  totalCents: trip.totalCents, payments: trip.payments
                }}
                hoy={hoy.toISOString().slice(0, 10)}
                permiteBorrarComprobante={isAdminRole(user.role)}
                comprobantes={comprobantes}
                volver={`/admin/viajes-especiales/${trip.id}`}
            />
            {trip.status !== "CANCELLED" && trip.billingMode !== "INCLUDED" && balance !== null && balance > 0 ? (
              <form action={marcarViajePagadoAction} className="viaje-marcar-pagado">
                <input type="hidden" name="id" value={trip.id} />
                <input type="hidden" name="operationId" value={randomUUID()} />
                <input type="hidden" name="date" value={hoy.toISOString().slice(0, 10)} />
                <MonedaDelCobro currency={trip.currency} />
                <label>
                  Forma de pago del saldo
                  <select name="method" defaultValue="Efectivo">
                    <option>Efectivo</option>
                    <option>Transferencia</option>
                    <option>Tarjeta</option>
                    <option>Otro</option>
                  </select>
                </label>
                <ReceiptFile name="receipt" label="Comprobante del saldo (opcional)" required={false} />
                <button className="button" type="submit">Marcar todo el saldo como pagado · {money.format(balance / 100)}</button>
              </form>
            ) : null}

          </section>
        </aside>
      </div>
    </AdminShell>
  );
}
