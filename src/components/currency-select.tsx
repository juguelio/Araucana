import type { ComponentProps } from "react";

export function CurrencySelect({ name = "currency", ...props }: ComponentProps<"select">) {
  const original = props.value ?? props.defaultValue;
  return <select {...props} name={name}>
    <option value="ARS">Pesos argentinos (ARS)</option>
    <option value="USD">Dólares estadounidenses (USD)</option>
    {typeof original === "string" && original && original !== "ARS" && original !== "USD" &&
      <option value={original}>{original}</option>}
  </select>;
}
