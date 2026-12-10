"use client";

import { useState } from "react";
import { CurrencyField } from "./currency-field";

export function MonedaDelCobro({ currency }: { currency: string }) {
  const [receivedCurrency, setReceivedCurrency] = useState(currency);
  return <>
    <input type="hidden" name="expectedCurrency" value={currency} />
    <CurrencyField label="Moneda recibida" name="paymentCurrency" value={receivedCurrency} onValueChange={setReceivedCurrency} />
    {receivedCurrency !== currency && <label>Importe recibido ({receivedCurrency})
      <input name="paymentAmount" inputMode="decimal" required />
    </label>}
  </>;
}
