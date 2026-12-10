"use client";

import { useRouter } from "next/navigation";
import { TemporalField } from "@/components/temporal/temporal-field";
import { enlaceCaja, type Seleccion } from "./periodo";

export function FechaCaja({ fecha, texto, seleccion }: {
  fecha: string; texto: string; seleccion: Seleccion;
}) {
  const router = useRouter();
  return <TemporalField kind="date" aria-label="Elegir día de caja"
    pickerLabel={texto} value={fecha} onValueChange={clave => {
      if (clave) router.push(enlaceCaja(clave, seleccion), { scroll: false });
    }} />;
}
