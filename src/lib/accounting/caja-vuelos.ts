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
  porDia: Map<string, number>; cobros: MovimientoCaja[];
};

export function agruparVuelosPorDia(filas: FilaVuelo[], diaCaja: string) {
  const dias = new Map<string, { dia: string; vuelos: FilaVuelo[]; total: TotalesCobros }>();
  for (const vuelo of filas) {
    const grupo = dias.get(vuelo.dia) ?? { dia: vuelo.dia, vuelos: [], total: totalesVacios() };
    grupo.vuelos.push(vuelo);
    for (const cobro of vuelo.cobros) sumarCobro(grupo.total, cobro);
    dias.set(vuelo.dia, grupo);
  }
  return [...dias.values()].sort((a, b) =>
    Number(b.dia === diaCaja) - Number(a.dia === diaCaja) ||
    Number(!a.dia) - Number(!b.dia) || a.dia.localeCompare(b.dia)
  );
}

const horaLocal = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function fila(id: string, numero: string, dia: string, sentido: string, vuelo?: Vuelo): FilaVuelo {
  return {
    id, numero, dia, sentido, hora: vuelo ? horaLocal.format(horaEfectivaDelVuelo(vuelo)) : "",
    aeropuerto: vuelo ? aeropuertoLabel(extremoDelVuelo(vuelo)) : null,
    porDia: new Map(), cobros: [], ...totalesVacios()
  };
}

function clave(numero: string, fecha: Date, sentido: string) {
  return [airportLocalDay(fecha), sentido, numeroCanonico(numero)].join("|");
}

// El período y la moneda ya se aplicaron a los cobros en Caja. La fecha del traslado identifica
// el vuelo, incluso cuando la plata entró antes o después del día del viaje.
export function agruparPorVuelo(cobros: MovimientoCaja[], traslados: Traslado[], asignados: Vuelo[], medio: string) {
  const vuelos = new Map<string, FilaVuelo>();
  const porClave = new Map<string, FilaVuelo | null>();
  const porReserva = new Map<string, FilaVuelo>();
  const total = totalesVacios();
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
  const sinVuelo = fila("sin-vuelo", "Sin vuelo identificado", "", "");
  for (const m of cobros) {
    if (medio && m.medio !== medio) continue;
    const vuelo = porReserva.get(m.id) ?? sinVuelo;
    sumarCobro(vuelo, m);
    sumarCobro(total, m);
    vuelo.cobros.push(m);
    vuelo.porDia.set(m.fecha, (vuelo.porDia.get(m.fecha) ?? 0) + m.importe);
  }
  const filas = [...vuelos.values()].filter(v => !medio || v.cantidad)
    .sort((a, b) => b.dia.localeCompare(a.dia) || a.hora.localeCompare(b.hora) || a.numero.localeCompare(b.numero, "es") || a.id.localeCompare(b.id));
  const cantidadVuelos = filas.length;
  if (sinVuelo.cantidad) filas.push(sinVuelo);
  return { filas, total, cantidadVuelos };
}
