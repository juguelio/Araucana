"use client";

import { ReceiptFile } from "@/components/receipt-file";
import { receiptImageHelp } from "@/lib/payments/receipt-image";
import type { ComprobanteGuardado } from "@/lib/accounting/attachments";
import { attachReceiptAction, deleteReceiptAction } from "./actions";

/**
 * Los comprobantes de un movimiento de plata (7-dic): la factura del taller en un egreso, la foto de la
 * transferencia en un cobro de viaje especial.
 *
 * Sin archivo, se ve «Adjuntar»; con archivos, cada uno es un enlace que abre el comprobante por la
 * ruta con control de acceso. El contador (sólo lectura) los ve y no los puede tocar.
 */
export function ComprobantesDeMovimiento({ target, targetId, comprobantes, volver, soloLectura = false, permiteBorrar = true }: {
  target: "ENTRY" | "TRIP_PAYMENT";
  targetId: string;
  comprobantes: ComprobanteGuardado[];
  /** A dónde volver después de subir o borrar (con su `?month=…` ya armado). */
  volver: string;
  soloLectura?: boolean;
  permiteBorrar?: boolean;
}) {
  const hay = comprobantes.length > 0;

  return (
    <span className="cont-comprobantes">
      {comprobantes.map((comprobante) => (
        <a key={comprobante.id} className="cont-comprobante-chip"
          href={`/admin/contabilidad/comprobante/${comprobante.id}`}
          target="_blank" rel="noreferrer"
          title={`${comprobante.fileName}${comprobante.uploadedByName ? ` · lo subió ${comprobante.uploadedByName}` : ""}`}>
          <span aria-hidden="true">📎</span> {comprobante.fileName}
        </a>
      ))}

      {soloLectura ? (hay ? null : <span className="muted">—</span>) : (
        <details className="cont-comprobante-subir">
          <summary title="Adjuntar la factura o el comprobante">{hay ? "+" : "📎 Comprobante"}</summary>
          <form action={attachReceiptAction}>
            <input type="hidden" name="target" value={target} />
            <input type="hidden" name="targetId" value={targetId} />
            <input type="hidden" name="volver" value={volver} />
            <ReceiptFile name="file" label="Archivo" />
            <small className="muted">{receiptImageHelp}</small>
            <button className="ghost-button" type="submit">Subir</button>
          </form>
          {hay && permiteBorrar ? (
            <div className="cont-comprobante-borrar">
              {comprobantes.map((comprobante) => (
                <form key={comprobante.id} action={deleteReceiptAction}>
                  <input type="hidden" name="id" value={comprobante.id} />
                  <input type="hidden" name="volver" value={volver} />
                  <button className="ghost-button" type="submit" title={`Borrar ${comprobante.fileName}`}>
                    Borrar {comprobante.fileName}
                  </button>
                </form>
              ))}
            </div>
          ) : null}
        </details>
      )}
    </span>
  );
}
