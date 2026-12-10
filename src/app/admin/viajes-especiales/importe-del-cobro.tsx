"use client";

import { useState } from "react";
import { CurrencySelect } from "@/components/currency-select";

export function ImporteDelCobro({ currency, receivedCurrency, amount, appliedAmount }: {
  currency: string; receivedCurrency?: string; amount?: string; appliedAmount?: string;
}) {
  const [moneda, elegirMoneda] = useState(receivedCurrency ?? currency);
  return <>
    <input type="hidden" name="currency" value={currency} />
    <label>Moneda recibida
      <CurrencySelect name="paymentCurrency" value={moneda} onChange={event => elegirMoneda(event.target.value)} />
    </label>
    <label>Importe recibido ({moneda})<input name="amount" inputMode="decimal" required defaultValue={amount} /></label>
    {moneda !== currency && <label>Equivalente aplicado ({currency})
      <input name="appliedAmount" inputMode="decimal" required defaultValue={appliedAmount} />
    </label>}
  </>;
}
