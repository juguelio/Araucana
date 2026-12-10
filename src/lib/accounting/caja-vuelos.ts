import { aeropuertoLabel, extremoDelVuelo } from "@/lib/airport/airports";
import { airportLocalDay } from "@/lib/airport/data-quality";
import { horaEfectivaDelVuelo, type HorarioDeVuelo } from "@/lib/airport/effective-time";
import { numeroCanonico } from "@/lib/airport/observation-match";
import { sumarCobro, totalesVacios, type MovimientoCaja, type TotalesCobros } from "./caja-detalle";

type Vuelo = HorarioDeVuelo & {
  id: string; number: string; direction: string; origin: string; destination: string;
};
type Traslado = {
  reservationId: string; flightNumber: string; direction: string; serviceDate: Date; flight: Vuelo | null;
};
export type FilaVuelo = TotalesCobros & {
  id: string; numero: string; dia: string; hora: string; sentido: string; aeropuerto: string | null;
  cobros: MovimientoCaja[];
};

const horaLocal = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function fila(id: string, numero: string, dia: string, sentido: string, vuelo?: Vuelo): FilaVuelo {
  return {
    id, numero, dia, sentido, hora: vuelo ? horaLocal.format(horaEfectivaDelVuelo(vuelo)) : "",
    aeropuerto: vuelo ? aeropuertoLabel(extremoDelVuelo(vuelo)) : null,
    cobros: [], ...totalesVacios()
  };
}

function clave(numero: string, fecha: Date, sentido: string) {
  return [airportLocalDay(fecha), sentido, numeroCanonico(numero)].join("|");
}

export function agruparPorVuelo(cobros: MovimientoCaja[], traslados: Traslado[], asignados: Vuelo[], dia: string, medio: string) {
  const vuelos = new Map<string, FilaVuelo>();
  const porClave = new Map<string, FilaVuelo | null>();
  const porReserva = new Map<string, FilaVuelo>();
  const total = totalesVacios();
  const totalDia = totalesVacios();
  function registrar(v: Vuelo) {
    if (vuelos.has(v.id)) return;
    const grupo = fila(v.id, v.number, airportLocalDay(horaEfectivaDelVuelo(v)), v.direction, v);
    vuelos.set(v.id, grupo);
    const k = clave(v.number, v.scheduledAt, v.direction);
    // Si hay dos vuelos del mismo número ese día, no se puede inferir el horario de un registro viejo.
    porClave.set(k, porClave.has(k) ? null : grupo);
  }
  asignados.forEach(registrar);
  for (const t of traslados) if (t.flight) registrar(t.flight);
  for (const t of traslados) {
    const numero = numeroCanonico(t.flightNumber);
    const k = clave(numero, t.serviceDate, t.direction);
    let grupo = t.flight ? vuelos.get(t.flight.id) : porClave.get(k);
    if (!grupo && numero) {
      const id = "historico:" + k;
      grupo = vuelos.get(id) ?? fila(id, numero, airportLocalDay(t.serviceDate), t.direction);
      vuelos.set(id, grupo);
    }
    if (grupo) porReserva.set(t.reservationId, grupo);
  }
  for (const m of cobros) {
    const vuelo = porReserva.get(m.id);
    if (m.fecha !== dia || vuelo?.dia !== dia) continue;
    sumarCobro(totalDia, m);
    if (medio && m.medio !== medio) continue;
    sumarCobro(vuelo, m);
    sumarCobro(total, m);
    vuelo.cobros.push(m);
  }
  const filas = [...vuelos.values()].filter(v => v.dia === dia && (!medio || v.cantidad))
    .sort((a, b) => a.hora.localeCompare(b.hora) || a.numero.localeCompare(b.numero, "es") || a.id.localeCompare(b.id));
  return { filas, total, totalDia };
}
