"use client";

import { useId } from "react";
import { useReceiptFile } from "@/components/receipt-file";
import { receiptImageHelp } from "@/lib/payments/receipt-image";
import { receiptFormatsHelp } from "@/lib/payments/receipt-validation";
import styles from "./campo-comprobante.module.css";

type Props = { label: string; required?: boolean; documentacion?: boolean; disabled?: boolean };

export function CampoComprobante({ label, required = false, documentacion = false, disabled = false }: Props) {
  const id = useId();
  const { inputProps, name: nombre, feedback, clear } = useReceiptFile(documentacion);

  return (
    <div className={styles.campo} style={disabled ? { display: "none" } : undefined}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.zona} data-elegido={nombre ? true : undefined}>
        <div className={styles.selector}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            {nombre
              ? <><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5M8 15l2 2 5-5" /></>
              : <><path d="M12 15V3m-5 5 5-5 5 5" /><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></>}
          </svg>
          <div className={styles.texto}>
            <strong>{nombre || <><span>Elegir archivo</span><span className={styles.arrastrar}> o arrastrarlo acá</span></>}</strong>
            {feedback ?? (nombre && <small>Cambiar archivo</small>)}
            <small id={`${id}-ayuda`} className={nombre ? "sr-only" : undefined}>
              {documentacion ? receiptFormatsHelp + " Hasta 4 MB." : receiptImageHelp}
            </small>
          </div>
          <input {...inputProps} disabled={disabled} id={id} name="receipt" required={required}
            aria-describedby={`${id}-ayuda`} title={nombre || "Elegir comprobante"} />
        </div>
        {nombre && <button className={styles.quitar} type="button" onClick={clear} aria-label="Quitar archivo seleccionado" title="Quitar archivo seleccionado">×</button>}
      </div>
    </div>
  );
}
