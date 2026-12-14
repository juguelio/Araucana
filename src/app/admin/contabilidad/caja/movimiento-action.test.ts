import { beforeEach, expect, it, vi } from "vitest";
import { registrarMovimiento } from "./movimiento-action";

const mocks = vi.hoisted(() => ({
  actor: { id: "u", name: "Flor", role: "SECRETARY" }, responsable: vi.fn(), count: vi.fn(), create: vi.fn(), findUnique: vi.fn(), audit: vi.fn()
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  $transaction: (run: (tx: unknown) => unknown) => run({ cashMovement: mocks, cashHandover: mocks })
} }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentOfficeUserOrRedirect: () => mocks.actor }));
vi.mock("@/lib/accounting/cierre", () => ({ assertMesAbierto: vi.fn() }));
vi.mock("@/lib/audit/record", () => ({ recordAudit: mocks.audit }));
vi.mock("@/lib/booking/admin-filters", () => ({ argentinaDateKey: () => "2026-12-14" }));
vi.mock("./responsable", () => ({ responsableCaja: mocks.responsable, bloquearCaja: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function movimiento(tipo = "Egreso", importe = "1.250,50") {
  const form = new FormData();
  const datos = { id: crypto.randomUUID(), fecha: "2026-12-14", tipo, importe, currency: "ARS", reason: "Cambio" };
  for (const [key, value] of Object.entries(datos)) form.set(key, value);
  return registrarMovimiento(form);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.role = "SECRETARY";
  mocks.responsable.mockResolvedValue({ id: "u" });
});

it.each([["Egreso", -125050], ["Ingreso", 125050]] as const)("registra y audita %s", async (tipo, amountCents) => {
  expect(await movimiento(tipo)).toBe("");
  expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ amountCents, actorId: "u" }) });
  expect(mocks.audit).toHaveBeenCalledOnce();
});

it("rechaza importes inválidos, entregas pendientes, otro responsable y duplicados", async () => {
  for (const importe of ["0", "-1", "1,234"]) expect(await movimiento("Ingreso", importe)).toBeTruthy();
  mocks.count.mockResolvedValueOnce(1);
  expect(await movimiento()).toBeTruthy();
  mocks.responsable.mockResolvedValueOnce({ id: "otro" });
  expect(await movimiento()).toBeTruthy();
  mocks.findUnique.mockResolvedValueOnce({ id: "existente" });
  expect(await movimiento()).toBeTruthy();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();
});

it.each(["ADMIN", "SUPERADMIN"])("identifica al %s que opera durante otro turno", async role => {
  mocks.actor.role = role;
  mocks.responsable.mockResolvedValue({ id: "otra-persona" });
  expect(await movimiento()).toBe("");
  expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: "u" }) });
  mocks.count.mockResolvedValueOnce(1);
  expect(await movimiento()).toBeTruthy();
  expect(mocks.create).toHaveBeenCalledOnce();
});
