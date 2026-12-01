import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/admin", () => ({ getCurrentAdminOrRedirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/special-trips/conflicts", () => ({ fleetConflicts: vi.fn(), lockFleet: vi.fn(), savePublicSchedule: vi.fn() }));

import { ScheduleCard, statusLabel, type CalendarSchedule } from "./schedule-card";

const salida = {
  id: "s1",
  vehicleId: "v1",
  vehicleName: "Bus Grande",
  vehiclePlate: "AE 123 AR",
  vehicleInternalNumber: "1910",
  availableSeats: 12,
  totalSeats: 40,
  status: "OPEN"
};

function render(extra: Partial<CalendarSchedule> = {}) {
  return renderToStaticMarkup(
    createElement(ScheduleCard, { schedule: { ...salida, ...extra }, routeId: "r1", timeLabel: "09:00" })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("tarjeta de salida en el calendario (issue #81)", () => {
  it("muestra la nave asignada con interno y patente, no sólo la hora y el cupo", () => {
    const html = render();
    expect(html).toContain("09:00");
    expect(html).toContain("12/40");
    expect(html).toContain("Bus Grande");
    expect(html).toContain("Interno 1910 · AE 123 AR");
    expect(html).toContain("Abierta");
  });

  it("ofrece cambiar la nave desde la misma tarjeta con la nave actual elegida", () => {
    const html = render();
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Asignar nave y chofer");
  });

  it("sigue mostrando la nave aunque haya quedado inactiva", () => {
    const html = render({ vehicleId: "v9", vehicleName: "Bus Viejo", vehiclePlate: null, vehicleInternalNumber: "900" });
    expect(html).toContain("Bus Viejo");
    expect(html).toContain("Interno 900");
  });

  it("traduce los estados de la salida", () => {
    expect(statusLabel("OPEN")).toBe("Abierta");
    expect(statusLabel("DOCUMENTATION")).toBe("Documentación");
    expect(statusLabel("CLOSED")).toBe("Cerrada");
    expect(statusLabel("RARO")).toBe("RARO");
  });
});
