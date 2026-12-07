"use client";

import { useState } from "react";
import { Button, Calendar, CalendarCell, CalendarGrid, DateField, DateInput, DateSegment,
  Dialog, Heading, I18nProvider, Label } from "react-aria-components";
import { CalendarDate, parseDate, today } from "@internationalized/date";
import { ZONA_OPERATIVA } from "@/lib/booking/schedule-days";
import { useTemporalCopy } from "./locale";
import { isOffered, type TemporalKind, type TemporalLimits } from "./values";
import styles from "./temporal.module.css";

type EditorProps = {
  kind: TemporalKind;
  value: string;
  initialDate?: string;
  label: string;
  limits: TemporalLimits;
  required?: boolean;
  partial?: TemporalDraft;
  onPartialChange: (draft: TemporalDraft) => void;
  onValueChange: (value: string) => void;
  onClose: () => void;
};

function validDay(raw?: string) {
  try { return raw ? parseDate(raw.slice(0, 10)) : null; } catch { return null; }
}

const clockOptions = (count: number) => Array.from({ length: count }, (_, n) => String(n).padStart(2, "0"));
const hours = clockOptions(24);
const minutes = clockOptions(60);

function MonthGrid({ value, focus, onFocus, onSelect, limits }: {
  value: string; focus: CalendarDate; onFocus: (date: CalendarDate) => void;
  onSelect: (value: string) => void; limits: TemporalLimits;
}) {
  const copy = useTemporalCopy();
  const monthFormat = new Intl.DateTimeFormat(copy.tag, { month: "short", timeZone: "UTC" });
  const canVisit = (year: number) => year >= 1 && year <= 9999 &&
    (!limits.min || year >= Number(limits.min.slice(0, 4))) && (!limits.max || year <= Number(limits.max.slice(0, 4)));
  return <>
    <div className={styles.navigation}>
      <Button type="button" aria-label={copy.previous} isDisabled={!canVisit(focus.year - 1)}
        onPress={() => onFocus(focus.subtract({ years: 1 }))}>‹</Button>
      <strong aria-live="polite">{focus.year}</strong>
      <Button type="button" aria-label={copy.next} isDisabled={!canVisit(focus.year + 1)}
        onPress={() => onFocus(focus.add({ years: 1 }))}>›</Button>
    </div>
    <div className={styles.months} role="group" aria-label={copy.month}>
      {Array.from({ length: 12 }, (_, index) => {
        const month = focus.set({ month: index + 1 }).toString().slice(0, 7);
        return <Button key={month} type="button" aria-pressed={month === value} isDisabled={!isOffered(month, limits)}
          onPress={() => onSelect(month)}>{monthFormat.format(new Date(Date.UTC(2000, index, 1)))}</Button>;
      })}
    </div>
  </>;
}

export type TemporalDraft = { day: CalendarDate | null; hour: string; minute: string };

function draftValue(kind: TemporalKind, { day, hour, minute }: TemporalDraft) {
  if (kind === "date") return day?.toString() ?? "";
  if (!hour || !minute) return "";
  if (kind === "time") return `${hour}:${minute}`;
  return day ? `${day}T${hour}:${minute}` : "";
}

export function TemporalEditor({ kind, value, initialDate, label, required, limits, partial, onPartialChange, onValueChange, onClose }: EditorProps) {
  const copy = useTemporalCopy();
  const hasDay = kind === "date" || kind === "datetime-local";
  const hasTime = kind === "time" || kind === "datetime-local";
  const initialDay = validDay(kind === "month" && value ? value + "-01" : value) ?? validDay(initialDate);
  const [initialHour = "", initialMinute = ""] = (kind === "time" ? value : value.split("T")[1] ?? "").split(":");
  const [draft, setDraft] = useState<TemporalDraft>(partial ?? {
    day: kind === "date" ? validDay(value) : initialDay, hour: initialHour, minute: initialMinute
  });
  const { day, hour, minute } = draft;
  const current = today(ZONA_OPERATIVA);
  const dayLimits = { min: limits.min?.slice(0, 10), max: limits.max?.slice(0, 10), availableValues: hasTime ? limits.availableValues?.map(item => item.slice(0, 10)) : limits.availableValues };
  const firstOffered = limits.availableValues?.[0];
  const first = validDay(kind === "month" && firstOffered ? firstOffered + "-01" : firstOffered);
  const earliest = validDay(kind === "month" && limits.min ? limits.min + "-01" : limits.min);
  const latest = validDay(kind === "month" && limits.max ? limits.max + "-01" : limits.max);
  const [focus, setFocus] = useState(partial?.day ?? initialDay ?? first ??
    (earliest && current.compare(earliest) < 0 ? earliest : latest && current.compare(latest) > 0 ? latest : current));
  const selected = draftValue(kind, draft);

  function commit(next: string, close: boolean) {
    if (!next || !isOffered(next, limits)) return;
    onValueChange(next);
    if (close) onClose();
  }

  function change(parts: Partial<TemporalDraft>, close: boolean) {
    const next = { ...draft, ...parts };
    setDraft(next);
    const complete = draftValue(kind, next);
    if (complete) commit(complete, close);
    else onPartialChange(next);
  }

  function chooseDay(next: CalendarDate | null, fromCalendar: boolean) {
    if (next) setFocus(next);
    change({ day: next }, fromCalendar && (!hasTime || !day));
  }

  return <I18nProvider locale={copy.tag}>
    <Dialog className={styles.dialog} aria-label={label || copy[kind]}>
      <Heading slot="title" className={styles.title}>{label || copy[kind]}</Heading>
      {(hasDay || hasTime) && <div className={styles.fields}>
        {hasDay && <DateField value={day} onChange={date => chooseDay(date, false)} granularity="day" shouldForceLeadingZeros className={styles.part}>
          <Label>{copy.date}</Label>
          <DateInput>{segment => <DateSegment segment={segment} />}</DateInput>
        </DateField>}
        {hasTime && <>
          <label className={styles.clockPart}>{copy.hours}
            <select value={hour} onChange={event => change({ hour: event.target.value }, !hour && Boolean(minute))}>
              <option value="" disabled>HH</option>
              {hours.map(h => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
          <label className={styles.clockPart}>{copy.minutes}
            <select value={minute} onChange={event => change({ minute: event.target.value }, true)}>
              <option value="" disabled>MM</option>
              {minutes.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
        </>}
      </div>}
      {hasDay && <>
        <div className={styles.shortcuts}>
          {[current, current.add({ days: 1 })].map((d, index) => <Button key={d.toString()} type="button"
            isDisabled={!isOffered(d.toString(), dayLimits)} onPress={() => chooseDay(d, true)}>{index ? copy.tomorrow : copy.today}</Button>)}
        </div>
        <Calendar aria-label={copy.date} value={day} onChange={date => chooseDay(date, true)} focusedValue={focus} onFocusChange={setFocus}
          firstDayOfWeek="mon" minValue={earliest ?? undefined} maxValue={latest ?? undefined}
          isDateUnavailable={date => !isOffered(date.toString(), dayLimits)} className={styles.calendar}>
          <div className={styles.navigation}>
            <Button type="button" slot="previous" aria-label={copy.previous}>‹</Button>
            <Heading />
            <Button type="button" slot="next" aria-label={copy.next}>›</Button>
          </div>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
        </Calendar>
      </>}
      {kind === "month" && <MonthGrid value={value} focus={focus} onFocus={setFocus} onSelect={month => commit(month, true)} limits={limits} />}
      {selected && !isOffered(selected, limits) && <p className={styles.error} role="status">{copy.unavailable}</p>}
      <div className={styles.actions}>
        {!required && (value || partial) && <Button type="button" onPress={() => { onValueChange(""); onClose(); }}>{copy.clear}</Button>}
        <Button type="button" onPress={onClose}>{copy.close}</Button>
      </div>
    </Dialog>
  </I18nProvider>;
}
