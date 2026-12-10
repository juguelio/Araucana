"use client";

import { useRouter } from "next/navigation";
import { TemporalField } from "@/components/temporal/temporal-field";
import { enlaceCaja, type PeriodoCaja, type Seleccion } from "./periodo";

export function FechaCaja({ fecha, texto, tipo, seleccion }: {
  fecha: string; texto: string; tipo: PeriodoCaja; seleccion: Seleccion;
}) {
  const router = useRouter();
  const mes = tipo === "mes";
  return <TemporalField kind={mes ? "month" : "date"} aria-label={mes ? "Elegir mes" : "Elegir fecha"}
    pickerLabel={texto} value={mes ? fecha.slice(0, 7) : fecha} onValueChange={clave => {
      if (clave) router.push(enlaceCaja(tipo, clave, seleccion), { scroll: false });
    }} />;
}
