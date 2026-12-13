import { beforeEach, expect, it, vi } from "vitest";
import { exchangeGoogleIdentity, findExistingGoogleUser, findOrCreateGoogleUser } from "@/lib/auth/google";
import { createSessionForUser } from "@/lib/auth/service";
import { startTravelerSession } from "@/lib/traveler/session";
import { GET } from "./route";

vi.mock("@/lib/auth/google", async (original) => ({
  ...(await original<typeof import("@/lib/auth/google")>()),
  exchangeGoogleIdentity: vi.fn(),
  findExistingGoogleUser: vi.fn(),
  findOrCreateGoogleUser: vi.fn()
}));
vi.mock("@/lib/auth/service", () => ({ createSessionForUser: vi.fn(), deleteSessionByToken: vi.fn(), getTokenFromRequest: () => null }));
vi.mock("@/lib/traveler/session", () => ({ startTravelerSession: vi.fn() }));
vi.mock("@/lib/audit/record", () => ({ recordAuditBestEffort: vi.fn(), requestOrigin: () => ({}) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
const identity = { sub: "google-123", email: "ana@gmail.com", name: "Ana", hostedEmail: true };
const callback = (state: string) =>
  new Request("https://araucana.com.ar/api/v1/auth/google/callback?code=prueba&state=" + state, {
    headers: { cookie: "araucana_google_state=" + state + ".nonce" }
  });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(exchangeGoogleIdentity).mockResolvedValue(identity);
});

it("un acceso de pasajero vuelve a Mis viajes y nunca abre una sesión del personal", async () => {
  const result = await GET(callback("viaje-abc"));
  expect(result.headers.get("location")).toBe("https://araucana.com.ar/mis-viajes");
  expect(startTravelerSession).toHaveBeenCalledWith(identity, result);
  expect(findOrCreateGoogleUser).not.toHaveBeenCalled();
  expect(createSessionForUser).not.toHaveBeenCalled();
});

it("conserva el destino de la encuesta al volver de Google", async () => {
  const id = "c" + "a".repeat(24);
  const result = await GET(callback("historial-abc~" + id));
  expect(result.headers.get("location")).toBe("https://araucana.com.ar/mis-viajes?vista=historial&invitacion=" + id);
  expect(startTravelerSession).toHaveBeenCalledWith(identity, result);
});

it("la entrada común envía al pasajero a sus viajes sin crear un usuario interno", async () => {
  vi.mocked(findExistingGoogleUser).mockResolvedValue(null);
  const result = await GET(callback("cuenta-abc"));
  expect(result.headers.get("location")).toBe("https://araucana.com.ar/mis-viajes");
  expect(startTravelerSession).toHaveBeenCalledWith(identity, result);
  expect(createSessionForUser).not.toHaveBeenCalled();
  expect(findOrCreateGoogleUser).not.toHaveBeenCalled();
});

it.each(["abc", "cuenta-abc"])("el acceso %s usa el rol y la sesión de la oficina", async (state) => {
  const account = {
    id: "42",
    name: "Ana",
    email: identity.email,
    role: "SECRETARY" as const,
    isActive: true,
    passwordHash: null
  };
  vi.mocked(state === "abc" ? findOrCreateGoogleUser : findExistingGoogleUser).mockResolvedValue(
    account as Awaited<ReturnType<typeof findOrCreateGoogleUser>>
  );
  vi.mocked(createSessionForUser).mockResolvedValue({
    user: account,
    token: "session",
    expiresAt: new Date(Date.now() + 60000),
    isActive: true
  });
  const result = await GET(callback(state));
  expect(result.headers.get("location")).toBe("https://araucana.com.ar/admin/reservas");
  if (state === "cuenta-abc") expect(startTravelerSession).toHaveBeenCalledWith(identity, result);
  else expect(startTravelerSession).not.toHaveBeenCalled();
});
