"use client";

import { useId, useState, type ReactNode } from "react";
import styles from "./place-picker.module.css";

export function PickupMapSection({ hasPoint, disabled, children, label = "Ubicar en el mapa" }: {
  hasPoint: boolean; disabled: boolean; children: ReactNode; label?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const visible = open || hasPoint;
  return <div>
    {!hasPoint && <button type="button" className={styles.pointLink} disabled={disabled}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {open ? "Ocultar mapa" : label}
    </button>}
    <div id={id}>{visible && children}</div>
  </div>;
}
