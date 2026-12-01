import { describe, expect, it } from "vitest";
import { onwardOptions, projectRouteMap, type MapData, type MapDuty, type MapMovement, type MapPlace } from "./route-map";

const nqn: MapPlace = { key: "nqn", name: "Neuquén", coords: [-38.95, -68.06] };
const sma: MapPlace = { key: "sma", name: "San Martín de los Andes", coords: [-40.15, -71.35] };
const nave = { id: "v", label: "Interno 243" };
const t = (day: number, hour: number) => Date.UTC(2026, 11, day, hour + 3);
const ida: MapMovement = {
  id: "ida", serviceKey: "especial", area: "ESPECIAL", title: "Grupo Neuquén", href: "/especial",
  start: t(4, 22), end: t(5, 6), firstDay: "2026-12-04", lastDay: "2026-12-05",
  vehicles: [nave], from: sma, to: nqn, stops: [], noPassengers: false, estimated: false
};
const porCubrir: MapMovement = {
  ...ida, id: "otro", serviceKey: "otro", from: nqn, to: sma, start: t(5, 16), end: t(5, 20),
  firstDay: "2026-12-05", lastDay: "2026-12-05", vehicles: []
};
const turno: MapDuty = {
  serviceKey: ida.serviceKey, title: ida.title, href: ida.href, vehicle: nave, origin: sma, start: t(4, 21), end: t(5, 14)
};
const proximo: MapDuty = { ...turno, serviceKey: "siguiente", start: t(11, 10), end: t(11, 18), origin: nqn };
function windowWith(movements: MapMovement[], duties: MapDuty[]): MapData {
  return { from: t(3, 0), until: t(10, 0), movements, duties };
}

describe("mapa de recorridos de la flota", () => {
  it("avanza y retrocede por una llegada nocturna y distingue llegar, terminar el turno y salir de nuevo", () => {
    const data = windowWith([ida, porCubrir], [turno, proximo]);
    const snapshot = (at: number) => projectRouteMap(data, at);
    expect(snapshot(t(4, 23)).positions[0]).toMatchObject({ moving: ida, place: null });
    const llegada = snapshot(t(5, 6));
    expect(llegada.positions[0]).toMatchObject({ arrival: ida, place: nqn, moving: null, busyUntil: t(5, 14), next: proximo });
    expect(onwardOptions(llegada.positions[0], llegada, t(5, 6))).toEqual([{ movement: porCubrir, reviewTransfer: true }]);
    expect(snapshot(t(5, 14)).positions[0]).toMatchObject({ place: nqn, busyUntil: null });
    expect(snapshot(t(6, 16)).positions[0].place).toEqual(nqn);
    expect(snapshot(t(4, 22)).positions[0].moving).toEqual(ida);
    expect(snapshot(t(4, 20)).positions[0].place).toBeNull();
  });

  it("cuenta cada interno de una salida sin reservas y conserva una llegada de antes de la ventana", () => {
    const segunda = { id: "v2", label: "Interno 2" };
    const data = windowWith([{ ...ida, start: t(1, 10), end: t(1, 14), vehicles: [nave, segunda], noPassengers: true }], []);
    expect(projectRouteMap(data, t(3, 0)).positions.map(p => [p.vehicle.id, p.place?.key])).toEqual([["v", "nqn"], ["v2", "nqn"]]);
  });

  it("una llegada anónima permanece durante la estadía y deja de contarse cuando se identifica el interno", () => {
    const anon = { ...ida, vehicles: [], stayThrough: t(7, 8) };
    const at = t(6, 15);
    const data = windowWith([anon], []);
    expect(projectRouteMap(data, at)).toMatchObject({ unassigned: [anon], positions: [] });
    expect(projectRouteMap(data, t(8, 9)).unassigned).toEqual([]);
    const assigned = projectRouteMap(windowWith([ida], [turno]), at);
    expect(assigned.unassigned).toEqual([]);
    expect(assigned.positions[0].place).toEqual(nqn);
  });

  it("un regreso durante el turno impide ofrecer una salida desde la ciudad donde sólo está de paso", () => {
    const vuelta = { ...ida, id: "vuelta", start: t(6, 8), end: t(6, 18), from: nqn, to: sma };
    const despues = { ...porCubrir, start: t(7, 8), end: t(7, 13) };
    const data = windowWith([ida, vuelta, despues], [{ ...turno, end: t(6, 20) }]);
    const state = projectRouteMap(data, t(5, 7));
    expect(state.positions[0]).toMatchObject({ place: nqn, releasePlace: sma });
    expect(onwardOptions(state.positions[0], state, t(5, 7))).toEqual([]);
  });

  it("un viaje a cubrir debe entrar entero, incluida la vuelta que cae fuera de la semana", () => {
    const fuera = { ...porCubrir, id: "regreso", from: sma, to: nqn, start: t(12, 8), end: t(12, 19), firstDay: "2026-12-12", lastDay: "2026-12-12" };
    const data = windowWith([ida, porCubrir, fuera], [turno, proximo]);
    const at = t(5, 14);
    const state = projectRouteMap(data, at);
    expect(onwardOptions(state.positions[0], state, at)).toEqual([]);
  });

  it("una vuelta ya cubierta por otro interno permite sugerir sólo la ida vacante", () => {
    const vuelta = { ...porCubrir, id: "regreso", from: sma, to: nqn, start: t(6, 8), end: t(6, 19), vehicles: [{ id: "otro", label: "Interno 2" }] };
    const at = t(5, 14);
    const state = projectRouteMap(windowWith([ida, porCubrir, vuelta], [turno]), at);
    expect(onwardOptions(state.positions[0], state, at)).toEqual([{ movement: porCubrir, reviewTransfer: false }]);
    const relevo = projectRouteMap(windowWith([ida, { ...porCubrir, partiallyAssigned: true }, vuelta], [turno]), at);
    expect(onwardOptions(relevo.positions[0], relevo, at)).toEqual([]);
  });

  it("una guardia o un relevo de ubicación desconocida impide arrastrar una localidad anterior", () => {
    const guardia = { ...turno, serviceKey: "chapelco", origin: null, start: t(6, 0), end: t(7, 0) };
    const data = windowWith([ida, porCubrir], [turno, guardia]);
    for (const at of [t(6, 9), t(7, 12)]) {
      const state = projectRouteMap(data, at);
      expect(state.positions[0]).toMatchObject({ place: null, uncertain: true });
      expect(onwardOptions(state.positions[0], state, at)).toEqual([]);
    }
  });

  it("mantiene a la vista tramos incompletos y evita sugerencias con servicios superpuestos", () => {
    const sinHora = { ...ida, id: "vague", start: null, end: null, serviceKey: "parcial" };
    const data = windowWith([ida, sinHora, porCubrir], [turno, { ...turno, serviceKey: "parcial" }]);
    const state = projectRouteMap(data, t(5, 8));
    expect(state.incomplete).toEqual([sinHora]);
    expect(state.positions[0]).toMatchObject({ place: null, uncertain: true });
    expect(onwardOptions(state.positions[0], state, t(5, 8))).toEqual([]);
  });

  it("con una llegada conocida y una salida sin hora, conserva el destino anterior hasta el comienzo del turno", () => {
    const relevo = { ...porCubrir, start: null, end: t(6, 18), firstDay: "2026-12-06", lastDay: "2026-12-06", vehicles: [nave] };
    const duty = { ...turno, serviceKey: relevo.serviceKey, start: t(6, 8), end: t(6, 20) };
    const data = windowWith([ida, relevo], [turno, duty]);
    expect(projectRouteMap(data, t(6, 7)).positions[0].place).toEqual(nqn);
    expect(projectRouteMap(data, t(6, 12)).positions[0]).toMatchObject({ place: null, uncertain: true });
    expect(projectRouteMap(data, t(6, 18)).positions[0]).toMatchObject({ place: sma, busyUntil: t(6, 20) });
  });
});
