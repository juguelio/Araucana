import { describe, expect, it } from "vitest";
import { butacasParaAeropuerto, capacidadDeVuelo, combisSugeridas, motivoNoReservable, pasajerosOcupados, rangoDelDia, vueloYaEmpezado } from "./booking";
import { defaultAirportExtras } from "./extras";

const vuelo = (status: string, iso = "2030-01-01T12:00:00Z") => ({ status, scheduledAt: new Date(iso) });
const ahora = new Date("2029-12-31T00:00:00Z");

describe("reserva de aeropuerto", () => {
  it("sólo cuenta pasajeros de reservas vivas", () => {
    expect(pasajerosOcupados([{ passengerCount: 3, status: "PENDING_PAYMENT" }, { passengerCount: 2, status: "CANCELLED" }])).toBe(3);
  });

  it("bloquea cancelado, desviado, pasado y sin cupo", () => {
    expect(motivoNoReservable(vuelo("CANCELLED"), 10, ahora)).toMatch(/cancelado/i);
    expect(motivoNoReservable(vuelo("DIVERTED"), 10, ahora)).toMatch(/desviado/i);
    expect(motivoNoReservable(vuelo("SCHEDULED", "2029-01-01T12:00:00Z"), 10, ahora)).toMatch(/ya salió/i);
    expect(motivoNoReservable(vuelo("SCHEDULED"), 0, ahora)).toMatch(/sin lugares/i);
    expect(motivoNoReservable(vuelo("SCHEDULED"), 5, ahora)).toBeNull();
  });

  it("un vuelo demorado sigue siendo reservable", () => {
    expect(motivoNoReservable(vuelo("DELAYED"), 12, ahora)).toBeNull();
  });

  it.each(["AR_OFICIAL", "JA_OFICIAL", "ITINERARIO"])("respeta el cupo existente de un vuelo publicado por %s", (source) => {
    const publicado = { ...vuelo("SCHEDULED"), source };
    expect(motivoNoReservable(publicado, 1, ahora)).toBeNull();
    expect(motivoNoReservable(publicado, 0, ahora)).toMatch(/sin lugares/i);
  });

  it("con demora manda el horario estimado: no bloquea antes de que el avión llegue o salga", () => {
    const demorado = {
      status: "DELAYED",
      scheduledAt: new Date("2029-12-31T12:00:00Z"),
      estimatedAt: new Date("2029-12-31T15:00:00Z"),
      source: "API",
      direction: "ARRIVAL" as const
    };
    // 13:00: ya pasó el horario programado, pero el estimado todavía no.
    expect(motivoNoReservable(demorado, 10, new Date("2029-12-31T13:00:00Z"))).toBeNull();
    // 15:30: ahí sí, el vuelo ya llegó.
    expect(motivoNoReservable(demorado, 10, new Date("2029-12-31T15:30:00Z"))).toMatch(/ya llegó/i);
  });

  it("no afirma que un vuelo proyectado ya salió: ese horario era estimado", () => {
    const proyectado = { status: "SCHEDULED", scheduledAt: new Date("2029-01-01T12:00:00Z"), source: "ESTIMADO" };
    expect(motivoNoReservable(proyectado, 10, ahora)).toMatch(/estimado/i);
    expect(motivoNoReservable(proyectado, 10, ahora)).not.toMatch(/ya salió/i);
  });

  it("con dato real de la aerolínea sí avisa que ya salió", () => {
    const real = { status: "SCHEDULED", scheduledAt: new Date("2029-01-01T12:00:00Z"), source: "API" };
    expect(motivoNoReservable(real, 10, ahora)).toMatch(/ya salió/i);
  });

  it("en un arribo dice que ya llegó, no que salió", () => {
    const arribo = {
      status: "LANDED",
      scheduledAt: new Date("2029-01-01T12:00:00Z"),
      source: "FIDS",
      lastCheckedAt: new Date("2029-01-01T13:00:00Z"),
      direction: "ARRIVAL" as const
    };
    expect(motivoNoReservable(arribo, 10, ahora)).toMatch(/ya llegó/i);
  });

  it("una finalización informada cierra aunque el horario programado esté por delante", () => {
    const early = { ...vuelo("LANDED"), source: "API", direction: "ARRIVAL" };
    expect(motivoNoReservable(early, 10, ahora)).toMatch(/ya llegó/);
    expect(motivoNoReservable({ ...early, direction: "DEPARTURE", status: "EN_ROUTE" }, 10, ahora)).toMatch(/ya salió/);
  });

  it("cierra las reservas de un arribo los minutos configurados antes de aterrizar", () => {
    const arribo = { status: "SCHEDULED", scheduledAt: new Date("2030-01-01T12:00:00Z"), source: "API", direction: "ARRIVAL" as const };
    expect(motivoNoReservable(arribo, 10, new Date("2030-01-01T11:39:00Z"), 20)).toBeNull();
    expect(motivoNoReservable(arribo, 10, new Date("2030-01-01T11:40:00Z"), 20)).toMatch(/cierran 20 min antes/i);
    // Con demora, el corte corre con el horario estimado.
    const demorado = { ...arribo, status: "DELAYED", estimatedAt: new Date("2030-01-01T13:00:00Z") };
    expect(motivoNoReservable(demorado, 10, new Date("2030-01-01T12:30:00Z"), 20)).toBeNull();
    // Las salidas no usan el corte de arribos: 09:00 es antes de que arranque su recorrida
    // (09:30Z), así que la salida sigue abierta aunque el corte de arribos sea 20.
    expect(motivoNoReservable({ ...arribo, direction: "DEPARTURE" as const }, 10, new Date("2030-01-01T09:00:00Z"), 20)).toBeNull();
  });

  it("la capacidad cuenta las butacas vendibles de las combis asignadas", () => {
    expect(capacidadDeVuelo([])).toBe(0);
    // Las de menos de 26 butacas dejan 4 para el equipaje: 24 → 20 y 15 → 11.
    expect(capacidadDeVuelo([{ seats: 24 }])).toBe(20);
    expect(capacidadDeVuelo([{ seats: 24 }, { seats: 15 }])).toBe(31);
    expect(capacidadDeVuelo([{ seats: 45 }, { seats: 19 }])).toBe(60);
  });

  it("las unidades de menos de 26 butacas pierden 4 para el aeropuerto", () => {
    expect(butacasParaAeropuerto(25)).toBe(21);
    expect(butacasParaAeropuerto(19)).toBe(15);
    expect(butacasParaAeropuerto(26)).toBe(26);
    expect(butacasParaAeropuerto(45)).toBe(45);
    expect(butacasParaAeropuerto(3)).toBe(0);
    expect(butacasParaAeropuerto(0)).toBe(0);
  });

  it("sugiere cuántas combis hacen falta según las reservas", () => {
    expect(combisSugeridas(0)).toBe(1);
    expect(combisSugeridas(24)).toBe(1);
    expect(combisSugeridas(25)).toBe(2);
    expect(combisSugeridas(50)).toBe(3);
  });

  it("el rango del día respeta la hora argentina (-03)", () => {
    const { desde, hasta } = rangoDelDia("2026-10-20");
    expect(desde.toISOString()).toBe("2026-10-20T03:00:00.000Z");
    expect(hasta.getTime() - desde.getTime()).toBe(24 * 3600 * 1000);
  });
});

/**
 * Corte de salidas (#55): la combi arranca la recorrida 2 h 30 antes del vuelo (o la hora
 * coordinada a mano) y desde ese momento el pasajero ya no tiene cómo subirse. Antes de este
 * cambio una salida seguía aceptando reservas hasta el horario del vuelo.
 */
describe("corte de reservas de salidas", () => {
  const salida = (iso = "2030-01-01T12:00:00Z", extra: Record<string, unknown> = {}) => ({
    status: "SCHEDULED",
    scheduledAt: new Date(iso),
    direction: "DEPARTURE" as const,
    ...extra
  });

  it("cierra cuando arranca la recorrida, no a la hora del vuelo", () => {
    // Vuelo 12:00Z → recorrida 09:30Z (2 h 30 antes).
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T09:00:00Z"))).toBeNull();
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T09:30:00Z"))).toMatch(/recorrida ya arrancó/i);
    // Antes se podía reservar hasta las 12:00; ahora no.
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T11:00:00Z"))).toMatch(/recorrida ya arrancó/i);
  });

  it("respeta la hora coordinada a mano del vuelo", () => {
    const coordinada = salida("2030-01-01T12:00:00Z", { pickupStartOverrideAt: new Date("2030-01-01T11:00:00Z") });
    expect(motivoNoReservable(coordinada, 10, new Date("2030-01-01T10:30:00Z"))).toBeNull();
    expect(motivoNoReservable(coordinada, 10, new Date("2030-01-01T11:00:00Z"))).toMatch(/recorrida ya arrancó/i);
  });

  it("con minutos de gracia configurados cierra antes del arranque", () => {
    // 15 minutos antes de las 09:30 → 09:15.
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T09:10:00Z"), 0, 15)).toBeNull();
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T09:20:00Z"), 0, 15)).toMatch(/cierran 15 min antes/i);
  });

  it.each(["11:00", "15:00"])("con despegue estimado a las %s el corte sigue al inicio guardado", (hora) => {
    const vuelo = salida("2030-01-01T13:00:00Z", {
      estimatedAt: new Date(`2030-01-01T${hora}:00Z`),
      pickupStartInitialAt: new Date("2030-01-01T09:30:00Z"),
      source: "API"
    });
    expect(motivoNoReservable(vuelo, 10, new Date("2030-01-01T09:29:00Z"))).toBeNull();
    expect(motivoNoReservable(vuelo, 10, new Date("2030-01-01T09:30:00Z"))).toMatch(/recorrida ya arrancó/i);
  });

  it("un vuelo que ya salió sigue avisando eso, no la recorrida", () => {
    expect(motivoNoReservable(salida(), 10, new Date("2030-01-01T13:00:00Z"))).toMatch(/ya salió/i);
  });

  it("no toca los arribos: un arribo no tiene recorrida previa", () => {
    const arribo = { status: "SCHEDULED", scheduledAt: new Date("2030-01-01T12:00:00Z"), direction: "ARRIVAL" as const };
    // 2 h 30 antes del aterrizaje: con corte de arribos en 0 sigue reservable.
    expect(motivoNoReservable(arribo, 10, new Date("2030-01-01T09:30:00Z"))).toBeNull();
  });

  it("el corte de salida viene apagado por defecto en la configuración", () => {
    // 0 = cierre exacto al arranque de la recorrida (no se puede desactivar desde el panel).
    expect(defaultAirportExtras.departureCutoffMinutes).toBe(0);
  });
});

describe("oferta de vuelos con programación fechada", () => {
  it.each(["ESTIMADO", "RETIRADO", "REVISAR"])("bloquea reservas de una fila %s aun con cupo", (source) => {
    expect(motivoNoReservable({ source, status: "SCHEDULED", scheduledAt: new Date("2030-01-01T12:00:00Z") }, 10, ahora)).not.toBeNull();
  });
});

describe("vuelo ya empezado (mover la reserva desde el panel, #577)", () => {
  const ahora = new Date("2026-12-07T13:00:00.000Z"); // 10:00 ART
  const partida = (extra: Record<string, unknown> = {}) => ({
    status: "SCHEDULED", source: "API", direction: "DEPARTURE",
    scheduledAt: new Date("2026-12-07T12:00:00.000Z"), ...extra
  });

  it("marca el vuelo que ya salió", () => {
    expect(vueloYaEmpezado(partida(), ahora)).toBe(true);
  });

  it("marca la recorrida que ya arrancó aunque el vuelo todavía no salió", () => {
    // Vuelo 12:15 ART, recorrida 2 h 30 antes: 9:45 ART.
    expect(vueloYaEmpezado(partida({ scheduledAt: new Date("2026-12-07T15:15:00.000Z") }), ahora)).toBe(true);
  });

  it("usa el mismo inicio que el cierre de reservas aunque se demore el vuelo", () => {
    const demorada = partida({
      status: "DELAYED",
      scheduledAt: new Date("2026-12-07T16:15:00Z"),
      estimatedAt: new Date("2026-12-07T17:15:00Z"),
      pickupStartInitialAt: new Date("2026-12-07T12:45:00Z")
    });
    expect(motivoNoReservable(demorada, 10, ahora)).toMatch(/recorrida ya arrancó/i);
    expect(vueloYaEmpezado(demorada, ahora)).toBe(true);
    const coordinada = { ...demorada, pickupStartOverrideAt: new Date("2026-12-07T13:15:00Z") };
    expect(motivoNoReservable(coordinada, 10, ahora)).toBeNull();
    expect(vueloYaEmpezado(coordinada, ahora)).toBe(false);
  });

  it("no marca un vuelo futuro ni un arribo por llegar", () => {
    expect(vueloYaEmpezado(partida({ scheduledAt: new Date("2026-12-07T20:15:00.000Z") }), ahora)).toBe(false);
    expect(vueloYaEmpezado(partida({ direction: "ARRIVAL", scheduledAt: new Date("2026-12-07T15:00:00.000Z") }), ahora)).toBe(false);
  });

  it("no marca un arribo que ya aterrizó, aunque haya pasado el horario", () => {
    expect(vueloYaEmpezado(partida({ direction: "ARRIVAL", status: "LANDED" }), ahora)).toBe(false);
  });

  it("no marca cancelados, desviados ni horarios proyectados: eso no se mueve", () => {
    expect(vueloYaEmpezado(partida({ status: "CANCELLED" }), ahora)).toBe(false);
    expect(vueloYaEmpezado(partida({ status: "DIVERTED" }), ahora)).toBe(false);
    expect(vueloYaEmpezado(partida({ source: "ESTIMADO" }), ahora)).toBe(false);
  });
});
