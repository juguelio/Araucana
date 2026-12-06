import { CopiarDatoOrden } from "./copiar-dato-orden";
import type { ReactNode } from "react";
import { whatsappLink } from "@/lib/airport/route-order";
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
