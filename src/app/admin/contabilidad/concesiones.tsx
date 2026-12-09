/**
 * «Concesiones» en Contabilidad (9-dic): el detalle de los recorridos que se hacen todos los días
 * —escuelas, personal del aeropuerto, otros recurrentes— con quién los cubre y qué falta asignar.
 *
 * Una fila por recorrido y tipo. No muestra plata: las concesiones se facturan por contrato y el
 * sistema no guarda ese importe; la pregunta que responde es operativa y contable a la vez: **qué
 * contratos tengo, quién los hace y cuántos servicios quedaron sin nave o sin chofer**.
 */

import Link from "next/link";
import type { Concesion } from "@/lib/accounting/concesiones";
import { FECHA } from "../clientes/corporativos/formato";

type Props = {
  concesiones: Concesion[];
  /** «dic 25 – nov 26», para que se sepa sobre qué doce meses se cuenta. */
  rangoLabel: string;
  /** El día con servicio de esa concesión, en el módulo Concesiones. */
  hrefServicio: (concesion: Concesion) => string;
};

export function Concesiones({ concesiones, rangoLabel, hrefServicio }: Props) {
  const servicios = concesiones.reduce((suma, concesion) => suma + concesion.servicios, 0);
  const sinAsignar = concesiones.reduce((suma, concesion) => suma + concesion.sinAsignar, 0);
  return (
    <section className="cont-seccion">
      <div className="rec-cabecera">
        <div>
          <h2 className="cont-titulo">Concesiones</h2>
          <p className="muted rec-bajada">
            {rangoLabel} · {concesiones.length} {concesiones.length === 1 ? "recorrido" : "recorridos"} con
            {" "}{servicios} {servicios === 1 ? "servicio" : "servicios"}.
            {sinAsignar > 0
              ? ` ${sinAsignar} ${sinAsignar === 1 ? "quedó" : "quedaron"} sin nave o sin chofer.`
              : " Todos con nave y chofer."}
          </p>
        </div>
      </div>

      {concesiones.length === 0 ? (
        <p className="muted">
          Todavía no hay servicios de Concesiones en el rango. Se cargan en Concesiones, desde la planilla
          o a mano, y aparecen acá solos.
        </p>
      ) : (
        <div className="cc-tabla-scroll">
          <table className="data-table cc-tabla" aria-label="Concesiones del rango">
            <thead>
              <tr>
                <th>Recorrido</th><th>Tipo</th><th>Turnos</th><th>Servicios</th><th>Chofer</th>
                <th>Nave</th><th>Sin asignar</th>
              </tr>
            </thead>
            <tbody>
              {concesiones.map((concesion) => (
                <tr key={concesion.clave}>
                  <td data-l="Recorrido">
                    <Link className="table-link" href={hrefServicio(concesion)}>{concesion.recorrido}</Link>
                    <span className="muted"><br />último {FECHA.format(concesion.ultimoServicio)}</span>
                  </td>
                  <td data-l="Tipo">{concesion.tipo}</td>
                  <td data-l="Turnos">{concesion.turnos.join(" · ") || "Sin horario"}</td>
                  <td data-l="Servicios">
                    <strong>{concesion.servicios}</strong>{" "}
                    <span className="muted">en {concesion.dias} {concesion.dias === 1 ? "día" : "días"}</span>
                  </td>
                  <td data-l="Chofer">{concesion.chofer ?? "Sin chofer"}</td>
                  <td data-l="Nave">{concesion.nave ?? "Sin nave"}</td>
                  <td data-l="Sin asignar">{concesion.sinAsignar > 0 ? concesion.sinAsignar : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {concesiones.length > 0 && (
        <p className="muted rec-bajada">
          El chofer y la nave son los que más veces aparecieron en el rango. La fecha del último servicio abre
          ese día en Concesiones.
        </p>
      )}
    </section>
  );
}
