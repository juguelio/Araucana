"use client";

/** Imprimir/guardar en PDF el voucher (#166). En papel sale sólo el documento, sin menú ni botones. */
export function PrintButton({ label = "Imprimir o guardar en PDF" }: { label?: string }) {
  return (
    <button className="button" type="button" onClick={() => window.print()}>
      {label}
    </button>
  );
}
