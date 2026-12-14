"use client";

import { useId, useState, type ReactNode } from "react";
import s from "./caja.module.css";

export function DetallesTurno({ nombre, pendiente, children }: { nombre: string; pendiente: boolean; children: ReactNode }) {
  const id = useId();
  const [abierto, mostrar] = useState(false);
  const etiqueta = <>Responsable de caja · {nombre}{pendiente && " · Recepción pendiente"}</>;
  if (!children) return <span className={s.responsable}>{etiqueta}</span>;
  return <div className={s.infoTurno}
    onMouseEnter={() => mostrar(true)} onMouseLeave={() => mostrar(false)}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) mostrar(false); }}
    onKeyDown={e => { if (e.key === "Escape") mostrar(false); }}>
    <button type="button" className={s.responsable} aria-describedby={id}
      onFocus={() => mostrar(true)} onClick={() => mostrar(true)}>{etiqueta}</button>
    <div id={id} role="tooltip" className={s.globo} hidden={!abierto}>{children}</div>
  </div>;
}
