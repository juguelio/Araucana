"use client";

import { useEffect, useId, useRef, useState } from "react";
import { receiptAccept, receiptFormatsHelp, receiptUploadConfig } from "@/lib/payments/receipt-validation";
import styles from "./campo-comprobante.module.css";

type Props = { label: string; required?: boolean; limiteMB?: number };

export function CampoComprobante({ label, required = false, limiteMB = receiptUploadConfig.maxSizeBytes / 1024 ** 2 }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [nombre, setNombre] = useState("");

  useEffect(() => {
    const form = input.current?.form;
    const limpiar = () => setNombre("");
    form?.addEventListener("reset", limpiar);
    return () => form?.removeEventListener("reset", limpiar);
  }, []);

  function quitar() {
    if (!input.current) return;
    input.current.value = "";
    setNombre("");
    input.current.focus();
  }

  return (
    <div className={styles.campo}>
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
            {nombre && <small>Cambiar archivo</small>}
            <small id={`${id}-ayuda`} className={nombre ? "sr-only" : undefined}>
              {receiptFormatsHelp} <span className={styles.limite}>Hasta {limiteMB} MB.</span>
            </small>
          </div>
          <input id={id} ref={input} type="file" name="receipt" accept={receiptAccept} required={required}
            aria-describedby={`${id}-ayuda`} title={nombre || "Elegir comprobante"}
            onChange={event => setNombre(event.currentTarget.files?.[0]?.name ?? "")} />
        </div>
        {nombre && <button className={styles.quitar} type="button" onClick={quitar} aria-label="Quitar archivo seleccionado" title="Quitar archivo seleccionado">×</button>}
      </div>
    </div>
  );
}
