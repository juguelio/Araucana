import { describe, expect, it } from "vitest";
import { emptyLeg, legSchema, type Leg } from "./data";
import { appendLeg, itineraryError, legRoute, linkLegs, tripEnd } from "./itinerary";
import { itineraryByDate, readLegs } from "./daily-plan";
import { paradasDelViaje, pedidoEspecialSchema, viajeDelPedido } from "./pedido-web";
import { buildSpecialTripVoucher } from "./voucher";
import { distanciaDelViaje } from "./distancia";

const day = "2027-01-15";
const first: Leg = {
  ...emptyLeg, origin: "Neuquén", destination: "San Martín de los Andes",
  originPoint: [-38.95, -68.06], destinationPoint: [-40.15, -71.35],
  departure: day + "T08:10", legKind: "transfer"
};
const outing: Leg = {
  ...emptyLeg, origin: first.destination, destination: "Lago Lolog",
  legKind: "outing", originMode: "auto", departureDate: "2027-01-16"
};
const transfer: Leg = {
  ...emptyLeg, origin: first.destination, destination: "Bariloche", destinationPoint: [-41.13, -71.3],
  legKind: "transfer", originMode: "auto", departure: "2027-01-17T00:00"
};

describe("itinerario de viajes especiales", () => {
  it("dos paseos conservan la base, un traslado la cambia y la vuelta cierra el viaje", () => {
    const legs = appendLeg([first, outing, { ...outing, destination: "Quila Quina" }, transfer,
      { ...outing, destination: "Catedral", departureDate: "2027-01-18" }], "return");
    expect(legs.map(l => l.origin)).toEqual([first.origin, first.destination, first.destination, first.destination, "Bariloche", "Bariloche"]);
    expect(legs[1].originPoint).toEqual(first.destinationPoint);
    expect(legs[5]).toMatchObject({ originPoint: transfer.destinationPoint, destination: first.origin, destinationPoint: first.originPoint });
    expect(legRoute(legs[4])).toBe("Bariloche → Catedral → Bariloche");
    const corrected = linkLegs([{ ...first, origin: "Zapala", destination: "Junín" }, ...legs.slice(1, 3), ...legs.slice(4)]);
    expect(corrected.at(-1)).toMatchObject({ origin: "Junín", destination: "Zapala" });
    expect(corrected[3].departureDate).toBe("2027-01-18");
  });

  it("inserta antes de la vuelta y respeta un origen manual aunque cambie el destino anterior", () => {
    const initial = appendLeg([first, { ...outing, originMode: "manual", origin: "Dina Huapi" }], "return");
    const next = appendLeg(initial, "transfer");
    expect(next.map(l => l.legKind)).toEqual(["transfer", "outing", "transfer", "return"]);
    expect(next[2].origin).toBe(first.destination);
    const changed = linkLegs([{ ...first, destination: "Bariloche" }, next[1], { ...next[2], destination: "Zapala" }, next[3]]);
    expect(legRoute(changed[1])).toBe("Dina Huapi → Lago Lolog → Dina Huapi");
    expect(changed[2].origin).toBe("Bariloche");
    expect(changed[3].origin).toBe("Zapala");
    expect(linkLegs(changed.map((leg, i) => i === 2 ? { ...leg, legKind: "outing" } : leg))[3].origin).toBe("Bariloche");
  });

  it("no enlaza los orígenes de reservas antiguas ni pierde datos importados", () => {
    const old = legSchema.parse({ ...emptyLeg, origin: "Origen independiente", stops: "A\nB", mapPoints: [{ label: "A" }] });
    expect(linkLegs([first, old])[1]).toEqual(old);
    expect(itineraryError([first, old], day, true)).toBeUndefined();
    expect(itineraryError([first, old], day)).toContain("fecha");
  });

  it("valida la ida, las fechas y las horas conocidas incluso si hay otra a definir", () => {
    expect(itineraryError([first, outing, transfer], day)).toBeUndefined();
    expect(itineraryError([{ ...first, departure: "", departureDate: day }], day)).toContain("hora");
    expect(itineraryError([first, { ...outing, departureDate: undefined }], day)).toContain("fecha");
    expect(itineraryError([first, { ...outing, departureDate: day }, { ...transfer, departure: day + "T08:09" }], day)).toContain("antes");
    expect(itineraryError([first, { ...outing, arrival: day + "T22:00" }], day)).toContain("después");
    expect(itineraryError([first, { ...outing, stops: "Otro lugar" }], day)).toContain("único destino");
    expect(itineraryError([first, { ...transfer, legKind: "return" }, outing], day)).toContain("último");
  });

  it("el fin sigue el último día, incluido un regreso nocturno, y respeta una extensión", () => {
    const overnight = { ...outing, arrival: "2027-01-17T01:00" };
    expect(tripEnd([first, outing], day, "")).toBe("2027-01-16");
    expect(tripEnd([first, overnight], day, "")).toBe("2027-01-17");
    expect(tripEnd([first, overnight], day, "2027-01-21")).toBe("2027-01-21");
    expect(tripEnd([first], day, "")).toBe("");
    const days = itineraryByDate({ serviceDate: new Date(day), endDate: new Date("2027-01-17") }, [first, overnight]);
    expect(days.get("2027-01-16")?.places).toEqual([first.destination, outing.destination]);
    expect(days.get("2027-01-17")?.places).toEqual([first.destination]);
  });

  it("cuenta los dos sentidos del paseo una sola vez", () => {
    const route = { ...emptyLeg, origin: "SMA", destination: "Neuquén" };
    const both = distanciaDelViaje([route, { ...route, origin: "Neuquén", destination: "SMA" }]);
    expect(both.tipo).toBe("ruta");
    expect(distanciaDelViaje([{ ...route, legKind: "outing" }])).toEqual(both);
  });

  it("guarda y reabre un pedido web sin confundir la hora pendiente con medianoche", () => {
    const legs = appendLeg([first, { ...outing, originMode: "manual", origin: "Junín" }, transfer], "return");
    legs[3].departureDate = "2027-01-20";
    const pedido = pedidoEspecialSchema.parse({
      creationId: "0b9f4c3e-6d2a-4c1b-9e8f-7a6b5c4d3e2f", name: "Grupo", passengers: 4, phone: "2944000000",
      email: "", notes: "", endDate: "", legs: legs.map(leg => ({ ...leg, points: [] }))
    });
    const { data } = viajeDelPedido(pedido, new Date("2027-01-10"));
    const stored = readLegs(JSON.parse(JSON.stringify(data.legs)));
    expect(stored[1]).toMatchObject({ legKind: "outing", originMode: "manual", departureDate: "2027-01-16", departure: "" });
    expect(data.endDate?.toISOString().slice(0, 10)).toBe("2027-01-20");
    const days = itineraryByDate(data, stored);
    expect(days.get("2027-01-16")).toEqual({ departure: "A definir", places: ["Junín", "Lago Lolog", "Junín"] });
    expect(days.get("2027-01-17")?.departure).toBe("00:00");
    expect(paradasDelViaje(stored).map(p => p.nombre)).toEqual([
      "Neuquén", first.destination, "Junín", "Lago Lolog", "Junín", first.destination, "Bariloche", "Neuquén"
    ]);
    const voucher = JSON.stringify(buildSpecialTripVoucher(data));
    expect(voucher).toContain("Paseo a Lago Lolog");
    expect(voucher).toContain("Salida a definir");
    expect(voucher).toContain("Salida 00:00");
  });
});
