import type { ReactNode } from "react";

export type ContenidoFicha = {
  estado: ReactNode;
  acciones: ReactNode;
  viaje: ReactNode;
  whatsapp: ReactNode;
  ocupacion: ReactNode;
  adicionales: ReactNode;
  historial: ReactNode;
  resumenPago: ReactNode;
  operacionesPago: ReactNode;
};

export function FichaLayout({ estado, acciones, principal, pago, children }: {
  estado: ReactNode; acciones: ReactNode; principal: ReactNode; pago: ReactNode; children: ReactNode;
}) {
  return <div className="ficha-reserva">
    <div className="ficha-barra">
      <div className="ficha-estados">{estado}<a className="ficha-ir-pago" href="#pago">Ver pago ↓</a></div>
      <div className="ficha-acciones">{principal}{acciones}</div>
    </div>
    <div className="ficha-columnas">
      <div className="ficha-principal">{children}</div>
      <aside className="ficha-lateral">
        <SeccionFicha id="pago" titulo="Pago y comprobante">{pago}</SeccionFicha>
      </aside>
    </div>
  </div>;
}

export function SeccionFicha({ id, titulo, accion, children }: { id: string; titulo: string; accion?: ReactNode; children: ReactNode }) {
  return <section id={id} aria-labelledby={`titulo-${id}`} className="ficha-seccion">
    <div className="ficha-titulo"><h2 id={`titulo-${id}`}>{titulo}</h2>{accion}</div>
    {children}
  </section>;
}

export function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <div><dt>{titulo}</dt><dd>{children}</dd></div>;
}
