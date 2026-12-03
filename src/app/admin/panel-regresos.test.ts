import { describe, expect, it } from "vitest";
import { serviciosDeJornada, type EntradaJornada } from "@/lib/operations/jornada";
import { avisosDeRegreso } from "./panel-regresos";
import { claveDeTramo, inicioDelDia, type ContextoPanel } from "./panel-disponibilidad";

const dia = "2026-12-04";
const hora = (h: number) => inicioDelDia(dia) + h * 3_600_000;
const fecha = (h: number) => new Date(hora(h));
const equipo = (vehicleId: string, desde: number, hasta: number) =>
  ({ vehicleId, driverId: "Quique", startsAt: fecha(desde), endsAt: fecha(hasta) });
const viaje = { id: "ida", cliente: "Grupo", pasajeros: 10, origen: "San Martín", destino: "Neuquén",
  salida: fecha(8), llegada: fecha(15), primerDia: dia, ultimoDia: dia, asignaciones: [equipo("128", 8, 15)] };
const entrada: EntradaJornada = { salidas: [], vuelos: [], viajes: [viaje], chapelco: [], escolares: [] };
const ctx: ContextoPanel = { naves: ["128", "250"].map((id) => ({ id, name: id, seats: 16 })), choferes: [],
  traslados: { [claveDeTramo("Neuquén", "Zapala")]: 120 } };
const avisos = (datos: EntradaJornada, h = 15) => avisosDeRegreso(serviciosDeJornada(datos), dia, hora(h), ctx);
const siguiente = { id: "siguiente", from: "Neuquén", to: "Zapala", departureAt: fecha(18), arrivalAt: fecha(21),
  pasajeros: 6, vehicleId: "128", driverId: null, extra: [] };

describe("Regresos para gestionar", () => {
  it("anticipa la liberación y la conserva al llegar aunque nadie haya reservado la vuelta", () => {
    for (const h of [12, 15, 16]) expect(avisos(entrada, h)).toMatchObject([{ destino: "Neuquén", desde: hora(15), nave: { id: "128" } }]);
    expect(avisos(entrada, 24)).toEqual([]);
    expect(avisosDeRegreso(serviciosDeJornada(entrada), "2026-12-05", hora(25), ctx)).toHaveLength(1);
  });
  it("respeta los turnos individuales y un fin de ocupación posterior a la llegada", () => {
    const asignaciones = [equipo("128", 8, 12), equipo("250", 12, 16)];
    expect(avisos({ ...entrada, viajes: [{ ...viaje, asignaciones }] })).toMatchObject([{ nave: { id: "250" }, desde: hora(16) }]);
  });
  it("excluye destino incierto, base, mismo lugar y especiales sin llegada", () => {
    for (const cambio of [{ destino: null }, { destino: "San Martín de los Andes" }, { origen: "Neuquén" }, { llegada: null }])
      expect(avisos({ ...entrada, viajes: [{ ...viaje, ...cambio }] })).toEqual([]);
  });
  it("respeta cruces, compromisos sin horario, regreso ya asignado y el traslado al próximo turno", () => {
    const vuelta = { ...siguiente, to: "San Martín" };
    expect(avisos({ ...entrada, salidas: [vuelta] })).toEqual([]);
    expect(avisos({ ...entrada, salidas: [{ ...siguiente, departureAt: fecha(14) }] })).toEqual([]);
    expect(avisos({ ...entrada, escolares: [{ id: "1", dia, nombre: "Escuela", ventana: null, unidades: [equipo("128", 0, 0)] }] })).toEqual([]);
    const masTarde = { ...entrada, salidas: [{ ...siguiente, from: "Zapala", to: "Neuquén" }] };
    expect(avisos(masTarde, 15)).toMatchObject([{ destino: "Neuquén", proximo: { desde: hora(18) } }, { destino: "Neuquén" }]);
    expect(avisos(masTarde, 16).map((a) => a.desde)).toEqual([hora(21)]);
  });
  it("ubica una llegada nocturna en su propio día y conserva el aeropuerto real", () => {
    const datos = { ...entrada, viajes: [{ ...viaje, destino: "Aeropuerto de Neuquén", llegada: fecha(26), asignaciones: [equipo("128", 8, 26)] }] };
    expect(avisos(datos)).toEqual([]);
    expect(avisosDeRegreso(serviciosDeJornada(datos), "2026-12-05", hora(25), ctx)).toMatchObject([{ destino: "Aeropuerto de Neuquén", desde: hora(26) }]);
  });
});
