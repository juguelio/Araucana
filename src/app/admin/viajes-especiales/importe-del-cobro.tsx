"use client";

import { useState } from "react";
import { CurrencyField } from "@/components/currency-field";

export function ImporteDelCobro({ currency, receivedCurrency, amount, appliedAmount }: {
  currency: string; receivedCurrency?: string; amount?: string; appliedAmount?: string;
}) {
  const [moneda, elegirMoneda] = useState(receivedCurrency ?? currency);
  return <>
    <input type="hidden" name="currency" value={currency} />
    <CurrencyField label="Moneda recibida" name="paymentCurrency" value={moneda} onValueChange={elegirMoneda} />
    <label>Importe recibido ({moneda})<input name="amount" inputMode="decimal" required defaultValue={amount} /></label>
    {moneda !== currency && <label>Equivalente aplicado ({currency})
      <input name="appliedAmount" inputMode="decimal" required defaultValue={appliedAmount} />
    </label>}
  </>;
}
