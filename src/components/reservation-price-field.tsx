import type { ComponentProps, ReactNode } from "react";
import type { CollectionCurrency } from "@/lib/payments/currency";
import { CurrencyField } from "./currency-field";
import styles from "./reservation-price-field.module.css";

type ReservationPriceFieldProps = {
  label: string;
  currency: string;
  overrideCurrency?: CollectionCurrency;
  currencyLabel?: string;
  onCurrencyChange?: (currency: CollectionCurrency | undefined) => void;
  input: ComponentProps<"input">;
  children?: ReactNode;
};

export function ReservationPriceField({ label, currency, overrideCurrency, currencyLabel = "Moneda del precio",
  onCurrencyChange, input, children }: ReservationPriceFieldProps) {
  const selectedCurrency = overrideCurrency ?? currency;
  return <div className={onCurrencyChange ? `${styles.price} ${styles.withCurrency}` : styles.price}>
    <label>
      {label} ({selectedCurrency})
      <input inputMode="decimal" {...input} />
      {children}
    </label>
    {onCurrencyChange && <CurrencyField label={currencyLabel} value={selectedCurrency} disabled={input.disabled}
      onValueChange={value => {
        if (value === "ARS" || value === "USD") onCurrencyChange(value === currency ? undefined : value);
      }} />}
  </div>;
}
