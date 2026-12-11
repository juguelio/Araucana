import { ACCOUNTING_CATEGORY_LABELS, EXPENSE_CATEGORIES, EXPENSE_METHOD_LABELS, type AccountingCategory, type ExpenseMethod } from "@/lib/accounting/types";
import type { EgresoBancario } from "@/lib/bank/egresos-existentes";
import { conciliarEgresoAction, vincularEgresoAction } from "./actions";

const fecha = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "UTC" });

export function etiquetaEgreso(e: EgresoBancario) {
  return [fecha.format(e.occurredAt), ACCOUNTING_CATEGORY_LABELS[e.category as AccountingCategory] ?? e.category,
    e.vendor, e.vehicle?.name, e.user?.name, EXPENSE_METHOD_LABELS[e.method as ExpenseMethod] ?? e.method, e.notes]
    .filter(Boolean).join(" · ");
}

export function EgresoDelDebito({ id, opciones }: { id: string; opciones: EgresoBancario[] }) {
  const alta = <form action={conciliarEgresoAction} className="banco-form">
    <input type="hidden" name="transactionId" value={id} />
    <select name="category" aria-label="Categoría del nuevo egreso" defaultValue="OTHER" required>
      {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{ACCOUNTING_CATEGORY_LABELS[c]}</option>)}
    </select>
    <button className="button" type="submit">Crear egreso</button>
  </form>;

  if (!opciones.length) return <>
    <p className="banco-meta">Sin egresos disponibles por este importe y moneda.</p>
    {alta}
  </>;
  return <>
    <form action={vincularEgresoAction} className="banco-form">
      <input type="hidden" name="transactionId" value={id} />
      <label htmlFor={`egreso-${id}`}>Egreso ya cargado</label>
      <select id={`egreso-${id}`} name="entryId" defaultValue={opciones.length === 1 ? opciones[0].id : ""} required>
        <option value="" disabled>Elegí entre {opciones.length} egresos</option>
        {opciones.map(e => <option key={e.id} value={e.id}>{etiquetaEgreso(e)}</option>)}
      </select>
      <button className="button" type="submit">Vincular egreso</button>
    </form>
    <details className="banco-form-secundario"><summary>Crear otro egreso</summary>{alta}</details>
  </>;
}
