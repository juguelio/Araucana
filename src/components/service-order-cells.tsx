import { CopiarDatoOrden } from "./copiar-dato-orden";
import type { ComponentProps, ReactNode } from "react";
import { whatsappLink } from "@/lib/airport/route-order";
import { FormaDePagoEditable } from "./forma-de-pago-editable";
import { FormaDePagoOrden } from "./forma-de-pago-orden";

export function CeldaPieDeLaOrden({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <>
      <td colSpan={colSpan} className="no-print">{children}</td>
      <td colSpan={colSpan - 2} className="orden-solo-papel">{children}</td>
    </>
  );
}

export function PagoDeLaOrden({ estado }: { estado: string }) {
  if (!estado.startsWith("Pagado ")) return estado || <span className="orden-vacio">—</span>;
  return <>Pagado<span className="no-print">{estado.slice("Pagado".length)}</span></>;
}

function alojamientoParaImprimir(lugar: string) {
  return lugar.split(" · ")
    .map((detalle) => detalle.split(",")
      .map((parte) => parte.trim().replace(/(?:^|[–-]\s*|(?<=\d)\s+)san mart[ií]n de los andes$/i, "").trim())
      .filter(Boolean)
      .join(", "))
    .filter((parte, indice, partes) => parte && partes.indexOf(parte) === indice)
    .join(" · ");
}

/** Celdas compartidas por la orden del chofer y la recorrida editable del panel. */
export function CeldaDeLaOrden({ celda, columna, copyName }: { celda: string; columna: string; copyName?: string }) {
  if (columna === "Pago") return <PagoDeLaOrden estado={celda} />;
  if (columna === "Forma de pago") return <FormaDePagoOrden metodo={celda} />;
  if (!celda) return <span className="orden-vacio">—</span>;
  if (columna === "Alojamiento") {
    const corto = alojamientoParaImprimir(celda);
    if (corto !== celda) {
      return <><span className="no-print">{celda}</span><span className="orden-solo-papel">{corto || "—"}</span></>;
    }
  }
  if (columna === "Pasajero") return <>{celda} <CopiarDatoOrden dato={copyName ?? celda} tipo="nombre" /></>;
  if (columna !== "Contacto") return <>{celda}</>;
  const whatsapp = whatsappLink(celda);

  // El mismo botón verde «W» que el listado de reservas: un solo criterio visual para abrir WhatsApp.
  return (
    <span className="orden-contacto">
      {celda}
      <CopiarDatoOrden dato={celda} tipo="teléfono" />
      {whatsapp && <a
        className="whatsapp-link orden-whatsapp-boton"
        href={whatsapp}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Enviar WhatsApp a ${celda}`}
        title="Enviar WhatsApp"
      >
        W
      </a>}
    </span>
  );
}

export type FilaDeLaOrden = {
  code: string;
  celdas: string[];
  copyName?: string;
  pago?: Omit<ComponentProps<typeof FormaDePagoEditable>, "nombre" | "metodo">;
};

export function CeldasDePasajero({ fila, columnas, parada, arrastrable }: {
  fila: FilaDeLaOrden;
  columnas: readonly string[];
  parada: number;
  arrastrable?: boolean;
}) {
  return columnas.map((columna, indice) => {
    const celda = fila.celdas[indice];
    let contenido = <CeldaDeLaOrden celda={celda} columna={columna} copyName={fila.copyName} />;
    if (columna === "Pasajero") {
      contenido = (
        <span className="orden-parada">
          {arrastrable && <span className="orden-arrastre no-print" aria-hidden="true">⠿</span>}
          <span className="orden-parada-numero">{parada}.</span>{" "}
          {contenido}
        </span>
      );
    } else if (columna === "Forma de pago" && fila.pago) {
      contenido = <FormaDePagoEditable {...fila.pago} nombre={fila.celdas[0]} metodo={celda} />;
    }
    return <td key={columna} data-columna={columna}>{contenido}</td>;
  });
}
