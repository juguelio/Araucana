"use client";

import { useId, useState } from "react";
import { esMedioDePago, MEDIOS_DE_PAGO_NOMBRES } from "@/lib/booking/payment-methods";

const iconosDePago = {
  Efectivo: <><rect x="2" y="5" width="20" height="14" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M5 9h2m10 6h2" /></>,
  Transferencia: <path d="M3 8h17m-5-5 5 5-5 5M21 16H4m5-5-5 5 5 5" />,
  Tarjeta: <><rect x="2" y="4" width="20" height="16" rx="3" /><path d="M2 9h20M6 15h4" /></>,
  Otro: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  "Sin indicar": <><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></>
};

type Props = {
  form?: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  errorId?: string;
  tarjetas?: boolean;
};

export function FormaDePagoCampo({ form, defaultValue = "", value, onValueChange, disabled, errorId, tarjetas = false }: Props) {
  const labelId = useId();
  const [draft, setDraft] = useState(defaultValue);
  const method = value ?? draft;
  const [other, setOther] = useState(Boolean(method && !esMedioDePago(method)));

  function change(next: string) {
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  function elegir(next: string) {
    setOther(next === "otro");
    change(next === "otro" ? "" : next);
  }

  return (
    <>
      {tarjetas ? (
        <fieldset className="formas-pago-tarjetas" disabled={disabled}>
          <legend>Forma de pago</legend>
          <div className="formas-pago-grilla">
            {([...MEDIOS_DE_PAGO_NOMBRES, "Otro", "Sin indicar"] as const).map(nombre => {
              const opcion = nombre === "Otro" ? "otro" : nombre === "Sin indicar" ? "" : nombre;
              return (
                <label className="forma-pago-tarjeta" key={nombre}>
                  <input form={form} type="radio" name={labelId} value={opcion} checked={(other ? "otro" : method) === opcion}
                    aria-invalid={errorId ? true : undefined} aria-describedby={errorId}
                    onChange={() => elegir(opcion)} />
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{iconosDePago[nombre]}</svg>
                  <span>{nombre}</span>
                </label>
              );
            })}
          </div>
          {!other && <input form={form} type="hidden" name="method" value={method} />}
        </fieldset>
      ) : <label><span id={labelId}>Forma de pago</span>
        <select form={form} aria-labelledby={labelId} name={other ? undefined : "method"} value={other ? "otro" : method} disabled={disabled}
          aria-invalid={Boolean(errorId)} aria-describedby={errorId}
          onChange={event => elegir(event.target.value)}>
          <option value="">Sin indicar</option>
          {MEDIOS_DE_PAGO_NOMBRES.map(nombre => <option key={nombre}>{nombre}</option>)}
          <option value="otro">Otro</option>
        </select>
      </label>}
      {other && <label>Otra forma de pago
        <input form={form} name="method" value={method} onChange={event => change(event.target.value)}
          maxLength={60} disabled={disabled} aria-invalid={Boolean(errorId)} aria-describedby={errorId} />
      </label>}
    </>
  );
}
