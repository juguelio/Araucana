"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { importEmployeeWorkbook } from "./actions";
import type { EmployeeImportPreview, EmployeeImportState } from "./import-state";

const initial: EmployeeImportState = {};

export function EmployeeImportForm() {
  const [state, dispatch, pending] = useActionState(importEmployeeWorkbook, initial);
  const [file, setFile] = useState<File | null>(null);
  const [reviewed, setReviewed] = useState<File | null>(null);
  const [revision, setRevision] = useState(0);
  const preview = file && file === reviewed ? state.preview : undefined;

  function submit(event: FormEvent<HTMLFormElement>, operation: "preview" | "import") {
    event.preventDefault();
    if (!file || pending) return;
    const data = new FormData(event.currentTarget);
    data.set("file", file);
    data.set("operation", operation);
    if (operation === "preview") {
      setReviewed(file);
      setRevision((value) => value + 1);
    }
    startTransition(() => dispatch(data));
  }

  return <>
    <form className="admin-form-grid employees-filter" onSubmit={(event) => submit(event, "preview")}>
      <label>Archivo de jornadas
        <input required type="file" accept=".xlsx" disabled={pending} onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)} />
      </label>
      <div className="form-actions"><button type="submit" className="button" disabled={pending || !file}>
        {pending && !preview ? "Leyendo planilla…" : "Revisar planilla"}
      </button></div>
    </form>
    {state.message && file === reviewed && <p className="form-alert error" role="status">{state.message}</p>}
    {preview && <WorkbookMapping key={revision} preview={preview} pending={pending} onSubmit={(event) => submit(event, "import")} />}
  </>;
}

function WorkbookMapping({ preview, pending, onSubmit }: {
  preview: EmployeeImportPreview;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [destinations, setDestinations] = useState(() => Object.fromEntries(preview.people.map(({ key, match }) => [key, match])));
  const eligible = preview.people.filter(({ key }) => destinations[key] && destinations[key] !== "skip").length;
  const pendingChoices = preview.people.filter(({ key, linked }) => !linked && !destinations[key]);
  const { skipped, ambiguousNames, periods } = preview;

  return <form onSubmit={onSubmit} className="employee-import-mapping">
    <h2>Vista previa</h2>
    <p>{preview.people.length} nombres y {preview.people.reduce((total, person) => total + person.count, 0)} jornadas en {periods.length} meses ({periods[0]} a {periods.at(-1)}).</p>
    {Boolean(skipped.unnamed || skipped.date || skipped.activity || skipped.conflicting || ambiguousNames.length) &&
      <div className="employee-import-review">
        <strong>Registros que requieren revisión en el Excel</strong>
        <ul>
          {skipped.unnamed > 0 && <li>{skipped.unnamed} días en fichas sin nombre.</li>}
          {skipped.date > 0 && <li>{skipped.date} días con fecha fuera del mes de la pestaña.</li>}
          {skipped.activity > 0 && <li>{skipped.activity} días con actividad sin confirmar.</li>}
          {skipped.conflicting > 0 && <li>{skipped.conflicting} días con estados contradictorios.</li>}
          {ambiguousNames.length > 0 && <li>Nombres repetidos en distintas fichas del mismo mes: {ambiguousNames.join(", ")}.</li>}
        </ul>
      </div>}
    <p className="muted">Elegí la ficha de cada persona. Podés vincular varios nombres de la planilla a la misma ficha. Las jornadas ya registradas en el CRM tienen prioridad.</p>
    {pendingChoices.length > 0 && <button type="button" className="ghost-button"
      disabled={pending} onClick={() => setDestinations({ ...destinations, ...Object.fromEntries(pendingChoices.map(({ key }) => [key, "new"])) })}>
      Crear fichas para los nombres pendientes
    </button>}
    <div className="employee-table employee-import-table">
      <table className="data-table">
        <thead><tr><th>Nombre en la planilla</th><th>Jornadas</th><th>Ficha en el CRM</th></tr></thead>
        <tbody>{preview.people.map(({ name, key, count, linked, match }) => (
          <tr key={key}>
            <th scope="row">{name}</th><td>{count}</td>
            <td><select name={`employee:${key}`} aria-label={`Ficha para ${name}`} value={destinations[key]} disabled={pending}
              onChange={(event) => setDestinations({ ...destinations, [key]: event.target.value })}>
              <option value="">Pendiente</option>
              <option value="skip">Omitir</option>
              {!linked && <option value="new">Crear ficha para {name}</option>}
              {preview.employees.filter(({ id }) => !linked || id === match)
                .map(({ id, name: employee, roleLabel, email }) => (
                  <option key={id} value={id}>{employee} · {roleLabel}{email ? ` · ${email}` : ""}</option>
                ))}
            </select></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
    <div className="form-actions">
      <button className="button" disabled={pending || !eligible} type="submit">{pending ? "Importando…" : "Importar jornadas"}</button>
      <p className="muted">{eligible} de {preview.people.length} nombres seleccionados</p>
    </div>
  </form>;
}
