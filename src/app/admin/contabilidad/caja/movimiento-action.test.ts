import { beforeEach, expect, it, vi } from "vitest";
import { corregirMovimiento, registrarMovimiento, registrarMovimientoAdministrativo } from "./movimiento-action";

const mocks = vi.hoisted(() => ({
  turno: vi.fn(), admin: vi.fn(), update: vi.fn(), delete: vi.fn(), mes: vi.fn(),
  actor: { id: "u", name: "Flor", role: "SECRETARY" }, count: vi.fn(), createMany: vi.fn(), findUnique: vi.fn(), audit: vi.fn()
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  $transaction: (run: (tx: unknown) => unknown) => run({ $executeRaw: vi.fn(), cashMovement: mocks, cashHandover: mocks })
} }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentOfficeUserOrRedirect: () => mocks.actor, getCurrentAdminOrRedirect: mocks.admin }));
vi.mock("@/lib/accounting/cierre", () => ({ assertMesAbierto: mocks.mes }));
vi.mock("@/lib/audit/record", () => ({ recordAudit: mocks.audit }));
vi.mock("@/lib/booking/admin-filters", () => ({ argentinaDateKey: () => "2026-12-14" }));
vi.mock("./responsable", async importOriginal => ({ ...await importOriginal<typeof import("./responsable")>(), responsableCaja: mocks.turno, bloquearCaja: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function movimiento(tipo = "Egreso", importe = "1.250,50", accion = registrarMovimiento) {
  const form = new FormData();
  const datos = { id: crypto.randomUUID(), fecha: "2026-12-14", tipo, importe, currency: "ARS", reason: "Cambio" };
  for (const [key, value] of Object.entries(datos)) form.set(key, value);
  return accion(form);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.role = "SECRETARY";
  mocks.createMany.mockResolvedValue({ count: 1 });
});

it.each([["Egreso", -125050], ["Ingreso", 125050]] as const)("registra y audita %s", async (tipo, amountCents) => {
  expect(await movimiento(tipo)).toBe("");
  expect(mocks.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: expect.objectContaining({ amountCents, actorId: "u", actorName: "Flor" }) });
  expect(mocks.audit).toHaveBeenCalledOnce();
});

it("rechaza importes inválidos, entregas pendientes, y duplicados", async () => {
  for (const importe of ["0", "-1", "1,234"]) expect(await movimiento("Ingreso", importe)).toBeTruthy();
  mocks.count.mockResolvedValueOnce(1);
  expect(await movimiento()).toBeTruthy();
  expect(mocks.createMany).not.toHaveBeenCalled();
  mocks.createMany.mockResolvedValueOnce({ count: 0 });
  expect(await movimiento()).toBeTruthy();
  expect(mocks.createMany).toHaveBeenCalledOnce();
  expect(mocks.audit).not.toHaveBeenCalled();
});

it.each(["SECRETARY", "ADMIN", "SUPERADMIN"])("identifica al %s que opera durante otro turno", async role => {
  mocks.actor.role = role;
  expect(await movimiento()).toBe("");
  expect(mocks.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: expect.objectContaining({ actorId: "u" }) });
  mocks.count.mockResolvedValueOnce(1);
  expect(await movimiento()).toBeTruthy();
  expect(mocks.createMany).toHaveBeenCalledOnce();
});

it("registra el efectivo de administración con la sesión administrativa y fuera del turno de oficina", async () => {
  mocks.admin.mockResolvedValue({ id: "adm", name: "Vale", role: "ADMIN" });
  expect(await movimiento("Ingreso", "250", registrarMovimientoAdministrativo)).toBe("");
  expect(mocks.count).not.toHaveBeenCalled();
  expect(mocks.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: expect.objectContaining({
    register: "ADMINISTRATION", actorId: "adm", actorName: "Vale", amountCents: 25000
  }) });
});

it("exige permiso administrativo antes de escribir", async () => {
  mocks.admin.mockRejectedValue(new Error("Acceso denegado"));
  await expect(movimiento("Ingreso", "250", registrarMovimientoAdministrativo)).rejects.toThrow();
  expect(mocks.createMany).not.toHaveBeenCalled();
});

const original = { id: crypto.randomUUID(), actorId: "u", actorName: "Flor", createdAt: new Date("2026-12-14T16:00Z"),
  revision: 0, currency: "USD", amountCents: -1500, reason: "Retiro" };
const turno = { id: "u", desde: new Date("2026-12-14T15:00Z"), pendiente: false };
function corregir(accion: "editar" | "anular", motivo = "Error de carga") {
  const form = new FormData();
  for (const [key, value] of Object.entries({ importe: "100,50", tipo: "Ingreso", currency: "ARS", reason: "Cambio", motivoCorreccion: motivo })) form.set(key, value);
  return corregirMovimiento(original, accion, form);
}

it.each(["editar", "anular"] as const)("permite %s sólo al titular del movimiento y del turno", async accion => {
  mocks.turno.mockResolvedValue(turno);
  mocks.findUnique.mockResolvedValue(original);
  expect(await corregir(accion)).toBe("");
  expect(mocks.update).toHaveBeenCalledOnce();
  expect(mocks.delete).not.toHaveBeenCalled();
  expect(mocks.audit.mock.calls[0][1]).toMatchObject({ actor: mocks.actor, entityId: original.id,
    action: accion === "anular" ? "CANCEL" : "UPDATE", summary: expect.stringContaining("Error de carga") });
});
it.each(["editar", "anular"] as const)("rechaza %s sin alterar caja ni auditoría", async accion => {
  mocks.turno.mockResolvedValue(turno);
  mocks.findUnique.mockResolvedValue(original);
  for (const fila of [null, { ...original, actorId: "otra" }, { ...original, revision: 1 },
    { ...original, voidedAt: new Date() }, { ...original, createdAt: new Date("2026-12-14T14:00Z") }]) {
    mocks.findUnique.mockResolvedValueOnce(fila);
    expect(await corregir(accion)).toBeTruthy();
  }
  for (const estado of [{ ...turno, pendiente: true }, { ...turno, id: "otra" }, { ...turno, desde: null }]) {
    mocks.turno.mockResolvedValueOnce(estado);
    expect(await corregir(accion)).toBeTruthy();
  }
  expect(await corregir(accion, "  ")).toBeTruthy();
  mocks.count.mockResolvedValueOnce(1);
  expect(await corregir(accion)).toContain("pendiente");
  mocks.mes.mockRejectedValueOnce(new Error("Mes cerrado"));
  await expect(corregir(accion)).rejects.toThrow("Mes cerrado");
  expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
});
