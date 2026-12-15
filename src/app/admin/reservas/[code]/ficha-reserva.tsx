import { prisma } from "@/lib/db/prisma";
import { AvisosDeLaReserva } from "./avisos";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDateTime } from "@/app/reservas/[code]/presentation";
import { AdminShell } from "@/components/admin-shell";
import { CopiarLink } from "@/components/copiar-link";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { formatShortCode } from "@/lib/booking/codes";
import { comprobanteDe, comprobantePath } from "@/lib/booking/comprobante";
import { getAdminReservationByCode } from "@/lib/booking/repository";
import { manageReservationAction } from "../actions";
import { CancelarForm } from "../cancelar-form";
import { volverACobros } from "../notices";
import { RowModal } from "../row-modal";
import { ConfirmReservationButton } from "./confirm-reservation-button";
import { EditarFicha } from "./editar/editar-ficha";
import { Dato, FichaLayout, SeccionFicha } from "./ficha-layout";
import { OperacionesDePago, pagoDeFicha, ResumenDePago } from "./ficha-pago";
import { AdicionalesYBoletos, Ocupacion, Viaje } from "./ficha-viaje";
import "../reservas.css";
import "./detalle.css";

export type RutaFicha = { params: Promise<{ code: string }>; searchParams: Promise<{ notice?: string; cobros?: string }> };

export async function FichaReserva({ params, searchParams, editar = false }: RutaFicha & { editar?: boolean }) {
  const [user, { code }, query] = await Promise.all([getCurrentReservationsUserOrRedirect(), params, searchParams]);
  const reserva = await getAdminReservationByCode(code.toUpperCase());
  if (!reserva) notFound();
  const group = reserva.airportDetails?.isPrivate ? await prisma.tripVoucherLink.findFirst({
    where: { airport: { reservationId: reserva.id } }, select: { parent: { select: { id: true, client: true } } }
  }) : null;
  const volver = volverACobros(query.cobros);
  const cobros = volver ? query.cobros : undefined;
  const contexto = cobros ? `?${new URLSearchParams({ cobros })}` : "";
  const detalle = `/admin/reservas/${reserva.code}`;
  const edicion = `${detalle}/editar${contexto}`;
  const titular = reserva.passenger;
  const nombre = `${titular.firstName} ${titular.lastName}`.trim();
  const referencia = reserva.airportDetails?.referenceName;
  const corto = formatShortCode(reserva.shortCode);
  const telefono = titular.phone.replace(/\D/g, "");
  const whatsapp = telefono ? <a className="table-link" href={`https://wa.me/${telefono}`} target="_blank" rel="noreferrer">WhatsApp al pasajero ↗</a> : null;
  const comprobante = comprobanteDe(reserva.bookingMode);
  const admin = isAdminRole(user.role);
  const pago = pagoDeFicha(reserva, admin);
  const cancelada = reserva.status === "CANCELLED";
  const puedeBorrar = admin && !pago.pagada;
  const etiquetaEstado: Record<string, string> = { CONFIRMED: "Confirmada", PENDING_PAYMENT: "Por confirmar", DOCUMENTATION_PENDING: "Documentación pendiente", CANCELLED: "Cancelada" };
  const estado = <span className="pill pill-estado" data-tono={cancelada ? "normal" : reserva.status === "CONFIRMED" ? "ok" : "atencion"}>
    {etiquetaEstado[reserva.status] ?? reserva.status}</span>;
  const ocultos = <><input type="hidden" name="code" value={reserva.code} />{cobros && <input type="hidden" name="cobros" value={cobros} />}</>;
  const acciones = <>
    <a className="ghost-button ficha-comprobante" href={comprobantePath(reserva.code, comprobante)} target="_blank" rel="noreferrer">Ver {comprobante}</a>
    <details className="ficha-mas">
      <summary className="ghost-button">Más acciones</summary>
      <div>
        {cancelada ? <form action={manageReservationAction}>
          {ocultos}<button className="ghost-button" type="submit" name="operation" value="restore">Restituir reserva</button>
        </form> : <RowModal trigger="Cancelar reserva" triggerLabel="Cancelar reserva" triggerClassName="ghost-button"
          eyebrow={corto} title="Cancelar reserva" subtitle={nombre}><CancelarForm code={reserva.code} cobros={cobros} /></RowModal>}
        {puedeBorrar && <form action={manageReservationAction}>{ocultos}<ConfirmReservationButton operation="delete" /></form>}
      </div>
    </details>
  </>;
  const historial = <>
    <dl className="ficha-datos">
      <Dato titulo="Cargada por">{reserva.creatorLabel}</Dato>
      <Dato titulo="Fecha de carga">{formatDateTime(reserva.createdAt)}</Dato>
      {!editar && <Dato titulo="Derivado por">{reserva.referredBy || "Venta directa"}</Dato>}
      {(reserva.cancellationReason || reserva.cancelledAt) && <Dato titulo="Motivo de la cancelación">{reserva.cancellationReason || "Sin motivo registrado"}</Dato>}
      {reserva.cancelledAt && <Dato titulo="Cancelada">{formatDateTime(reserva.cancelledAt)}{reserva.cancelledByName && ` · ${reserva.cancelledByName}`}</Dato>}
      {reserva.restoredAt && <Dato titulo="Restituida">{formatDateTime(reserva.restoredAt)}{reserva.restoredByName && ` · ${reserva.restoredByName}`}</Dato>}
    </dl>
    <CopiarLink url={reserva.code} rotulo="Código completo" etiquetaBoton="Copiar código" ayuda="" />
  </>;
  const ficha = {
    estado, acciones, whatsapp, historial, viaje: <Viaje reserva={reserva} editar={editar} contexto={contexto} />,
    ocupacion: <Ocupacion reserva={reserva} />, adicionales: <AdicionalesYBoletos reserva={reserva} />,
    resumenPago: <ResumenDePago reserva={reserva} estado={pago} editar={editar} />,
    operacionesPago: <OperacionesDePago reserva={reserva} estado={pago} cobros={cobros} />
  };
  return <AdminShell title={referencia || nombre} role={user.role} eyebrow={`${editar ? "Editar reserva" : "Reserva"} · ${corto}`}
    action={<Link className="ficha-volver" href={volver ?? (editar ? detalle : "/admin/reservas")}>← {volver ? "Volver a Contabilidad" : editar ? "Volver al detalle" : "Volver a reservas"}</Link>}>
    {group && <p className="ficha-aviso">Viaje principal · <Link className="table-link"
      href={`/admin/viajes-especiales/${group.parent.id}`}>{group.parent.client}</Link> · <Link className="table-link"
      href={`/admin/viajes-especiales/${group.parent.id}/voucher`}>Ver voucher del grupo</Link></p>}
    {query.notice && <p className="ficha-aviso" role="status">{query.notice}</p>}
    {editar ? <EditarFicha reserva={reserva} ficha={ficha} pago={pago} cobros={cobros} /> :
      <FichaLayout estado={estado} acciones={acciones}
        principal={<Link className="button" href={edicion}>Editar reserva</Link>}
        pago={<>{ficha.resumenPago}{ficha.operacionesPago}
          <AvisosDeLaReserva reservationId={reserva.id} code={reserva.code} confirmada={reserva.status === "CONFIRMED"} /></>}>
        <SeccionFicha id="viaje" titulo="Viaje y traslado">{ficha.viaje}</SeccionFicha>
        <SeccionFicha id="contacto" titulo="Pasajero y contacto" accion={whatsapp}>
          <dl className="ficha-datos">
            <Dato titulo={referencia ? "Referente del grupo" : "Titular"}>{admin ? <Link href={`/admin/pasajeros/${reserva.passengerProfileId}`}>{nombre}</Link> : nombre}</Dato>
            <Dato titulo="Teléfono">{titular.phone || "Sin cargar"}</Dato>
            <Dato titulo="Email">{titular.email || "Sin cargar"}</Dato>
            <Dato titulo="Documento">{titular.documentId.trim() ? `${titular.documentType} ${titular.documentId}`
              : <Link className="table-link" href={`${edicion}#documento`}>Completar documento</Link>}</Dato>
            <Dato titulo="Nacionalidad">{titular.nationality || "Sin cargar"}</Dato>
          </dl>
        </SeccionFicha>
        <SeccionFicha id="pasajeros" titulo="Pasajeros y equipaje">{ficha.ocupacion}{ficha.adicionales}</SeccionFicha>
        {admin && <Link className="table-link" href={"/admin/reservas/calificaciones?" + new URLSearchParams({ buscar: corto })}>Consultar reseña del viaje</Link>}
        <SeccionFicha id="origen" titulo="Origen e historial">{historial}</SeccionFicha>
      </FichaLayout>}
  </AdminShell>;
}
