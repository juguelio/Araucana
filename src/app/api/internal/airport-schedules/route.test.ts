import { expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/airport/schedule-workflow", () => ({ authenticateScheduleWorkflow: async () => true }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("../../../../../scripts/airport/apply-schedules.mjs", () => ({
  applySchedules: async () => ({ runId: "test", counts: {}, warnings: [] })
}));

it("incluye todo enero y el día 60, y rechaza el día 61 en vuelos y cobertura", async () => {
  vi.useFakeTimers();
  try {
    // En Argentina todavía es el 3 de diciembre.
    vi.setSystemTime(new Date("2026-12-04T01:30:00Z"));
    const send = (date: string, coverageDate = date) => POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ asOf: "2026-12-03", flights: [{ date }], coverage: [{ date: coverageDate }] })
    }));
    expect((await send("2027-01-21")).status).toBe(200);
    expect((await send("2027-02-01")).status).toBe(200);
    expect((await send("2027-02-02")).status).toBe(400);
    expect((await send("2027-02-01", "2027-02-02")).status).toBe(400);
  } finally {
    vi.useRealTimers();
  }
});
