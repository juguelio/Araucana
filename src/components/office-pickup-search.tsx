import type { ReactNode } from "react";
import type { AirportOfficePickup } from "@/lib/airport/office-pickup";

export function OfficePickupSearch({ office, direction, checked, disabled, onChange, children }: {
  office: AirportOfficePickup | null;
  direction: "ARRIVAL" | "DEPARTURE";
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  if (!office) return children;
  return <>
    {checked ? <label>Dirección de la sucursal<input readOnly value={office.address} /></label> : children}
    <label className="office-pickup-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M4 21V9l8-5 8 5v12M9 21v-6h6v6M3 21h18" />
      </svg>
      {direction === "ARRIVAL" ? `Ir a ${office.label}` : `Salir desde ${office.label}`}
    </label>
  </>;
}
