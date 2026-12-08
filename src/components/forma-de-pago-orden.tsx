import { MEDIOS_DE_PAGO, esCobroEnOrden, normalizarMedioDePago } from "@/lib/booking/payment-methods";

/** Casilleros que se pueden completar a mano en la orden impresa. */
export function FormaDePagoOrden({ metodo }: { metodo: string }) {
  const seleccionada = normalizarMedioDePago(metodo);
  return (
    <span className="orden-forma-pago">
      {MEDIOS_DE_PAGO.filter(({ nombre }) => esCobroEnOrden(nombre) || nombre === seleccionada).map(({ nombre, abreviatura }) => {
        const marcada = seleccionada === nombre;
        return (
          <span className="orden-forma-pago-opcion" key={abreviatura}>
            <span className="orden-forma-pago-casillero" aria-hidden="true">{marcada ? "✓" : ""}</span>
            <span className="no-print">{nombre}</span>
            <abbr className="orden-solo-papel" title={nombre}>{abreviatura}</abbr>
            {marcada ? <span className="sr-only"> (seleccionado)</span> : null}
          </span>
        );
      })}
      {metodo.trim() && !seleccionada ? <span className="no-print">Otro: {metodo}</span> : null}
    </span>
  );
}
