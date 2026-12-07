"use client";

import { receiptAccept, receiptFormatsHelp } from "@/lib/payments/receipt-validation";
import type { ComprobanteGuardado } from "@/lib/accounting/attachments";
import { attachReceiptAction, deleteReceiptAction } from "./actions";

/**
 * Los comprobantes de un movimiento de plata (7-dic): la factura del taller en un egreso, la foto de la
 * transferencia en un cobro de viaje especial.
 *
 * Sin archivo, se ve «Adjuntar»; con archivos, cada uno es un enlace que abre el comprobante por la
 * ruta con control de acceso. El contador (sólo lectura) los ve y no los puede tocar.
 */
export function ComprobantesDeMovimiento({ target, targetId, comprobantes, volver, soloLectura = false }: {
  target: "ENTRY" | "TRIP_PAYMENT";
  targetId: string;
  comprobantes: ComprobanteGuardado[];
  /** A dónde volver después de subir o borrar (con su `?month=…` ya armado). */
  volver: string;
  soloLectura?: boolean;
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
            <label>
              Archivo
              <input type="file" name="file" accept={receiptAccept} required />
            </label>
            <small className="muted">{receiptFormatsHelp} Hasta 10 MB.</small>
            <button className="ghost-button" type="submit">Subir</button>
          </form>
          {hay ? (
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
