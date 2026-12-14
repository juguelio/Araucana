import { beforeEach, expect, it, vi } from "vitest";
import { corregirMovimiento, registrarMovimiento, registrarMovimientoAdministrativo } from "./movimiento-action";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), update: vi.fn(), delete: vi.fn(), mes: vi.fn(),
  actor: { id: "u", name: "Flor", role: "SECRETARY" }, count: vi.fn(), createMany: vi.fn(), findUnique: vi.fn(), audit: vi.fn()
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  $transaction: (run: (tx: unknown) => unknown) => run({ cashMovement: mocks, cashHandover: mocks })
} }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentOfficeUserOrRedirect: () => mocks.actor, getCurrentAdminOrRedirect: mocks.admin }));
vi.mock("@/lib/accounting/cierre", () => ({ assertMesAbierto: mocks.mes }));
vi.mock("@/lib/audit/record", () => ({ recordAudit: mocks.audit }));
vi.mock("@/lib/booking/admin-filters", () => ({ argentinaDateKey: () => "2026-12-14" }));
vi.mock("./responsable", () => ({ bloquearCaja: vi.fn() }));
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

const original = {
  id: crypto.randomUUID(), actorId: "s", actorName: "Vale", createdAt: new Date("2026-12-14T16:00Z"),
  currency: "USD", amountCents: -1500, reason: "Retiro"
};
const admin = { id: "a", role: "ADMIN", name: "Ana" };

function corregir(accion: "editar" | "borrar", importe = "100,50") {
  const form = new FormData();
  for (const [key, value] of Object.entries({ importe, tipo: "Ingreso", currency: "ARS", reason: "Cambio" })) form.set(key, value);
  return corregirMovimiento(original, accion, form);
}

it("corrige el tipo, importe, moneda y motivo sin cambiar el autor ni la fecha", async () => {
  mocks.admin.mockResolvedValue(admin);
  mocks.findUnique.mockResolvedValue(original);
  expect(await corregir("editar")).toBe("");
  expect(mocks.findUnique).toHaveBeenCalledWith({ where: { id: original.id, register: "OFFICE" } });
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: original.id }, data: { amountCents: 10050, currency: "ARS", reason: "Cambio" } });
  expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    actor: admin, action: "UPDATE", entityId: original.id, changes: {
      amountCents: { before: -1500, after: 10050 }, currency: { before: "USD", after: "ARS" },
      reason: { before: "Retiro", after: "Cambio" }
    }
  }));
});

it("conserva en auditoría el movimiento borrado y quién lo borró", async () => {
  mocks.admin.mockResolvedValue(admin);
  mocks.findUnique.mockResolvedValue(original);
  expect(await corregir("borrar")).toBe("");
  expect(mocks.delete).toHaveBeenCalledWith({ where: { id: original.id } });
  expect(mocks.audit.mock.calls[0][1]).toMatchObject({
    actor: admin, action: "DELETE", entity: "CASH_MOVEMENT", entityId: original.id,
    changes: { actorName: { before: "Vale", after: null }, amountCents: { before: -1500, after: null },
      reason: { before: "Retiro", after: null }, currency: { before: "USD", after: null } }
  });
});

it.each(["editar", "borrar"] as const)("impide %s sin permisos, con datos desactualizados, entrega pendiente o mes cerrado", async accion => {
  mocks.admin.mockRejectedValueOnce(new Error("Sin permiso")).mockResolvedValue(admin);
  await expect(corregir(accion)).rejects.toThrow("Sin permiso");
  expect(mocks.findUnique).not.toHaveBeenCalled();
  mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...original, reason: "Otro" }).mockResolvedValue(original);
  expect(await corregir(accion)).toContain("cambió");
  expect(await corregir(accion)).toContain("cambió");
  mocks.count.mockResolvedValueOnce(1);
  expect(await corregir(accion)).toContain("entrega pendiente");
  mocks.mes.mockRejectedValueOnce(new Error("Mes cerrado"));
  await expect(corregir(accion)).rejects.toThrow("Mes cerrado");
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.delete).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();
});
