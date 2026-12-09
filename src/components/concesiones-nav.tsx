import Link from "next/link";
import { SCHOOL_RUN_KINDS, type SchoolRunKind } from "@/lib/school-runs/kinds";
import "./concesiones-nav.css";

type ConcesionesNavProps = {
  actual: SchoolRunKind | "todos";
  fecha?: string;
  mes?: string;
  query?: string;
};

/** Cambiar de tipo conserva los filtros de la agenda y vuelve a la primera página. */
export function ConcesionesNav({ actual, fecha, mes, query }: ConcesionesNavProps) {
  const base = mes ? "/admin/escolares/mes" : "/admin/escolares";
  const secciones = [{ value: "todos", tabLabel: "Todos" }, ...SCHOOL_RUN_KINDS];
  return (
    <nav className="cn-modulo-nav" aria-label="Concesiones">
      {secciones.map(({ value, tabLabel }) => {
        const params = new URLSearchParams(query);
        if (value === "todos") params.delete("tipo");
        else params.set("tipo", value);
        if (fecha) params.set("fecha", fecha);
        if (mes) params.set("mes", mes);
        return <Link key={value} href={params.size ? base + "?" + params : base} prefetch={false}
          aria-current={actual === value ? "page" : undefined}>{tabLabel}</Link>;
      })}
    </nav>
  );
}
