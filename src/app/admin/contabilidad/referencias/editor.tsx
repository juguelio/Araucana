"use client";
import { useActionState, useEffect, useState } from "react";
import {
  fields,
  display,
  empty,
  type Person,
  type Field,
} from "@/lib/accounting/referencias/working";
import { norm } from "@/lib/accounting/referencias/model";
import ui from "./referencias.module.css";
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
  const [id, setId] = useState(people.find(p => p.id === selected)?.id ?? people[0]?.id ?? "alta"),
    [filter, setFilter] = useState("");
  const person = people.find((p) => p.id === id),
    values = person?.values ?? empty();
  const query = norm(filter);
  const options = query ? people.filter(p => norm(p.name).includes(query)) : people;
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [dirty]);
  function abrir(next: string) {
    if (next === id) {
      setFilter("");
      return;
    }
    if (dirty && !window.confirm("Hay cambios sin guardar. ¿Descartarlos y cambiar de persona?")) return;
    setDirty(false);
    setId(next);
    setFilter("");
  }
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
            placeholder="Nombre o apellido"
            disabled={pending}
            onChange={e => setFilter(e.target.value)}
          />
        </label>
        <label>
          Persona del período
          <select value={id} disabled={pending} onChange={e => abrir(e.target.value)}>
            {!closed && <option value="alta">Agregar persona…</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.sources.map((x) => x.row).join("/") || "alta"}
              </option>
            ))}
          </select>
        </label>
      </div>
      {filter && <div className={ui.resultados}><p role="status">{options.length === 0 ? "Sin coincidencias" : options.length + (options.length === 1 ? " coincidencia" : " coincidencias")}</p>
        {options.length > 0 && <ul>{options.map(p => <li key={p.id}><button type="button" disabled={pending}
          aria-pressed={p.id === id} onClick={() => abrir(p.id)}>{p.name} <small>{p.sources.map(x => x.row).join("/") || "Alta manual"}</small></button></li>)}</ul>}
      </div>}
      <form key={id + ":" + revision} action={action} className={s.editor} onChange={() => setDirty(true)}>
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />
        <fieldset disabled={closed || pending}>
          <legend>{person ? person.name : "Alta en la copia"}</legend>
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
                    href={`?month=${month}&vista=${x.view}&persona=${encodeURIComponent(id)}&fila=${x.row}#fila-${x.row}`}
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
