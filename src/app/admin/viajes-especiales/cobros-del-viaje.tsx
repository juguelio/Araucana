import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_TRIP_PAYMENTS, paymentKinds, paymentSchema, parseMoney, sePuedeCobrar } from "@/lib/special-trips/data";
import { eliminarCobroAction } from "./actions";
import { CobroEditar } from "./cobro-editar";
import { TripPaymentForm } from "./trip-payment-form";
import { ComprobantesDeMovimiento } from "@/app/admin/contabilidad/comprobantes-de-movimiento";
import { claveDeCobro, type ComprobanteGuardado } from "@/lib/accounting/attachments";

/**
 * Los cobros de un viaje especial, en un solo lugar (7-dic). Lo usan la ficha del viaje y la cuenta del
 * cliente en Contabilidad: antes cada pantalla tenía su propia lista y sus propias condiciones, así que
 * un viaje podía mostrar «Registrar seña o pago» en una y no en la otra —y el 26/12 no lo mostraba en
 * ninguna porque el saldo era 0—. La regla ahora es una sola: **si el viaje es cobrable, se cobra**,
 * con alta, corrección y borrado de cada cobro, sin importar el precio acordado ni el saldo.
 *
 * `compacto` es para la tabla de la cuenta (sin títulos, más chico); la ficha usa el formato completo.
 */
const formatear = (cents: number, currency: string) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 2 }).format(cents / 100);

export function CobrosDelViaje({ viaje, cuenta, hoy, compacto, hrefIngresos, soloLectura = false, permiteBorrarComprobante = true, comprobantes, volver }: {
  viaje: {
    id: string;
    currency: string;
    status: string;
    billingMode: string;
    totalCents: number | null;
    payments: unknown;
  };
  /** El `?cliente=…&month=…` de Contabilidad, para volver a la misma cuenta después de guardar. */
  cuenta?: string;
  hoy: string;
  compacto?: boolean;
  /** En Contabilidad, cada cobro puede abrirse en Ingresos del día para cruzarlo con la caja. */
  hrefIngresos?: (cobro: { date: string }) => string;
  /** El contador mira y el mes cerrado no se toca: sin alta, sin corregir y sin borrar. */
  soloLectura?: boolean;
  permiteBorrarComprobante?: boolean;
  /** Comprobantes de cada cobro, por `claveDeCobro(tripId, paymentId)`. */
  comprobantes?: Record<string, ComprobanteGuardado[]>;
  /** A dónde volver después de subir o borrar un comprobante. Sin esto, no se muestra la carga. */
  volver?: string;
}) {
  const guardados = z.array(paymentSchema).safeParse(viaje.payments);
  const cobros = guardados.success ? guardados.data : [];
  const cobrable = sePuedeCobrar(viaje);

  const formulario = (clave: string) => (
    <TripPaymentForm
      key={clave}
      tripId={viaje.id}
      currency={viaje.currency}
      today={hoy}
      operationId={randomUUID()}
      cuenta={cuenta}
    />
  );

  if (!cobros.length) {
    return (
      <>
        <span className="muted">Sin pagos</span>
        {cobrable && !soloLectura ? formulario("alta") : null}
      </>
    );
  }

  return (
    <>
      {compacto ? null : <h3 className="viaje-subtitulo">Cobros</h3>}
      <ul className="viaje-cobros">
        {cobros.map((cobro, index) => (
          <li key={cobro.id ?? `viejo-${index}`}>
            <span>
              {cobro.kind ? paymentKinds[cobro.kind] : "Cobro"}
              {cobro.date ? ` · ${cobro.date.split("-").reverse().join("/")}` : " · sin fecha"}
            </span>
            <strong>{(() => {
              const cents = parseMoney(cobro.amount);
              return cents === null ? cobro.amount || "—" : formatear(cents, cobro.currency ?? viaje.currency);
            })()}</strong>
            {cobro.appliedAmount && <span className="muted">Aplicado {formatear(parseMoney(cobro.appliedAmount) ?? 0, viaje.currency)}</span>}
            {cobro.method ? <span>{cobro.method}</span> : null}
            {cobro.note ? <span className="muted">{cobro.note}</span> : null}
            {hrefIngresos && cobro.date && (parseMoney(cobro.amount) ?? 0) > 0 ? (
              <a className="table-link" href={hrefIngresos({ date: cobro.date })}>Ver en ingresos</a>
            ) : null}
            {soloLectura ? null : cobro.id ? (
              <span className="viaje-cobro-acciones">
                <CobroEditar tripId={viaje.id} cobro={cobro} currency={viaje.currency} cuenta={cuenta} />
                <form action={eliminarCobroAction} className="viaje-cobro-eliminar">
                  <input type="hidden" name="id" value={viaje.id} />
                  <input type="hidden" name="paymentId" value={cobro.id} />
                  {cuenta ? <input type="hidden" name="cuenta" value={cuenta} /> : null}
                  <button type="submit" className="ghost-button">Eliminar</button>
                </form>
              </span>
            ) : (
              <small className="muted">Cobro viejo sin id: no se puede corregir, borralo y cargalo de nuevo.</small>
            )}
            {cobro.id && volver ? (
              <ComprobantesDeMovimiento target="TRIP_PAYMENT" targetId={claveDeCobro(viaje.id, cobro.id)}
                comprobantes={comprobantes?.[claveDeCobro(viaje.id, cobro.id)] ?? []}
                volver={volver} soloLectura={soloLectura} permiteBorrar={permiteBorrarComprobante} />
            ) : null}
          </li>
        ))}
      </ul>
      {soloLectura ? null : cobrable ? formulario(`alta-${cobros.length}`) : cobros.length >= MAX_TRIP_PAYMENTS
        ? <small className="muted">El viaje alcanzó el límite de cobros registrados.</small>
        : null}
    </>
  );
}
