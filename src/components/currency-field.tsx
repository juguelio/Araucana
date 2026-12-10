"use client";

import { useId } from "react";
import styles from "./currency-field.module.css";

const currencies = [
  { code: "ARS", text: "Pesos", name: "Pesos argentinos (ARS)" },
  { code: "USD", text: "Dólares", name: "Dólares estadounidenses (USD)" }
];

type CurrencyFieldProps = {
  label: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (currency: string) => void;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
  errorId?: string;
};

export function CurrencyField({ label, name, value, defaultValue, onValueChange, disabled, required, compact, errorId }: CurrencyFieldProps) {
  const id = useId();
  const current = (value ?? defaultValue) || "ARS";
  const options = currencies.some(({ code }) => code === current)
    ? currencies
    : [...currencies, { code: current, text: "", name: current }];

  return <span className={compact ? `${styles.field} ${styles.compact}` : styles.field}
    role="radiogroup" aria-labelledby={id} aria-disabled={disabled || undefined} aria-required={required || undefined}>
    <span id={id} className={compact ? "sr-only" : styles.label}>{label}</span>
    <span className={styles.options}>
      {options.map(option => <label className={styles.option} key={option.code}>
        <input className={styles.radio} type="radio" name={name ?? id} value={option.code}
          aria-label={option.name} aria-invalid={Boolean(errorId) || undefined} aria-describedby={errorId}
          disabled={disabled} required={required}
          checked={value === undefined ? undefined : current === option.code}
          defaultChecked={value === undefined ? current === option.code : undefined}
          onChange={onValueChange && (() => onValueChange(option.code))} />
        <span className={styles.code} aria-hidden="true">{option.code}</span>
        {option.text && <span className={styles.hint} aria-hidden="true">{option.text}</span>}
      </label>)}
    </span>
  </span>;
}
