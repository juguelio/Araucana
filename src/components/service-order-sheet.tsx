import type { ReactNode } from "react";
import Link from "next/link";
import {
  blockTimeLabel,
  fechaDeLaOrden,
  FILAS_PARA_VENTA_MANUAL,
  inicioDeRecorrida,
  lugaresDeLaOrden,
  plata,
  SERVICE_ORDER_COLUMNS,
  serviceOrderRow,
  tituloDelTotal,
  asignacionDeLaOrden,
  totalesPorSentido,
  type ServiceOrderBlock
} from "@/lib/airport/service-order";
import { CeldaDeLaOrden, CeldaPieDeLaOrden } from "./service-order-cells";
import { FormaDePagoEditable } from "./forma-de-pago-editable";
import { CabeceraOrden } from "./service-order-header";
import "./service-order-sheet.css";

export { CabeceraOrden };

type ServiceOrderSheetProps = {
  date: string;
  blocks: ServiceOrderBlock[];
  /** `panel` agrega la columna «Acción» con el link a la ficha; un enlace con chofer asignado también permite registrar cobros. */
  variante?: "panel" | "chofer";
  mostrarResumen?: boolean;
  enlaceDeCobro?: { token: string; assignmentId: string; driverId: string };
  /** Botones de cada orden (imprimir, Excel, link): sólo el panel. */
  accionesDeOrden?: (block: ServiceOrderBlock) => ReactNode;
  /** Reemplaza las filas de una orden, para la recorrida editable del panel. Devuelve un `<tbody>`, o nada para usar las filas de sólo lectura. */
  filasDeOrden?: (block: ServiceOrderBlock) => ReactNode;
  /** Lo que va debajo de cada orden (el mapa del recorrido del panel y del enlace del chofer). */
  pieDeOrden?: (block: ServiceOrderBlock) => ReactNode;
};

/** `id` HTML de una orden: lo usa el botón de imprimir para dejar sólo esa en el papel. */
export const idDeLaOrden = (block: ServiceOrderBlock) => `orden-${block.key.replace(/[^a-zA-Z0-9_-]+/g, "-")}`;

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
export function ServiceOrderSheet({ date, blocks, variante = "panel", mostrarResumen = true, enlaceDeCobro, accionesDeOrden, filasDeOrden, pieDeOrden }: ServiceOrderSheetProps) {
  const currency = blocks.find((bloque) => bloque.passengers.length)?.passengers[0]?.currency ?? "ARS";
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
          const filasPropias = filasDeOrden?.(block);
          const inicio = inicioDeRecorrida(block);
          const pasajeros = lugaresDeLaOrden(block);
          return (
          <section className="orden-bloque" key={block.key} id={idDeLaOrden(block)}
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
            <table className="orden-tabla">
              <thead>
                <tr>
                  {SERVICE_ORDER_COLUMNS.map((columna) => (
                    <th key={columna} data-columna={columna}>{columna}</th>
                  ))}
                  {conAcciones ? <th className="orden-acciones no-print">Acción</th> : null}
                </tr>
              </thead>
              {filasPropias ?? (
                <tbody>
                  {block.passengers.map((pasajero, parada) => (
                    <tr key={`${pasajero.code}-${parada}`}>
                      {serviceOrderRow(pasajero).map((celda, indice) => (
                        <td key={`${pasajero.code}-${indice}`} data-columna={SERVICE_ORDER_COLUMNS[indice]}>
                          {indice === 0 ? <span className="orden-parada-numero">{parada + 1}.</span> : null}
                          {indice === 0 ? " " : null}
                          {SERVICE_ORDER_COLUMNS[indice] === "Forma de pago" && pasajero.amountCents > 0 && pasajero.paymentOperation &&
                            (conAcciones || (token && pasajero.reservationId && pasajero.paymentOperation === "register")) ? (
                            <FormaDePagoEditable destino={conAcciones ? { date, code: pasajero.code } : { token: token!, reservationId: pasajero.reservationId! }}
                              operation={pasajero.paymentOperation} nombre={pasajero.name} metodo={celda}
                              amountCents={pasajero.amountCents} currency={pasajero.currency} />
                          ) : <CeldaDeLaOrden celda={celda} columna={SERVICE_ORDER_COLUMNS[indice]} copyName={pasajero.copyName} />}
                        </td>
                      ))}
                      {conAcciones ? (
                        <td className="orden-acciones no-print">
                          <Link href={`/admin/reservas/${pasajero.code}/editar`}>Editar</Link>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              )}
              {block.vehicle && !block.passengers.length && (
                <tbody className="orden-ventas-manuales" aria-label="Ventas para completar a mano">
                  {Array.from({ length: FILAS_PARA_VENTA_MANUAL }, (_, fila) => (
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
                  <td colSpan={3}>{tituloDelTotal(block)} · {plata(block.totalCents, currency)}</td>
                  {conAcciones ? <td className="no-print" /> : null}
                </tr>
              </tfoot>
            </table>
            {block.roadNote ? <p className="muted">{block.roadNote}</p> : null}
            {pieDeOrden ? pieDeOrden(block) : null}
          </section>
          );
        })
      )}

      {mostrarResumen && blocks.length > 0 ? (
        <footer className="orden-total no-print">
          {totalesPorSentido(blocks).map(total => (
            <strong key={total.sentido}>Total {total.sentido} · {total.pasajeros} pasajeros · {plata(total.monto, currency)}</strong>
          ))}
        </footer>
      ) : null}

      {mostrarResumen ? <p className="orden-pie no-print">
        «Derivado por» es el origen que se cargó en la reserva (agencia o voucher); si la venta fue directa, va vacío.
        Para guardar un pago en el sistema, elegí efectivo o transferencia y pulsá «Registrar cobro».
        En la hoja impresa podés marcar el método a mano. Las filas siguen el orden de la recorrida. En «Visualizar recorrido» se indica si se pudo calcular el camino por calles. Si el vuelo usa varios vehículos, hay una orden por vehículo. El
        botón verde «W» al lado del contacto abre el WhatsApp.
      </p> : null}
    </article>
  );
}
