import { describe, expect, it } from "vitest";
import { emptyLeg } from "./data";
import { groupItems, type GroupLink, type PublicLink } from "./group";
import { buildSpecialTripVoucher } from "./voucher";

const trip = {
  id: "principal", client: "Grupo", status: "CONFIRMED", serviceDate: new Date("2032-02-11"),
  endDate: null, passengers: 40, startMinutes: 480, contact: null, contactName: null, contactPhone: null,
  destinationSearch: "Pucón", billingMode: "FIXED", totalCents: 150000, currency: "ARS", payments: [], notes: null,
  legs: [{ ...emptyLeg, origin: "Loi Suites", destination: "Pucón", departure: "2032-02-11T08:00" }]
};
const airport = {
  id: "in", referenceName: "Grupo", flightNumber: "AR100", isPrivate: true, direction: "ARRIVAL",
  serviceDate: new Date("2032-02-10"), pickupAddress: "Loi Suites", privateItinerary: null,
  flight: { number: "AR101", scheduledAt: new Date("2032-02-10T11:00Z"), estimatedAt: new Date("2032-02-10T12:15Z"),
    source: "MANUAL", status: "SCHEDULED", pickupStartInitialAt: null, pickupStartOverrideAt: null },
  reservation: { shortCode: "ABCD2345", code: "privado", bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: 15 }
};
const now = new Date("2032-02-01");
describe("voucher de servicios vinculados", () => {
  it("ordena según la recorrida, conserva horarios y evita sumar pasajeros o importes", () => {
    const out = { ...airport, id: "out", direction: "DEPARTURE", flight: { ...airport.flight, number: "AR102",
      estimatedAt: null, scheduledAt: new Date("2032-02-12T04:00Z"), pickupStartOverrideAt: new Date("2032-02-12T01:10Z") } };
    const child = { ...trip, id: "otro", passengers: 8, legs: [{ ...emptyLeg, departure: "2032-02-11T23:00", destination: "Termas" }] };
    const voucher = buildSpecialTripVoucher(trip, now, [{ child, airport: null }, { child: null, airport: out }, { child: null, airport }]);
    expect(voucher.rows.map(r => r.horario)).toEqual(["09:15", "Salida 08:00", "01:00", "Salida 23:00"]);
    expect(voucher.rows[0].observaciones).toContain("15 pax · IN · Vuelo AR101");
    expect(voucher.rows[2].recorrida?.horario).toBe("22:10");
    expect(voucher.rows[3].observaciones).toContain("8 pax");
    expect(voucher.details).toContainEqual({ label: "Fecha del viaje", value: "10/02/2032 al 12/02/2032" });
    expect(voucher.details).toContainEqual({ label: "Pasajeros", value: "40" });
    expect(voucher.values).toEqual(buildSpecialTripVoucher(trip, now).values);
    expect(JSON.stringify(voucher)).not.toContain("ABCD2345");
  });

  it("excluye reservas canceladas, compartidas y vuelos cancelados del voucher y los conteos", () => {
    const links: (GroupLink & PublicLink)[] = [
      { child: { ...trip, status: "CANCELLED" }, airport: null },
      { child: null, airport: { ...airport, reservation: { ...airport.reservation, status: "CANCELLED" } } },
      { child: null, airport: { ...airport, isPrivate: false } },
      { child: null, airport: { ...airport, flight: { ...airport.flight, status: "CANCELLED" } } }
    ];
    expect(groupItems(links).every(item => !item.active)).toBe(true);
    expect(buildSpecialTripVoucher(trip, now, links)).toEqual(buildSpecialTripVoucher(trip, now));
  });

  it("incluye las paradas terrestres propias del privado", () => {
    const linked = { ...airport, privateItinerary: [{ origin: "Hotel", destination: "Lago", legKind: "outing",
      originMode: "manual", departure: "2032-02-10T16:00" }] };
    const voucher = buildSpecialTripVoucher(trip, now, [{ airport: linked, child: null }]);
    expect(voucher.rows[1].observaciones).toContain("Paseo a Lago");
  });
});
