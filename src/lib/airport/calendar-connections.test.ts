import { describe, expect, it } from "vitest";
import { calendarConnections } from "./calendar-connections";

function flight(number: string, direction: string, minute: number, airline: string | null = null) {
  return { number, airline, direction, scheduledAt: new Date(Date.UTC(2027, 0, 21, 12, minute)), status: "SCHEDULED" };
}

describe("conexiones IN y OUT del calendario", () => {
  it("distingue dos pares intercalados de la misma empresa y reutiliza su espacio al terminar", () => {
    expect(calendarConnections([
      flight("WJ3181", "ARRIVAL", 0), flight("JA3183", "ARRIVAL", 1),
      flight("JA3182", "DEPARTURE", 30), flight("WJ3184", "DEPARTURE", 31),
      flight("AR1652", "ARRIVAL", 32), flight("AR1653", "DEPARTURE", 59)
    ])).toEqual([
      { incoming: 0, outgoing: 2, lane: 0 }, { incoming: 1, outgoing: 3, lane: 1 },
      { incoming: 4, outgoing: 5, lane: 0 }
    ]);
  });
  it("omite duplicados, salidas anteriores o simultáneas, operadores distintos y vuelos cancelados", () => {
    const rows = [
      flight("AR1652", "ARRIVAL", 0), flight("AR1652", "ARRIVAL", 1), flight("AR1653", "DEPARTURE", 40),
      flight("JA3182", "DEPARTURE", 41), flight("JA3181", "ARRIVAL", 42),
      flight("AR1654", "ARRIVAL", 43), flight("AR1655", "DEPARTURE", 43),
      flight("AR1656", "ARRIVAL", 44), flight("AR1657", "DEPARTURE", 45, "Otra empresa"),
      flight("JA3183", "ARRIVAL", 46), { ...flight("JA3184", "DEPARTURE", 47), status: "CANCELLED" }
    ];
    expect(calendarConnections(rows)).toEqual([]);
  });
});
