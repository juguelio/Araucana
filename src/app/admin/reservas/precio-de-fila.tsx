"use client";

import { AvisoEdicion } from "./aviso-edicion";

import { useRouter } from "next/navigation";
import { useActionState, useId, useRef, useState } from "react";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { parseReservationPrice, reservationPriceError } from "@/lib/booking/admin-price";
import { initialAdminFormState, type AdminFormState } from "../form-state";
import { updateReservationAction } from "./actions";
import { reservationNotice } from "./notices";
import { RowModal } from "./row-modal";

type PrecioProps = { version?: string; code: string; totalCents: number; currency: string };

export function PrecioDeFila({ version, code, totalCents, currency, subtitle, listQuery }: PrecioProps & { subtitle: string; listQuery: string }) {
  const router = useRouter();
  const [initialCents, setInitialCents] = useState<number | null>(null);
  const trigger = useRef<HTMLSpanElement>(null);
  const refreshOnClose = useRef(false);
  const importe = formatPrice(totalCents, currency);

  function close() {
    setInitialCents(null);
    trigger.current?.querySelector("button")?.focus({ preventScroll: true });
    if (refreshOnClose.current) {
      refreshOnClose.current = false;
      router.refresh();
    }
  }

  return <span ref={trigger}>
    <RowModal trigger={importe} triggerClassName="reservas-fila-total reservas-precio-boton"
      triggerLabel={`Editar precio de ${subtitle}, ${importe}`} eyebrow="Reserva" title="Editar precio" subtitle={subtitle}
      modalClassName="reservas-modal-precio" open={initialCents !== null}
      onOpenChange={open => open ? setInitialCents(totalCents) : close()}>
      {initialCents !== null && <FormularioPrecio version={version} code={code} totalCents={initialCents} currency={currency} onCancel={close}
        onError={() => { refreshOnClose.current = true; }}
        onSaved={message => {
          refreshOnClose.current = false;
          close();
          router.replace(reservationNotice("/admin/reservas", message, listQuery), { scroll: false });
        }} />}
    </RowModal>
  </span>;
}

function FormularioPrecio({ version, code, totalCents, currency, onCancel, onSaved, onError }: PrecioProps & {
  onCancel: () => void; onSaved: (message: string) => void; onError: () => void;
}) {
  const [originalVersion] = useState(version);
  const [value, setValue] = useState(() => String(totalCents / 100).replace(".", ","));
  const errorId = useId();
  const cents = parseReservationPrice(value);
  const [state, action, pending] = useActionState(async (previous: AdminFormState, data: FormData) => {
    const result = await updateReservationAction(previous, data);
    if (result.status === "success") onSaved(result.message);
    else onError();
    return result;
  }, initialAdminFormState);
  const error = cents === null ? reservationPriceError : state.fieldErrors.customPrice || state.message;

  return <form action={action} className="reservas-modal-form reservas-precio-form">
    <AvisoEdicion code={code} version={originalVersion} />
    <input type="hidden" name="editVersion" value={originalVersion ?? ""} />
    <input type="hidden" name="origin" value="price-row" />
    <input type="hidden" name="code" value={code} />
    <input type="hidden" name="financialOperation" value="price" />
    <input type="hidden" name="expectedTotalCents" value={totalCents} />
    <label>Precio total ({currency})
      <input name="customPrice" type="text" inputMode="decimal" autoComplete="off" autoFocus value={value} disabled={pending}
        aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
        onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
    </label>
    {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    <footer className="reservas-precio-acciones">
      <button type="button" className="ghost-button" onClick={onCancel} disabled={pending}>Cancelar</button>
      <button type="submit" className="button" disabled={pending || cents === null || cents === totalCents}>
        {pending ? "Guardando…" : "Guardar precio"}
      </button>
    </footer>
  </form>;
}
