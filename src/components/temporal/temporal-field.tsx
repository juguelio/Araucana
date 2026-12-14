"use client";

import { useEffect, useId, useRef, useState, type AriaAttributes, type ReactNode } from "react";
import { Button, DialogTrigger, Popover } from "react-aria-components";
import { TemporalEditor, type TemporalDraft } from "./temporal-editor";
import { useTemporalCopy } from "./locale";
import { displayTemporal, isOffered, parseTemporal, type TemporalKind, type TemporalLimits } from "./values";
import styles from "./temporal.module.css";

type Props = TemporalLimits & Pick<AriaAttributes, "aria-label" | "aria-invalid" | "aria-describedby"> & {
  kind: TemporalKind;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  initialDate?: string;
  onPartialDateChange?: (day: string) => void;
  emptyAction?: string;
  placeholder?: string;
  pickerLabel?: string;
  label?: ReactNode;
  className?: string;
  children?: ReactNode;
};

function PickerIcon({ time }: { time: boolean }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {time ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> :
      <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18" /></>}
  </svg>;
}

export function TemporalField({ kind, id, name, value, defaultValue = "", onValueChange, required, disabled,
  initialDate, onPartialDateChange, emptyAction, placeholder, pickerLabel, label: caption, className, children, min, max, availableValues, ...aria }: Props) {
  const copy = useTemporalCopy();
  const fieldId = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [local, setLocal] = useState<string>();
  const committed = value ?? local ?? defaultValue;
  const [edit, setEdit] = useState<{ original: string; published: string; text: string; partial?: TemporalDraft } | null>(null);
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [container, setContainer] = useState<Element>();
  const activeEdit = edit && (edit.original === committed || edit.published === committed) ? edit : null;
  const text = activeEdit?.text ?? displayTemporal(kind, committed);
  const parsed = parseTemporal(kind, text);
  const limits = { min, max, availableValues };
  const error = activeEdit?.partial ? copy.incomplete : parsed === null ? copy.invalid : parsed && !isOffered(parsed, limits) ? copy.unavailable : "";
  const hint = kind === "time" ? "HH:MM" : kind === "month" ? copy.monthHint :
    kind === "date" ? copy.dateHint : `${initialDate ? displayTemporal("date", initialDate) : copy.dateHint} HH:MM`;

  useEffect(() => { input.current?.setCustomValidity(error); }, [error]);

  useEffect(() => {
    const form = trigger.current?.form;
    function reset() {
      setLocal(undefined);
      setEdit(null);
      setTouched(false);
      setOpen(false);
    }
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);

  function publish(next: string) {
    if (value === undefined) setLocal(next);
    if (next !== committed) onValueChange?.(next);
  }

  function type(text: string) {
    const next = parseTemporal(kind, text);
    const published = next && isOffered(next, limits) ? next : "";
    setEdit({ original: committed, published, text });
    publish(published);
  }

  function keepPartial(partial: TemporalDraft) {
    const day = partial.day?.toString();
    const clock = `${partial.hour || "HH"}:${partial.minute || "MM"}`;
    const hasSelection = Boolean(day || partial.hour || partial.minute);
    const dateText = day ? displayTemporal("date", day) : copy.dateHint;
    const text = kind === "time" ? clock : kind === "date" ? dateText : `${dateText} ${clock}`;
    setEdit(hasSelection ? { original: committed, published: "", text, partial } : null);
    publish("");
    if (day) onPartialDateChange?.(day);
  }

  function toggle(visible: boolean) {
    if (visible) {
      const owner = input.current?.labels?.[0];
      const fieldLabel = aria["aria-label"] || owner?.innerText.trim() || copy[kind];
      setLabel(fieldLabel.split("\n")[0]);
      setContainer(trigger.current?.closest("dialog, [role=dialog], [data-temporal-overlay-root]") ?? undefined);
    }
    setOpen(visible);
  }

  const actionOnly = Boolean(emptyAction && !committed && !text && !required);
  const control = <span className={styles.field} data-temporal-kind={kind} data-action={actionOnly || undefined} data-shortcut={Boolean(pickerLabel) || undefined}>
    {!pickerLabel && !actionOnly && <input ref={input} id={id ?? fieldId} type="text" className={styles.input} value={text}
      autoComplete="off" spellCheck={false} placeholder={placeholder ?? hint} disabled={disabled} required={required}
      inputMode={kind === "time" || kind === "month" || kind === "date" ? "numeric" : "text"}
      {...aria} aria-invalid={aria["aria-invalid"] || (touched && Boolean(error)) || undefined}
      onChange={event => type(event.target.value)}
      onBlur={() => { setTouched(true); if (!error) setEdit(null); }}
      onKeyDown={event => {
        if (event.key === "ArrowDown" && event.altKey) {
          event.preventDefault();
          toggle(true);
        }
      }} />}
    <DialogTrigger isOpen={open} onOpenChange={toggle}>
      <Button ref={trigger} id={actionOnly || pickerLabel ? id ?? fieldId : undefined} type="button" isDisabled={disabled} className={styles.trigger}
        aria-label={pickerLabel || (actionOnly ? emptyAction : `${copy.open} · ${aria["aria-label"] || copy[kind]}`)}>
        {actionOnly ? emptyAction : <PickerIcon time={kind === "time"} />}{pickerLabel && activeEdit?.partial ? text : pickerLabel}
      </Button>
      <Popover placement="bottom start" offset={5} containerPadding={8} className={styles.popover}
        UNSTABLE_portalContainer={container}>
        <TemporalEditor kind={kind} value={parsed ?? committed} initialDate={initialDate} label={label}
          partial={activeEdit?.partial} onPartialChange={keepPartial}
          required={required || Boolean(pickerLabel)} limits={limits} onClose={() => setOpen(false)} onValueChange={next => {
            publish(next);
            setEdit(null);
            setTouched(false);
          }} />
      </Popover>
    </DialogTrigger>
    {name && <input name={name} type="hidden" value={error ? "" : parsed ?? ""} disabled={disabled} />}
  </span>;
  if (caption === undefined && !className && !children) return control;
  return <div className={[styles.labelGroup, className].filter(Boolean).join(" ")}>
    {caption && <label htmlFor={id ?? fieldId}>{caption}</label>}
    {control}
    {children}
  </div>;
}
