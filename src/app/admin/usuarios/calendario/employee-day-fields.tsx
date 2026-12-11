"use client";

import { useRef, useState } from "react";
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover } from "react-aria-components";
import { semanasMes, tituloMes } from "@/components/service-agenda/calendar";
import { TemporalField } from "@/components/temporal/temporal-field";
import { employeeDayRange, employeeWeekdays, MAX_EMPLOYEE_DAY_RANGE } from "@/lib/admin/employee-calendar";
import { normalizarBusqueda } from "@/lib/booking/normalizar-busqueda";
import { fechaUTC, sumarDias } from "@/lib/school-runs/week";

type EmployeeOption = { id: string; name: string; role: string; label: string };

function matchesEmployee(label: string, query: string) {
  const normalized = normalizarBusqueda(label);
  return normalizarBusqueda(query).split(/\s+/).every(word => normalized.includes(word));
}

function SchedulePreview({ from, to, dates }: { from: string; to: string; dates: Date[] }) {
  const scheduled = new Set(dates.map(date => date.toISOString().slice(0, 10)));
  const months = new Map<string, string[]>();
  for (const date of employeeDayRange(from, to) ?? []) {
    const day = date.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    const days = months.get(month);
    if (days) days.push(day);
    else months.set(month, [day]);
  }

  return <details className="span-2 employee-schedule-preview">
    <summary>Ver {dates.length === 1 ? "1 fecha prevista" : `${dates.length} fechas previstas`}</summary>
    <div className="employee-schedule-months" role="region" aria-label="Fechas previstas por mes" tabIndex={0}>
      {[...months].map(([month, days]) => <table key={month}>
        <caption>{tituloMes(fechaUTC(days[0])!)}</caption>
        <thead><tr>{employeeWeekdays.map(day => <th scope="col" key={day.value} aria-label={day.label}>{day.short}</th>)}</tr></thead>
        <tbody>{semanasMes(days).map((week, index) => <tr key={index}>
          {week.map((day, column) => <td key={column} data-scheduled={scheduled.has(day) || undefined}>
            {day && <time dateTime={day} aria-label={scheduled.has(day) ? `${day}, fecha prevista` : undefined}>{Number(day.slice(-2))}</time>}
          </td>)}
        </tr>)}</tbody>
      </table>)}
    </div>
  </details>;
}

export function EmployeeDayFields({ people, employeeId, date, creating }: {
  people: EmployeeOption[]; employeeId?: string; date: string; creating: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [portal, setPortal] = useState<Element>();
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState("");
  const [weekdays, setWeekdays] = useState(() => new Set<string>());
  const hasWeekdays = creating && weekdays.size > 0;
  const dates = hasWeekdays && to ? employeeDayRange(from, to, weekdays) : null;

  return <>
    <ComboBox className="span-2 employee-search" name="employeeId" defaultSelectedKey={employeeId} defaultItems={people}
      defaultFilter={matchesEmployee} menuTrigger="focus" isRequired allowsEmptyCollection
      onOpenChange={open => { if (open) setPortal(input.current?.closest("dialog") ?? undefined); }}>
      <Label>Empleado de la jornada</Label>
      <Input ref={input} placeholder="Buscá por nombre, apellido o rol" autoComplete="off" />
      <Popover className="employee-options" UNSTABLE_portalContainer={portal} offset={5}>
        <ListBox<EmployeeOption> renderEmptyState={() => <div className="employee-options-empty">No hay empleados que coincidan.</div>}>
          {person => <ListBoxItem id={person.id} textValue={person.label} className="employee-option">
            <strong>{person.name}</strong><small>{person.role}</small>
          </ListBoxItem>}
        </ListBox>
      </Popover>
    </ComboBox>
    {creating && <fieldset className="span-2 employee-weekdays">
      <legend>Calendario semanal</legend>
      <p>Marcá los días que trabaja cada semana.</p>
      <div>{employeeWeekdays.map(day => <label key={day.value}>
        <span className="employee-weekday-name" aria-hidden="true"><span>{day.label}</span><abbr title={day.label}>{day.short}</abbr></span>
        <input type="checkbox" name="weekday" value={day.value} checked={weekdays.has(day.value)} aria-label={day.label}
          onChange={({ target: { checked } }) => setWeekdays(previous => {
            const next = new Set(previous);
            if (checked) next.add(day.value);
            else next.delete(day.value);
            return next;
          })} />
      </label>)}</div>
    </fieldset>}
    <TemporalField label="Desde" kind="date" name="from" value={from} onValueChange={setFrom} required />
    <TemporalField label={hasWeekdays ? "Hasta" : "Hasta (opcional)"} kind="date" name="to" value={to} onValueChange={setTo}
      required={hasWeekdays} initialDate={from} min={from || undefined} max={from ? sumarDias(from, MAX_EMPLOYEE_DAY_RANGE - 1) : undefined} />
    {dates?.length ? <SchedulePreview from={from} to={to} dates={dates} /> : creating && (
      <p className="span-2 employee-repeat-hint" aria-live="polite">
        {hasWeekdays && !to && "Elegí hasta qué fecha se repite el horario."}
        {dates?.length === 0 && "Ninguno de los días marcados coincide con esas fechas."}
        {!hasWeekdays && to > from && "Marcá al menos un día en el calendario semanal."}
      </p>
    )}
  </>;
}
