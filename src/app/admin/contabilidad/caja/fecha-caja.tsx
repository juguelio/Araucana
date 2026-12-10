"use client";

import { useRouter } from "next/navigation";
import { TemporalField } from "@/components/temporal/temporal-field";
import { enlaceCaja, type PeriodoCaja, type VistaCaja } from "./periodo";

export function FechaCaja({ fecha, texto, tipo, vista, moneda }: {
  fecha: string; texto: string; tipo: PeriodoCaja; vista: VistaCaja; moneda: string;
}) {
  const router = useRouter();
  const mes = tipo === "mes";
  return <TemporalField kind={mes ? "month" : "date"} aria-label={mes ? "Elegir mes" : "Elegir fecha"}
    pickerLabel={texto} value={mes ? fecha.slice(0, 7) : fecha} onValueChange={clave => {
      if (clave) router.push(enlaceCaja(tipo, clave, { vista, moneda }), { scroll: false });
    }} />;
}
