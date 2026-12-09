import Link from "next/link";
import type { ReactNode } from "react";
import { etiquetaDeSemana, fechaUTC, lunesDe } from "@/lib/school-runs/week";
import "./driver-week-table.css";

const diaCorto = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const mesCorto = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });

type DriverRow<T> = { clave: string; nombre: string; total: number; dias: Map<string, T[]> };

export function DriverWeekTable<T>({ dias, hoy, choferes, hrefDia, renderServicio, singular, plural, vacio, label }: {
  dias: string[];
  hoy: string;
  choferes: DriverRow<T>[];
  hrefDia: (dia: string) => string;
  renderServicio: (servicio: T, dia: string, index: number) => ReactNode;
  singular: string;
  plural: string;
  vacio: string;
  label?: string;
}) {
  return (
    <section className="cn-choferes" data-month={dias.length > 7 || undefined} aria-label={label ?? `Semana por chofer del ${etiquetaDeSemana(lunesDe(dias[0]))}`}>
      <div className="cn-choferes-scroll">
        <table className="cn-choferes-tabla">
          <thead>
            <tr>
              <th>Chofer</th>
              {dias.map((dia) => {
                const fecha = fechaUTC(dia)!;
                return <th key={dia} data-hoy={dia === hoy || undefined}><Link href={hrefDia(dia)}><span>{diaCorto.format(fecha)}</span><strong>{fecha.getUTCDate()}</strong><small>{mesCorto.format(fecha)}</small></Link></th>;
              })}
            </tr>
          </thead>
          <tbody>
            {choferes.length === 0 ? (
              <tr><td colSpan={dias.length + 1} className="cn-choferes-vacio">{vacio}</td></tr>
            ) : choferes.map((chofer) => (
              <tr key={chofer.clave}>
                <th scope="row"><strong>{chofer.nombre}</strong><small>{chofer.total} {chofer.total === 1 ? singular : plural}</small></th>
                {dias.map((dia) => (
                  <td key={dia} data-hoy={dia === hoy || undefined}>
                    {(chofer.dias.get(dia) ?? []).slice(0, 3).map((servicio, index) => renderServicio(servicio, dia, index))}
                    {(chofer.dias.get(dia)?.length ?? 0) > 3 && <Link className="cn-choferes-mas" href={hrefDia(dia)}>Ver el día completo →</Link>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
