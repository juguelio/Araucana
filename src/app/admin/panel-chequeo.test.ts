import { describe, expect, it } from "vitest";
import { serviciosDeJornada, type EntradaJornada } from "@/lib/operations/jornada";
import { chequeoDelDia, franjaDeHoja, mensajeDeHoja } from "./panel-chequeo";

const dia = "2026-12-04";
const inicio = Date.parse(`${dia}T00:00:00-03:00`);
const fecha = (h: number) => new Date(inicio + h * 3_600_000);
type Asignacion = [vehicleId: string, driverId: string | null] | { vehicleId: string; driverId: string | null; coDriverId?: string };
const viaje = (id: string, desde: number, hasta: number, asignaciones: Asignacion[]) => ({
  id, cliente: `Cliente ${id}`, pasajeros: 10, origen: "San Martín de los Andes", destino: "Neuquén",
  salida: fecha(desde), llegada: fecha(hasta), primerDia: dia, ultimoDia: dia,
  asignaciones: asignaciones.map((a) => Array.isArray(a)
    ? { vehicleId: a[0], driverId: a[1], startsAt: fecha(desde), endsAt: fecha(hasta) }
    : { ...a, startsAt: fecha(desde), endsAt: fecha(hasta) })
});
const entrada = (viajes: ReturnType<typeof viaje>[], escolares: EntradaJornada["escolares"] = []): EntradaJornada =>
  ({ salidas: [], vuelos: [], viajes, chapelco: [], escolares });
const base = {
  dia, manana: [], restricciones: { naves: {}, choferes: {} }, ausentes: {},
  naves: new Map([["n1", "Sprinter 01"], ["n2", "Sprinter 02"]]),
  choferes: new Map([["c1", "Ana Prueba"], ["c2", "Beto Ejemplo"]]),
  telefonos: { c1: "5492972000101", c2: null }
};

describe("Chequeo del día", () => {
  it("separa lo que bloquea: sin nave, sin chofer, nave restringida y chofer ausente", () => {
    const servicios = serviciosDeJornada(entrada([
      viaje("a", 7, 9, []), viaje("b", 8, 10, [["n1", null]]), viaje("c", 11, 13, [["n2", "c2"]])
    ]));
    const chequeo = chequeoDelDia({ ...base, servicios,
      restricciones: { naves: { n1: "RTO vencida hace 6 días" }, choferes: {} }, ausentes: { c2: "Vacaciones" } });
    expect(chequeo.sinNave.map((s) => s.clave)).toEqual(["viaje:a"]);
    expect(chequeo.sinChofer).toMatchObject([{ quien: "Sprinter 01", vehicleId: "n1" }]);
    expect(chequeo.navesRestringidas).toMatchObject([{ quien: "Sprinter 01", motivo: "RTO vencida hace 6 días" }]);
    expect(chequeo.choferesNoDisponibles).toMatchObject([{ quien: "Beto Ejemplo", motivo: "Vacaciones" }]);
    expect(chequeo.pendientes).toBe(4);
  });

  it("marca el viaje largo de un día con un chofer, no el de varios días ni un turno", () => {
    const largo = viaje("largo", 5, 21, [["n1", "c1"]]);
    const varios = { ...viaje("varios", 8, 8 + 50, [["n2", "c2"]]), ultimoDia: "2026-12-06" };
    const turno = { id: "e", dia, nombre: "Escuela", turnoDeclarado: "Jornada completa",
      ventana: { startsAt: fecha(7), endsAt: fecha(19) }, unidades: [{ vehicleId: "n2", driverId: "c2" }] };
    const chequeo = chequeoDelDia({ ...base, servicios: serviciosDeJornada(entrada([largo, varios], [turno])) });
    expect(chequeo.viajesLargos).toMatchObject([{ quien: "Sprinter 01 · Ana Prueba", motivo: "16 h con un solo chofer" }]);
  });

  it("arma una hoja por chofer, en orden, sin repetir el servicio, y cuenta lo de mañana", () => {
    const servicios = serviciosDeJornada(entrada([viaje("tarde", 14, 16, [["n1", "c1"]]), viaje("temprano", 6, 8, [["n2", "c1"], ["n1", "c2"]])]));
    const manana = serviciosDeJornada(entrada([{ ...viaje("m", 8, 9, []), primerDia: "2026-12-05", ultimoDia: "2026-12-05" }]));
    const chequeo = chequeoDelDia({ ...base, servicios, manana });
    expect(chequeo.hojas.map((h) => [h.chofer, h.telefono, h.servicios.length])).toEqual([["Ana Prueba", "5492972000101", 2], ["Beto Ejemplo", null, 1]]);
    expect(chequeo.mananaSinNave).toBe(1);
  });

  it("escribe el mensaje de WhatsApp con la franja, el recorrido, la nave y el enlace a la app", () => {
    const servicios = serviciosDeJornada(entrada([viaje("x", 6.5, 11.5, [["n1", "c1"]])]));
    const [hoja] = chequeoDelDia({ ...base, servicios }).hojas;
    const texto = mensajeDeHoja(dia, hoja, "https://ejemplo.test/chofer");
    expect(texto).toContain("Hola Ana, tu hoja del viernes 4/12 · La Araucana Viajes");
    expect(texto).toContain("• 06:30–11:30 · Cliente x · San Martín → Neuquén · Sprinter 01 · 10 pas. (Viajes especiales)");
    expect(texto.endsWith("Detalle y pasajeros en la app: https://ejemplo.test/chofer")).toBe(true);
    expect(franjaDeHoja(dia, { ...servicios[0], turnoDeclarado: "Mañana" })).toBe("Mañana");
  });

  it("en un viaje de varios días usa el turno de ese día, no todos los choferes ni la franja del viaje", () => {
    const dia2 = "2026-12-05";
    const inicio2 = inicio + 24 * 3_600_000;
    // Viaje del 4 al 5 con un turno por nave: Ana el 4, Beto el 5.
    const varios = { id: "multi", cliente: "Contingente Demo", pasajeros: 12,
      origen: "San Martín de los Andes", destino: "Bariloche",
      salida: fecha(8), llegada: new Date(inicio2 + 20 * 3_600_000), primerDia: dia, ultimoDia: dia2,
      asignaciones: [
        { vehicleId: "n1", driverId: "c1", startsAt: fecha(8), endsAt: fecha(20) },
        { vehicleId: "n2", driverId: "c2", startsAt: new Date(inicio2 + 8 * 3_600_000), endsAt: new Date(inicio2 + 20 * 3_600_000) }
      ] };
    const servicios = serviciosDeJornada(entrada([varios]));
    const hoy = chequeoDelDia({ ...base, servicios });
    const manana = chequeoDelDia({ ...base, dia: dia2, servicios });
    expect(hoy.hojas.map((h) => h.chofer)).toEqual(["Ana Prueba"]);
    expect(manana.hojas.map((h) => h.chofer)).toEqual(["Beto Ejemplo"]);
    expect(hoy.hojas[0].servicios.map((s) => franjaDeHoja(dia, s.servicio, s.turno))).toEqual(["08:00–20:00"]);
    expect(manana.hojas[0].servicios.map((s) => franjaDeHoja(dia2, s.servicio, s.turno))).toEqual(["08:00–20:00"]);
    // La ausencia de Beto no bloquea el día 4: ese día no trabaja.
    const conBetoAusente = chequeoDelDia({ ...base, servicios, ausentes: { c2: "Vacaciones" } });
    expect(conBetoAusente.choferesNoDisponibles).toHaveLength(0);
    expect(conBetoAusente.pendientes).toBe(0);
  });

  it("un viaje con segundo chofer le arma hoja a los dos y no se marca como viaje largo", () => {
    const conDos = serviciosDeJornada(entrada([viaje("largo2", 5, 21, [{ vehicleId: "n1", driverId: "c1", coDriverId: "c2" }])]));
    const chequeo = chequeoDelDia({ ...base, servicios: conDos });
    expect(chequeo.viajesLargos).toHaveLength(0);
    expect(chequeo.hojas.map((h) => h.chofer)).toEqual(["Ana Prueba", "Beto Ejemplo"]);
    const sinBeto = chequeoDelDia({ ...base, servicios: conDos, ausentes: { c2: "Vacaciones" } });
    expect(sinBeto.choferesNoDisponibles).toMatchObject([{ quien: "Beto Ejemplo", motivo: "Vacaciones" }]);
    expect(sinBeto.pendientes).toBe(1);
  });
});
