import { expect, it, vi } from "vitest";
import { isAdminRole, isOfficeRole, type AppRole } from "@/lib/auth/roles";
import { getAppUserFromToken } from "@/lib/auth/service";
import { calendarEventResponse, type CalendarEvent } from "./calendar-event";

vi.mock("@/lib/auth/service", () => ({
  getAppUserFromToken: vi.fn(), getTokenFromRequest: (request: Request) => request.headers.get("authorization")
}));

const request = new Request("https://example.test/admin/escolares/1/detalle", { headers: { authorization: "sesion" } });
const user = (role: AppRole, isActive = true) => ({ role, isActive, id: "1", email: "a@example.test", name: null });
const event: CalendarEvent = {
  title: "Terminal", category: "Viaje especial", editLabel: "Editar viaje", statusKey: "CONFIRMED", status: "Confirmado",
  time: "08:10", date: "8 de diciembre", alerts: [], crew: [], sections: []
};

it("verifica el permiso antes de buscar el servicio, incluso si se conoce su identificador", async () => {
  const read = vi.fn(async () => event);
  for (const session of [null, user("ADMIN", false), user("DRIVER"), user("ACCOUNTANT"), user("USER")]) {
    for (const role of [isAdminRole, isOfficeRole]) {
      vi.mocked(getAppUserFromToken).mockResolvedValueOnce(session);
      const result = await calendarEventResponse(request, role, read);
      expect(result.status).toBe(403);
      expect(result.headers.get("cache-control")).toContain("no-store");
    }
  }
  vi.mocked(getAppUserFromToken).mockResolvedValueOnce(user("SECRETARY"));
  expect((await calendarEventResponse(request, isAdminRole, read)).status).toBe(403);
  expect(read).not.toHaveBeenCalled();
});

it("habilita el detalle de viajes a secretaría sin guardarlo en caché y avisa si ya no existe", async () => {
  vi.mocked(getAppUserFromToken).mockResolvedValueOnce(user("SECRETARY")).mockResolvedValueOnce(user("ADMIN"));
  const result = await calendarEventResponse(request, isOfficeRole, async () => event);
  expect(getAppUserFromToken).toHaveBeenCalledWith("sesion");
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(await result.json()).toEqual(event);
  expect((await calendarEventResponse(request, isAdminRole, async () => null)).status).toBe(404);
});
