"use client";
import { useActionState, useState } from "react";
import {
  fields,
  display,
  empty,
  type Person,
  type Field,
} from "@/lib/accounting/referencias/working";
import { guardarCopia } from "./guardar";
import { initialAdminFormState } from "../../form-state";
import s from "../haberes/haberes.module.css";
export function Editor({
  people,
  selected,
  month,
  revision,
  closed,
}: {
  people: Person[];
  selected: string;
  month: string;
  revision: number;
  closed: boolean;
}) {
  const [id, setId] = useState(selected || people[0]?.id || "alta"),
    [filter, setFilter] = useState("");
  const person = people.find((p) => p.id === id),
    values = person?.values ?? empty();
  const options = people.filter((p) =>
    p.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()),
  );
  const [state, action, pending] = useActionState(
    guardarCopia,
    initialAdminFormState,
  );
  return (
    <>
      <div className={s.campos}>
        <label>
          Buscar persona
          <input
            type="search"
            value={filter}
            onChange={(e) => {
              const q = e.target.value;
              setFilter(q);
              const match = people.find((p) =>
                p.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()),
              );
              if (match) setId(match.id);
            }}
          />
        </label>
        <label>
          Persona del período
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="alta">Agregar persona…</option>
            {options
              .concat(
                options.some((p) => p.id === id) || !person ? [] : [person],
              )
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.sources.map((x) => x.row).join("/") || "alta"}
                </option>
              ))}
          </select>
        </label>
      </div>
      <form key={id + ":" + revision} action={action} className={s.editor}>
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />
        <fieldset disabled={closed || pending}>
          <legend>{person ? "Corregir persona" : "Alta en la copia"}</legend>
          <label>
            Nombre de la persona
            <input
              name="name"
              defaultValue={person?.name}
              required
              maxLength={140}
            />
          </label>
          <p>
            Origen:{" "}
            {person?.sources.length
              ? person.sources.map((x) => (
                  <a
                    key={x.view + x.row}
                    href={`?month=${month}&vista=${x.view}&fila=${x.row}#fila-${x.row}`}
                  >
                    {x.view} · fila {x.row}　
                  </a>
                ))
              : "Alta manual"}
          </p>
          <h3>Novedades del período</h3>
          <p>
            Vacío significa sin informar; cero es un valor explícito. No se
            calculan tarifas ni descuentos.
          </p>
          <div className={s.campos}>
            {(Object.keys(fields) as Field[]).slice(0, 6).map((k) => (
              <label key={k}>
                {fields[k]}
                <input
                  name={k}
                  inputMode="decimal"
                  defaultValue={display(values[k])}
                  placeholder="Sin informar"
                />
              </label>
            ))}
          </div>
          <h3>Distribución vigente por canal</h3>
          <p>
            Importes finales del canal. No se vuelven a descontar adelantos ni a
            sumar viáticos.
          </p>
          <div className={s.campos}>
            {(Object.keys(fields) as Field[]).slice(6).map((k) => (
              <label key={k}>
                {fields[k]}
                <input
                  name={k}
                  inputMode="decimal"
                  defaultValue={display(values[k])}
                  placeholder="Sin informar"
                />
              </label>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              name="bank"
              value="yes"
              defaultChecked={person?.bank}
            />{" "}
            Destino BPN previsto aunque falte el importe
          </label>
          <button className="button" disabled={pending}>
            Guardar persona
          </button>
        </fieldset>
        {state.message && <p role="alert">{state.message}</p>}
      </form>
    </>
  );
}
export function Precarga({ month }: { month: string }) {
  const [state, action, pending] = useActionState(
    guardarCopia,
    initialAdminFormState,
  );
  return (
    <details>
      <summary>Recuperar cantidades del Excel original antes de editar</summary>
      <p>
        Para importaciones anteriores: sólo se lee el mismo archivo de
        novedades, verificado por huella. No se guardan notas libres ni se
        reemplaza la fuente.
      </p>
      <form action={action}>
        <input type="hidden" name="id" value="precarga" />
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="revision" value="0" />
        <input
          aria-label="Original de novedades"
          type="file"
          name="source"
          accept=".xlsx"
          required
        />
        <button disabled={pending}>Precargar cantidades explícitas</button>
        {state.message && <p role="status">{state.message}</p>}
      </form>
    </details>
  );
}
