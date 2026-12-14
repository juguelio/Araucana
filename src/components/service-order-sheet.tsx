import { AvisosAeropuerto } from "./avisos-aeropuerto";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  bloqueSinNaveAsignada,
  blockTimeLabel,
  fechaDeLaOrden,
  FILAS_LIBRES_PARA_ANOTAR,
  FILAS_PARA_VENTA_MANUAL,
  horaEnSalta,
  inicioDeRecorrida,
  lugaresDeLaOrden,
  orderTotals,
  SERVICE_ORDER_COLUMNS,
  serviceOrderRow,
  tituloDelTotal,
  asignacionDeLaOrden,
  totalesPorSentido,
  type ServiceOrderPassenger,
  type ServiceOrderBlock
} from "@/lib/airport/service-order";
import { CeldasDePasajero, CeldaPieDeLaOrden, type FilaDeLaOrden } from "./service-order-cells";
import type { AirportOfficePickup } from "@/lib/airport/office-pickup";
import { ServiceOrderMap } from "./service-order-map";
import { RecorridoEditable } from "./recorrido-editable";
import { ServicePrintSelection, type ServicePrintDocument } from "./service-print-selection";
import { CabeceraOrden } from "./service-order-header";
import "./service-order-sheet.css";

export { CabeceraOrden };

function filaDePasajero(p: ServiceOrderPassenger, date: string, panel: boolean, token: string | null): FilaDeLaOrden {
  const fila: FilaDeLaOrden = { code: p.code, copyName: p.copyName, celdas: serviceOrderRow(p) };
  if (p.amountCents <= 0 || !p.paymentOperation) return fila;

  const destino = panel ? { date, code: p.code }
    : token && p.reservationId && p.paymentOperation === "register" ? { token, reservationId: p.reservationId } : null;
  if (destino) {
    fila.pago = { destino, operation: p.paymentOperation, amountCents: p.amountCents, currency: p.currency };
  }
  return fila;
}

type ServiceOrderSheetProps = {
  date: string;
  blocks: ServiceOrderBlock[];
  /** `panel` agrega la columna «Acción» con el link a la ficha; un enlace con chofer asignado también permite registrar cobros. */
  variante: "panel" | "chofer";
  oficina?: Pick<AirportOfficePickup, "address" | "point">;
  documentoSuelto?: boolean;
  enlaceDeCobro?: { token: string; assignmentId: string; driverId: string };
  /** Botones de cada orden (imprimir, Excel, link): sólo el panel. */
  accionesDeOrden?: (block: ServiceOrderBlock) => ReactNode;
  navesPorVuelo?: Map<string, Array<{ assignmentId: string; name: string }>>;
  /** Registro del servicio en el panel. */
  pieDeOrden?: (block: ServiceOrderBlock) => ReactNode;
};

export function groupAirportPair(blocks: readonly ServiceOrderBlock[]) {
  const [primera, segunda] = blocks;
  return blocks.length === 2 && Boolean(primera?.vehicle) &&
    primera.vehicle?.vehicleId === segunda?.vehicle?.vehicleId && primera.direction !== segunda.direction;
}

/**
 * La orden de servicio como documento, compartida por la pantalla del panel y el link del chofer
 * (issue #118). Sale de los mismos `blocks` que arma el .xlsx: una sola fuente para pantalla, papel y
 * Excel. Cada bloque es una orden: un vuelo, o una nave del vuelo cuando sale con más de una.
 */
function ServiceOrderSheet({ date, blocks, variante, oficina, documentoSuelto, enlaceDeCobro, accionesDeOrden, navesPorVuelo, pieDeOrden }: ServiceOrderSheetProps) {
  const conAcciones = variante === "panel";
  const fecha = fechaDeLaOrden(date);
  const mismaHoja = groupAirportPair(blocks);

  return (
    <article className="orden" data-impresion-in-out={mismaHoja ? true : undefined}>
      <CabeceraOrden fecha={fecha} alcance={blocks.length === 1 ? "Una orden" : `${blocks.length} órdenes`}
        soloPantalla={blocks.length > 0} />

      {blocks.length === 0 ? (
        <p className="orden-vacia">No hay reservas de aeropuerto para ese día.</p>
      ) : (
        blocks.map((block) => {
          const token = enlaceDeCobro && block.vehicle?.assignmentId === enlaceDeCobro.assignmentId &&
            block.vehicle?.driverId === enlaceDeCobro.driverId ? enlaceDeCobro.token : null;
          const filas = block.passengers.map(p => filaDePasajero(p, date, conAcciones, token));
          const filasEnBlanco = block.passengers.length
            ? (block.direction === "ARRIVAL" ? FILAS_LIBRES_PARA_ANOTAR : 0)
            : (block.vehicle ? FILAS_PARA_VENTA_MANUAL : 0);
          const inicio = inicioDeRecorrida(block);
          const pasajeros = lugaresDeLaOrden(block);
          return (
          <section className="orden-bloque" key={block.key}
            id={!documentoSuelto ? `orden-${block.key.replace(/[^a-zA-Z0-9_-]+/g, "-")}` : undefined}
            data-impresion-compacta={block.passengers.length >= 20 ? true : undefined}>
            <CabeceraOrden fecha={fecha} />
            <div className="orden-bloque-cabeza">
              <h2 className="orden-bloque-titulo">
                {inicio ? (
                  <span className="orden-inicio-recorrida">
                    <span className="orden-inicio-rotulo">Inicio de recorrida</span> <strong>{inicio}</strong>
                  </span>
                ) : null}
                <span>{blockTimeLabel(block, { sinRecorrida: Boolean(inicio), sinNave: true })}</span>
                <span className="orden-nave">{asignacionDeLaOrden(block)}</span>
              </h2>
              {accionesDeOrden ? accionesDeOrden(block) : null}
            </div>
            {block.privateItinerary?.length ? <ol aria-label="Tramos del traslado privado">
              {block.privateItinerary.map((leg, i) => <li key={i}>{leg}</li>)}
            </ol> : null}
            <table className="orden-tabla">
              <thead>
                <tr>
                  {SERVICE_ORDER_COLUMNS.map((columna) => (
                    <th key={columna} data-columna={columna}>{columna}</th>
                  ))}
                  {conAcciones ? <th className="orden-acciones no-print">Acción</th> : null}
                </tr>
              </thead>
              {conAcciones && block.flightId && !block.privateOrderId ? (
                <RecorridoEditable
                  date={date}
                  flightId={block.flightId}
                  assignmentId={block.vehicle?.assignmentId ?? null}
                  editable={!bloqueSinNaveAsignada(block)}
                  naves={navesPorVuelo?.get(block.flightId) ?? []}
                  columnas={SERVICE_ORDER_COLUMNS}
                  filas={filas}
                />
              ) : (
                <tbody>
                  {filas.map((fila, parada) => (
                    <tr key={`${fila.code}-${parada}`}>
                      <CeldasDePasajero fila={fila} columnas={SERVICE_ORDER_COLUMNS} parada={parada + 1} />
                      {conAcciones ? (
                        <td className="orden-acciones no-print">
                          <Link href={`/admin/reservas/${fila.code}/editar`}>Editar</Link>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              )}
              {filasEnBlanco > 0 && (
                <tbody className="orden-ventas-manuales" data-direccion={block.direction}
                  aria-label="Ventas para completar a mano">
                  {Array.from({ length: filasEnBlanco }, (_, fila) => (
                    <tr key={fila}>
                      {SERVICE_ORDER_COLUMNS.map(columna => <td key={columna} data-columna={columna} />)}
                      {conAcciones && <td className="no-print" />}
                    </tr>
                  ))}
                </tbody>
              )}
              <tfoot>
                <tr>
                  <CeldaPieDeLaOrden colSpan={5}>
                    <div className="orden-pasajeros">
                      <span>Pasajeros {block.direction === "ARRIVAL" ? "IN" : "OUT"} <strong>{pasajeros}</strong></span>
                    </div>
                  </CeldaPieDeLaOrden>
                  <td colSpan={3}>{tituloDelTotal(block)} · {orderTotals(block.passengers)}</td>
                  {conAcciones ? <td className="no-print" /> : null}
                </tr>
              </tfoot>
            </table>
            {block.roadNote ? <p className="muted">{block.roadNote}</p> : null}
            {oficina && <ServiceOrderMap block={block} oficina={oficina} />}
            {pieDeOrden?.(block)}
          </section>
          );
        })
      )}

      {!documentoSuelto && blocks.length > 0 ? (
        <footer className="orden-total no-print">
          {totalesPorSentido(blocks).map(total => (
            <strong key={total.sentido}>Total {total.sentido} · {total.pasajeros} pasajeros · {total.importe}</strong>
          ))}
        </footer>
      ) : null}

      {!documentoSuelto ? <p className="orden-pie no-print">
        «Derivado por» es el origen que se cargó en la reserva (agencia o voucher); si la venta fue directa, va vacío.
        {(conAcciones || enlaceDeCobro) && " Para guardar un pago en el sistema, elegí la forma de pago y pulsá «Registrar cobro»."}
        En la hoja impresa podés marcar el método a mano. Las filas siguen el orden de la recorrida. En «Visualizar recorrido» se indica si se pudo calcular el camino por calles. Si el vuelo usa varios vehículos, hay una orden por vehículo. El
        botón verde «W» al lado del contacto abre el WhatsApp.
      </p> : null}
    </article>
  );
}

export function airportPrintDocument(date: string, block: ServiceOrderBlock, oficina?: ServiceOrderSheetProps["oficina"]): ServicePrintDocument {
  return {
    id: block.key,
    table: "airport",
    title: `${block.direction === "ARRIVAL" ? "IN" : "OUT"} · ${block.flightNumber}`,
    detail: [horaEnSalta(block.operationAt), block.vehicle?.name].filter(Boolean).join(" · "),
    content: <ServiceOrderSheet date={date} blocks={[block]} variante="chofer" documentoSuelto oficina={oficina} />
  };
}

export function AirportServiceOrders({ openPreview, vuelosPedidos = [], ...props }: Omit<ServiceOrderSheetProps, "documentoSuelto"> & { openPreview?: boolean; vuelosPedidos?: string[] }) {
  const { date, blocks } = props;
  return (
    <ServicePrintSelection key={JSON.stringify([date, blocks.map(block => block.key)])}
      documents={blocks.map(block => airportPrintDocument(date, block))} defaultGrouped={groupAirportPair(blocks)} preview openPreview={openPreview}>
      <AvisosAeropuerto dia={vuelosPedidos.length ? undefined : date}
        vuelos={[...vuelosPedidos, ...blocks.flatMap(block => block.flightIds)]}
        reservas={blocks.flatMap(block => block.passengers.flatMap(p => p.reservationId ? [p.reservationId] : []))} />
      <ServiceOrderSheet {...props} />
    </ServicePrintSelection>
  );
}
