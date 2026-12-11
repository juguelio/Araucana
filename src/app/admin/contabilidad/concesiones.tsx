import Link from "next/link";
import type { Concesion } from "@/lib/accounting/concesiones";
import type { ConcessionAgreement } from "@prisma/client";
import { Cifras } from "@/components/modulo/modulo";
import { etiquetaDeConcesion } from "@/lib/school-runs/kinds";
import { guardarAcuerdoConcesion } from "./actions";
import { FECHA, plata } from "../clientes/corporativos/formato";

type Props = {
  mes: string;
  mesLabel: string;
  bloqueado: boolean;
  delMes: Concesion[];
  acuerdos: ConcessionAgreement[];
  concesiones: Concesion[];
  /** «dic 25 – nov 26», para que se sepa sobre qué doce meses se cuenta. */
  rangoLabel: string;
  /** El día con servicio de esa concesión, en el módulo Concesiones. */
  hrefServicio: (concesion: Concesion) => string;
};

export function Concesiones({ mes, mesLabel, delMes, acuerdos, bloqueado, concesiones, rangoLabel, hrefServicio }: Props) {
  const porClave = new Map(acuerdos.map(acuerdo => [acuerdo.routeKey, acuerdo]));
  const actividad = new Map(delMes.map(fila => [fila.clave, fila]));
  // Un acuerdo guardado sigue visible aunque después se quite el último servicio de la agenda.
  const claves = [...new Set([...actividad.keys(), ...porClave.keys()])];
  const pendientes = claves.length - acuerdos.length;
  const porMoneda = new Map<string, number>();
  for (const acuerdo of acuerdos) {
    porMoneda.set(acuerdo.currency, (porMoneda.get(acuerdo.currency) ?? 0) + Number(acuerdo.amountCents));
  }
  return <>
    <section className="plain-card admin-section" aria-labelledby="contratos-del-mes">
      <header className="cont-seccion-cabeza">
        <div><h2 id="contratos-del-mes">Contratos de {mesLabel}</h2>
          <p className="muted">El importe pactado se cuenta una vez por recorrido en el mes. Sólo suma los acuerdos con importe cargado.</p>
        </div>
      </header>
      <div className="cont-cifras">
        <Cifras etiqueta={`Concesiones de ${mesLabel}`} cifras={[
          ...Array.from(porMoneda, ([moneda, importe]) => ({ rotulo: `Pactado · ${moneda}`, valor: plata(importe, moneda) })),
          ...(!porMoneda.size ? [{ rotulo: "Total pactado", valor: claves.length ? "Por cargar" : "Sin contratos" }] : []),
          { rotulo: "Recorridos sin importe", valor: pendientes, alerta: pendientes > 0 },
          { rotulo: "Servicios del mes", valor: delMes.reduce((suma, fila) => suma + fila.servicios, 0) }
        ]} />
      </div>
      {claves.length ? <div className="cc-tabla-scroll"><table className="data-table cc-tabla cont-contratos" aria-label="Importes por recorrido">
        <thead><tr><th>Recorrido</th><th>Servicios</th><th>Importe del mes</th>{!bloqueado && <th>Acción</th>}</tr></thead>
        <tbody>{claves.map(clave => {
          const fila = actividad.get(clave);
          const acuerdo = porClave.get(clave);
          const nombre = fila?.recorrido ?? acuerdo!.routeName;
          return <tr key={clave}>
            <td data-l="Recorrido">{fila ? <Link className="table-link" href={hrefServicio(fila)}>{nombre}</Link> : <strong>{nombre}</strong>}
              <small>{fila?.tipo ?? etiquetaDeConcesion(acuerdo!.kind)}</small></td>
            <td data-l="Servicios" className="cc-num">{fila?.servicios ?? 0}</td>
            <td data-l="Importe del mes" className="cc-num">{acuerdo ? <strong>{plata(Number(acuerdo.amountCents), acuerdo.currency)}</strong> : <span className="muted">Sin importe cargado</span>}</td>
            {!bloqueado && <td data-l="Acción"><details key={acuerdo?.revision ?? 0}>
              <summary className="table-link">{acuerdo ? "Editar importe" : "Cargar importe"}</summary>
              <form className="cont-acuerdo" action={guardarAcuerdoConcesion}>
                <input type="hidden" name="month" value={mes} /><input type="hidden" name="clave" value={clave} />
                <input type="hidden" name="servicio" value={fila?.servicioId ?? ""} /><input type="hidden" name="revision" value={acuerdo?.revision ?? 0} />
                <label>Moneda<select name="currency" defaultValue={acuerdo?.currency ?? "ARS"}><option>ARS</option><option>USD</option></select></label>
                <label>Importe pactado<input name="amount" inputMode="decimal" required placeholder="0,00"
                  defaultValue={acuerdo ? (Number(acuerdo.amountCents) / 100).toLocaleString("es-AR", { useGrouping: false, maximumFractionDigits: 2 }) : ""} /></label>
                <button className="button">Guardar importe</button>
              </form>
            </details></td>}
          </tr>;
        })}</tbody>
      </table></div> : <p className="muted">Sin servicios ni contratos registrados para {mesLabel}.</p>}
    </section>
    <details className="plain-card admin-section cont-historial">
      <summary>Historial de recorridos · {rangoLabel}</summary>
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
          El chofer y la nave son los que más veces aparecieron en el rango. El enlace del recorrido abre
          el último día con servicio en Concesiones.
        </p>
      )}
    </details>
  </>;
}
