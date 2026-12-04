"use client";

import { useActionState, useEffect, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import type { ManualBankDetails } from "@/lib/payments/manual-bank-details";
import { DESPUES_DE_SUBIR, pasosDePago } from "@/lib/payments/instrucciones-de-pago";
import { receiptAccept, receiptFormatsHelp, validateReceiptFile } from "@/lib/payments/receipt-validation";
import { uploadManualPaymentReceiptAction, type UploadReceiptState } from "./actions";

type ManualPaymentPanelProps = {
  reservationCode: string;
  bankDetails: ManualBankDetails | null;
  receiptUploadEnabled: boolean;
  disabilityDocument?: boolean;
  /** El total ya formateado («$ 45.000») y el código corto de la reserva, para los pasos. */
  total?: string;
  shortCode?: string;
  /** El último comprobante fue rechazado: no se dice «lo recibimos». */
  rejected?: boolean;
  existingReceipt?: {
    fileName: string | null;
    uploadedAt: Date | string | null;
  } | null;
};

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button className="button" type="submit" disabled={pending}>
      {pending ? "Subiendo..." : "Subir comprobante"}
    </button>
  );
}

/** Copia el CBU o el alias. Si el navegador no deja, el dato sigue a la vista para copiarlo a mano. */
function CopiarDato({ valor, rotulo }: { valor: string; rotulo: string }) {
  const [estado, setEstado] = useState<"" | "ok" | "error">("");
  return <button type="button" className="table-link bank-detail-copy" aria-label={`Copiar ${rotulo}`}
    onClick={() => navigator.clipboard?.writeText(valor).then(() => setEstado("ok"), () => setEstado("error")) ?? setEstado("error")}>
    {estado === "ok" ? "Copiado" : estado === "error" ? "Copialo a mano" : "Copiar"}
  </button>;
}

function formatUploadedAt(value: Date | string) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Argentina/Salta"
  }).format(new Date(value));
}

export function ManualPaymentPanel({ reservationCode, existingReceipt, bankDetails: manualBankDetails, receiptUploadEnabled, disabilityDocument = false,
  total, shortCode, rejected = false }: ManualPaymentPanelProps) {
  const recibido = Boolean(existingReceipt?.fileName) && !rejected;
  const router = useRouter();
  const [clientError, setClientError] = useState("");
  const initialState: UploadReceiptState = {
    ok: false,
    message: ""
  };
  const [state, formAction] = useActionState(uploadManualPaymentReceiptAction, initialState);

  useEffect(() => {
    if (state.ok) {
      router.refresh();
    }
  }, [router, state.ok]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    setClientError("");
    const formData = new FormData(event.currentTarget);
    const receipt = formData.get("receipt");

    if (!(receipt instanceof File)) {
      setClientError("Subí un comprobante válido.");
      event.preventDefault();
      return;
    }

    const validationError = disabilityDocument && receipt.size > 4 * 1024 * 1024
      ? "El comprobante no puede superar 4 MB."
      : validateReceiptFile(receipt);
    if (validationError) {
      setClientError(validationError);
      event.preventDefault();
    }
  }

  return (
    <section className="plain-card manual-payment-panel">
      {disabilityDocument ? (
        <div>
          <p className="eyebrow">Viaje sin cargo</p>
          <h2 className="route-title">Comprobante de discapacidad</h2>
          <p className="muted">Subí el comprobante en PDF o imagen de hasta 4 MB. Administración lo revisará para confirmar tu viaje.</p>
        </div>
      ) : <>
      <div>
        <p className="eyebrow">Pago por transferencia</p>
        <h2 className="route-title">{recibido ? "Recibimos tu comprobante" : "Cómo pagar tu reserva"}</h2>
        {recibido ? <p className="pago-recibido">
          <strong>{existingReceipt?.fileName}</strong>{existingReceipt?.uploadedAt ? ` (${formatUploadedAt(existingReceipt.uploadedAt)})` : ""}
          <br />{DESPUES_DE_SUBIR}
        </p> : !manualBankDetails ? <p className="muted">Contactá al equipo de Araucana para coordinar el pago de tu reserva.</p> : null}
      </div>

      {manualBankDetails && !recibido ? <ol className="pago-pasos">
        {pasosDePago({ total: total ?? "el total de la reserva", codigo: shortCode ?? reservationCode, conAlias: Boolean(manualBankDetails.alias) })
          .map((paso) => <li key={paso.titulo}><strong>{paso.titulo}</strong><span>{paso.detalle}</span></li>)}
      </ol> : null}

      {manualBankDetails ? <details className="pago-datos" open={!recibido}>
        <summary>{recibido ? "Ver los datos de la transferencia" : "Datos de la cuenta"}</summary>
        <dl className="bank-detail-grid">
        {manualBankDetails.alias ? <div>
          <dt>Alias</dt>
          <dd>{manualBankDetails.alias} <CopiarDato valor={manualBankDetails.alias} rotulo="el alias" /></dd>
        </div> : null}
        {manualBankDetails.cbu ? <div>
          <dt>CBU</dt>
          <dd>{manualBankDetails.cbu} <CopiarDato valor={manualBankDetails.cbu} rotulo="el CBU" /></dd>
        </div> : null}
        <div>
          <dt>Titular</dt>
          <dd>{manualBankDetails.holder}</dd>
        </div>
        <div>
          <dt>Banco</dt>
          <dd>{manualBankDetails.bank}</dd>
        </div>
        {manualBankDetails.accountType ? <div>
          <dt>Cuenta</dt>
          <dd>{manualBankDetails.accountType}</dd>
        </div> : null}
        {manualBankDetails.cuit ? <div>
          <dt>CUIT</dt>
          <dd>{manualBankDetails.cuit}</dd>
        </div> : null}
        </dl>
      </details> : <a className="ghost-button" href="/soporte">Coordinar el pago</a>}
      </>}

      {disabilityDocument && existingReceipt?.fileName ? (
        <p className="success">
          Comprobante cargado: {existingReceipt.fileName}
          {existingReceipt.uploadedAt ? ` (${formatUploadedAt(existingReceipt.uploadedAt)})` : ""}
        </p>
      ) : null}

      {receiptUploadEnabled ? <form className="receipt-form" action={formAction} onSubmit={handleSubmit}>
        <input type="hidden" name="code" value={reservationCode} />
        <label>
          {recibido ? "¿Te equivocaste de archivo? Subí otro" : "Comprobante"}
          <input
            name="receipt"
            type="file"
            accept={receiptAccept}
            onChange={() => setClientError("")}
            required
          />
        </label>
        <small className="muted">{receiptFormatsHelp} Si tu banco no da comprobante, sirve una captura de la pantalla de la transferencia.</small>
        {clientError || state.message ? (
          <p className={clientError || !state.ok ? "error" : "success"} role="status">
            {clientError || state.message}
          </p>
        ) : null}
        <SubmitButton />
      </form> : <p>La carga de comprobantes no está disponible. Contactá al equipo para enviarlo.</p>}
    </section>
  );
}
