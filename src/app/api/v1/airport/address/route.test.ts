import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, requireReservationsUser } from "@/lib/auth/service";
import { suggestAirportPlaces } from "@/lib/airport/place-suggestions";
import { POST } from "./route";

vi.mock("@/lib/auth/service", async (original) => ({
  ...await original<typeof import("@/lib/auth/service")>(), requireReservationsUser: vi.fn()
}));
vi.mock("@/lib/airport/place-suggestions", () => ({ suggestAirportPlaces: vi.fn() }));

function request(scope?: string) {
  return new Request("http://localhost/api/v1/airport/address", {
    method: "POST", body: JSON.stringify({ kind: "suggestions", address: "Santiago, Chile", scope })
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(suggestAirportPlaces).mockResolvedValue([]);
});

describe("autocompletado de direcciones", () => {
  it("exige sesión de reservas antes de llamar al proveedor mundial", async () => {
    vi.mocked(requireReservationsUser).mockRejectedValue(new AuthenticationError("Ingresá al panel."));
    const response = await POST(request("worldwide"));
    expect(response.status).toBe(401);
    expect(suggestAirportPlaces).not.toHaveBeenCalled();
  });

  it.each(["worldwide", "private"])("pasa el alcance %s, autenticado, y la señal de cancelación", async (scope) => {
    const req = request(scope);
    const response = await POST(req);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ matches: [] });
    expect(requireReservationsUser).toHaveBeenCalledWith(req);
    expect(suggestAirportPlaces).toHaveBeenCalledWith("Santiago, Chile", req.signal, scope);
  });

  it("preserva el buscador de aeropuerto sin sesión", async () => {
    const req = request();
    expect((await POST(req)).status).toBe(200);
    expect(requireReservationsUser).not.toHaveBeenCalled();
    expect(suggestAirportPlaces).toHaveBeenCalledWith("Santiago, Chile", req.signal, "shared");
  });
});
