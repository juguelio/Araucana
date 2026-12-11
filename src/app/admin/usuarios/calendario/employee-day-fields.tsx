"use client";

import { useRef, useState } from "react";
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover } from "react-aria-components";
import { TemporalField } from "@/components/temporal/temporal-field";
import { employeeDayRange, employeeWeekdays, MAX_EMPLOYEE_DAY_RANGE } from "@/lib/admin/employee-calendar";
import { normalizarBusqueda } from "@/lib/booking/normalizar-busqueda";
import { sumarDias } from "@/lib/school-runs/week";

type EmployeeOption = { id: string; name: string; role: string; label: string };

function matchesEmployee(label: string, query: string) {
  const normalized = normalizarBusqueda(label);
  return normalizarBusqueda(query).split(/\s+/).every(word => normalized.includes(word));
}

export function EmployeeDayFields({ people, employeeId, date, creating }: {
  people: EmployeeOption[]; employeeId?: string; date: string; creating: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [portal, setPortal] = useState<Element>();
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState("");
  const [weekdays, setWeekdays] = useState(new Set<string>());
  const repeating = creating && Boolean(from && to && from < to);
  const count = repeating ? employeeDayRange(from, to, weekdays)?.length ?? 0 : 0;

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
    <TemporalField label="Desde" kind="date" name="from" value={from} onValueChange={setFrom} required />
    <TemporalField label="Hasta (opcional)" kind="date" name="to" value={to} onValueChange={setTo}
      initialDate={from} min={from || undefined} max={from ? sumarDias(from, MAX_EMPLOYEE_DAY_RANGE - 1) : undefined} />
    {creating && (repeating ? <fieldset className="span-2 employee-weekdays">
      <legend>Días de la semana</legend>
      <div>{employeeWeekdays.map(day => <label key={day.value}>
        <input type="checkbox" name="weekday" value={day.value} checked={weekdays.has(day.value)} aria-label={day.label}
          onChange={event => {
            const next = new Set(weekdays);
            if (event.target.checked) next.add(day.value);
            else next.delete(day.value);
            setWeekdays(next);
          }} />
        <span aria-hidden="true">{day.short}</span>
      </label>)}</div>
      <p aria-live="polite">{weekdays.size ? `${count} ${count === 1 ? "fecha coincide" : "fechas coinciden"} con la selección.` : "Marcá los días que trabaja cada semana."}</p>
    </fieldset> : <p className="span-2 employee-repeat-hint">Completá la fecha de fin para repetir la jornada por días de la semana.</p>)}
  </>;
}
