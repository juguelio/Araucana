/**
 * «Recurrentes»: los gastos que vuelven todos los meses, con su serie, para ver de un vistazo qué
 * falta cargar y cuánto subió cada proveedor.
 *
 * No muestra la tabla de egresos otra vez: muestra **una fila por proveedor** y los doce meses
 * al lado. Es la vista que se mira antes del cierre, no la que se usa para cargar.
 */

import { faltaCargarEsteMes, type EgresoRecurrente } from "@/lib/accounting/recurring";
import { etiquetaDeMes } from "@/lib/accounting/recurring";
import { plata as formatCurrency } from "../clientes/corporativos/formato";

type Props = {
  recurrentes: EgresoRecurrente[];
  meses: string[];
  mesActual: string;
  rangoLabel: string;
  hrefExport: string;
  ivaActivo: boolean;
  /** El mes elegido todavía no empezó: no hay nada que cargar y no corresponde reclamarlo. */
  mesFuturo?: boolean;
};

/**
 * La barrita del mes: alto relativo al máximo del grupo. Sin JS, sólo CSS.
 *
 * Las barras son decorativas —arriba hay un `title` que no llega ni al teclado ni al lector— así que
 * al lado va la misma serie en texto para quien no ve el gráfico.
 */
function Sparkline({ grupo }: { grupo: EgresoRecurrente }) {
  const maximo = Math.max(...grupo.serie.map((mes) => mes.cents), 1);
  return (
    <>
    <span className="rec-serie" aria-hidden="true">
      {grupo.serie.map((mes) => (
        <span
          key={mes.mes}
          className="rec-barra"
          data-vacio={mes.cents === 0}
          data-actual={mes.mes === grupo.serie.at(-1)?.mes}
          style={{ height: `${Math.max(8, Math.round((mes.cents / maximo) * 100))}%` }}
          title={`${mes.label}: ${mes.cents ? formatCurrency(mes.cents, grupo.currency) : "sin carga"}`}
        />
      ))}
    </span>
    <span className="sr-only">
      Serie por mes. {grupo.serie.map((mes) => `${mes.label}: ${mes.cents ? formatCurrency(mes.cents, grupo.currency) : "sin carga"}`).join("; ")}
    </span>
    </>
  );
}

export function Recurrentes({ recurrentes, meses, mesActual, rangoLabel, hrefExport, ivaActivo, mesFuturo = false }: Props) {
  // En un mes que todavía no empezó no hay nada pendiente: reclamar cargas de enero durante el cierre
  // de diciembre hace que alguien cargue un asiento que no existe.
  const falta = mesFuturo ? [] : faltaCargarEsteMes(recurrentes);
  const conHueco = mesFuturo ? [] : recurrentes.filter((grupo) => !grupo.mesActualCargado);

  return (
    <section className="cont-seccion rec-seccion">
      <div className="rec-cabecera">
        <div>
          <h2 className="cont-titulo">Por proveedor · últimos 12 meses</h2>
          <p className="muted rec-bajada">
            {rangoLabel} · {recurrentes.length} {recurrentes.length === 1 ? "proveedor" : "proveedores"} que
            aparecen en dos meses o más. El promedio se calcula sólo sobre los meses con gasto.
          </p>
        </div>
        {/* Ancla con download, no `next/link`: el prefetch de Link ejecuta la ruta del exportador al
            entrar en pantalla y deja un EXPORT en la auditoría que nadie pidió. */}
        <a className="ghost-button" href={hrefExport} download>Excel por proveedor</a>
      </div>

      {recurrentes.length === 0 ? (
        <p className="muted">
          Todavía no hay gastos que se repitan en el rango. Cuando un mismo proveedor aparezca en dos
          meses o más, entra acá solo.
        </p>
      ) : (
        <>
          {mesFuturo ? (
            <div className="rec-alerta rec-alerta-info" role="status">
              <strong>{etiquetaDeMes(mesActual)} todavía no empezó.</strong>{" "}
              Se muestra lo que cada proveedor viene costando; no hay nada pendiente de cargar.
            </div>
          ) : null}

          {falta.length > 0 && (
            <div className="rec-alerta" role="status">
              <strong>{conHueco.length} sin carga en {etiquetaDeMes(mesActual)}.</strong>{" "}
              Por lo que vienen costando, serían{" "}
              {falta.map((item) => formatCurrency(item.cents, item.currency)).join(" + ")}. Si alguno se
              paga cada dos o tres meses, ignoralo.
            </div>
          )}

          <div className="rec-tabla-envoltura">
            <table className="rec-tabla">
              <thead>
                <tr>
                  <th scope="col">Proveedor</th>
                  <th scope="col">Categoría</th>
                  <th scope="col" className="rec-centro">{etiquetaDeMes(mesActual)}</th>
                  <th scope="col">Serie</th>
                  <th scope="col" className="rec-num">Promedio</th>
                  <th scope="col" className="rec-num">Último</th>
                  <th scope="col" className="rec-num">Var.</th>
                  <th scope="col" className="rec-num">Meses</th>
                  {ivaActivo && <th scope="col" className="rec-num">IVA prom.</th>}
                </tr>
              </thead>
              <tbody>
                {recurrentes.map((grupo) => (
                  <tr key={grupo.key} data-falta={!mesFuturo && !grupo.mesActualCargado}>
                    <td>
                      <span className="rec-proveedor">{grupo.vendor || "(sin proveedor)"}</span>
                    </td>
                    <td className="muted">{grupo.categoryLabel}</td>
                    <td className="rec-centro">
                      {grupo.mesActualCargado ? (
                        <span className="rec-estado" data-ok="true">cargado</span>
                      ) : (
                        <span className="rec-estado">{mesFuturo ? "previsto" : "sin carga"}</span>
                      )}
                    </td>
                    <td><Sparkline grupo={grupo} /></td>
                    <td className="rec-num">{formatCurrency(grupo.promedioCents, grupo.currency)}</td>
                    <td className="rec-num">
                      {formatCurrency(grupo.ultimoCents, grupo.currency)}
                      <small className="muted rec-mes">{grupo.ultimoMes ? etiquetaDeMes(grupo.ultimoMes) : "—"}</small>
                    </td>
                    <td className="rec-num">
                      {grupo.variacionPct === null ? (
                        <span className="muted">—</span>
                      ) : (
                        <span className="rec-var" data-signo={grupo.variacionPct > 0 ? "sube" : grupo.variacionPct < 0 ? "baja" : "igual"}>
                          {grupo.variacionPct > 0 ? "+" : ""}{grupo.variacionPct}%
                        </span>
                      )}
                    </td>
                    <td className="rec-num muted">{grupo.mesesConGasto}/{grupo.mesesDelRango}</td>
                    {ivaActivo && (
                      <td className="rec-num">
                        {grupo.ivaPromedioCents === null ? <span className="muted">—</span> : formatCurrency(grupo.ivaPromedioCents, grupo.currency)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="muted rec-pie">
            Serie: {meses.length} meses, del más viejo al más nuevo. Una barra vacía es un mes sin carga
            —no un gasto en cero—.
          </p>
        </>
      )}
    </section>
  );
}
