"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TemporalField } from "@/components/temporal/temporal-field";
import { Icono } from "./caja/presentacion";
import s from "./caja/caja.module.css";

export function SelectorPeriodo({ dia = false, valor, etiqueta, base, filtros, anterior, siguiente, actual }: {
  dia?: boolean; valor: string; etiqueta: string; base: string; filtros: string;
  anterior: string; siguiente: string; actual?: string;
}) {
  const router = useRouter();
  const periodo = dia ? "Día" : "Mes";
  return <div className={s.barraFecha}>
    <nav className={s.calendario} aria-label={periodo + " de contabilidad"}>
      <Link href={anterior} scroll={false} aria-label={periodo + " anterior"}><Icono nombre="anterior" /></Link>
      <TemporalField kind={dia ? "date" : "month"} aria-label={periodo} value={valor} pickerLabel={etiqueta}
        onValueChange={nuevo => {
          if (!nuevo || nuevo === valor) return;
          const query = new URLSearchParams(filtros);
          query.set(dia ? "fecha" : "month", nuevo);
          router.push(base + "?" + query, { scroll: false });
        }} />
      <Link href={siguiente} scroll={false} aria-label={periodo + " siguiente"}><Icono nombre="siguiente" /></Link>
    </nav>
    {actual && <Link href={actual} scroll={false} className={s.hoy}>{dia ? "Hoy" : "Este mes"}</Link>}
  </div>;
}
