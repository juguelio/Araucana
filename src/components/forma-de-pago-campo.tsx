"use client";

import { useId, useState } from "react";
import { esMedioDePago, MEDIOS_DE_PAGO_NOMBRES } from "@/lib/booking/payment-methods";

type Props = {
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  errorId?: string;
};

export function FormaDePagoCampo({ defaultValue = "", value, onValueChange, disabled, errorId }: Props) {
  const labelId = useId();
  const [draft, setDraft] = useState(defaultValue);
  const method = value ?? draft;
  const [other, setOther] = useState(Boolean(method && !esMedioDePago(method)));

  function change(next: string) {
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  return (
    <>
      <label><span id={labelId}>Forma de pago</span>
        <select aria-labelledby={labelId} name={other ? undefined : "method"} value={other ? "otro" : method} disabled={disabled}
          aria-invalid={Boolean(errorId)} aria-describedby={errorId}
          onChange={event => {
            const next = event.target.value;
            setOther(next === "otro");
            change(next === "otro" ? "" : next);
          }}>
          <option value="">Sin indicar</option>
          {MEDIOS_DE_PAGO_NOMBRES.map(nombre => <option key={nombre}>{nombre}</option>)}
          <option value="otro">Otro</option>
        </select>
      </label>
      {other && <label>Otra forma de pago
        <input name="method" value={method} onChange={event => change(event.target.value)}
          maxLength={60} disabled={disabled} aria-invalid={Boolean(errorId)} aria-describedby={errorId} />
      </label>}
    </>
  );
}
