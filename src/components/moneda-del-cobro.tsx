"use client";

import { useState } from "react";
import { CurrencySelect } from "./currency-select";

export function MonedaDelCobro({ currency }: { currency: string }) {
  const [receivedCurrency, setReceivedCurrency] = useState(currency);
  return <>
    <input type="hidden" name="expectedCurrency" value={currency} />
    <label>Moneda recibida
      <CurrencySelect name="paymentCurrency" value={receivedCurrency} onChange={event => setReceivedCurrency(event.target.value)} />
    </label>
    {receivedCurrency !== currency && <label>Importe recibido ({receivedCurrency})
      <input name="paymentAmount" inputMode="decimal" required />
    </label>}
  </>;
}
