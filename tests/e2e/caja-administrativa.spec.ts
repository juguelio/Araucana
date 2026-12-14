import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import { argentinaDateKey } from "../../src/lib/booking/admin-filters";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("La prueba de caja administrativa requiere una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const email = (rol: string) => rol.toLowerCase() + "-" + id + "@example.test";
const mes = argentinaDateKey().slice(0, 7);
const antesDelMes = new Date(new Date(mes + "-01T00:00:00-03:00").getTime() - 1);

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(id, 4);
  await db.user.createMany({ data: ["ADMIN", "ACCOUNTANT", "SECRETARY"].map(role => ({
    id: id + role, role, email: email(role), name: role === "ADMIN" ? "Vale" : role, passwordHash, isActive: true
  })) });
  const datos = { actorId: id + "ADMIN", actorName: "Vale", reason: "Apertura " + id };
  await db.cashMovement.createMany({ data: [
    { ...datos, id: id + "1", currency: "ARS", amountCents: 125000, register: "ADMINISTRATION", createdAt: antesDelMes },
    { ...datos, id: id + "2", currency: "ARS", amountCents: 42000, reason: "Cambio de oficina " + id },
    { ...datos, id: id + "3", currency: "USD", amountCents: 12400, register: "ADMINISTRATION", createdAt: antesDelMes }
  ] });
});

test.afterAll(async () => {
  await db.accountingEntry.deleteMany({ where: { vendor: id } });
  await db.cashMovement.deleteMany({ where: { actorId: id + "ADMIN" } });
  await db.auditLog.deleteMany({ where: { actorId: { startsWith: id } } });
  await db.user.deleteMany({ where: { id: { startsWith: id } } });
  await db.$disconnect();
});

test("caja compartida con arrastre mensual, responsable, moneda y permisos", async ({ page }) => {
  test.slow();
  async function entrar(rol: string) {
    expect((await page.request.post("/api/v1/auth/login", { data: { email: email(rol), password: id } })).status()).toBe(200);
  }
  await entrar("ADMIN");
  await page.goto("/admin/contabilidad?month=" + mes);
  const navegacion = page.getByRole("navigation", { name: "Secciones de Contabilidad" });
  await expect(page.getByRole("link", { name: "Abrir caja administrativa en USD" })).toContainText("124,00");
  await navegacion.getByRole("link", { name: "Egresos", exact: true }).click();
  const cargadosAMano = page.getByRole("link", { name: /Cargados a mano/ });
  await cargadosAMano.click();
  await expect(cargadosAMano).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Mes anterior" }).click();
  await expect(page).not.toHaveURL(new RegExp("month=" + mes));
  await expect(page).toHaveURL(/gasto=a-mano/);
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(page).toHaveURL(new RegExp("month=" + mes));
  await navegacion.getByRole("link", { name: "Caja administrativa", exact: true }).click();
  const resumen = page.getByRole("region", { name: "Efectivo administrativo en ARS" });
  await expect(resumen).toContainText(/Saldo acumulado · ARS.*1\.250,00/);
  await expect(page.getByText("Cambio de oficina " + id)).toHaveCount(0);
  for (const [tipo, importe] of [["Ingreso", "100,50"], ["Egreso", "10,25"]]) {
    await page.getByRole("button", { name: tipo, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Importe").fill(importe);
    await dialog.getByLabel("Motivo").fill(tipo + " " + id);
    await dialog.getByRole("button", { name: "Confirmar " + tipo.toLowerCase() }).click();
    await expect(dialog).not.toBeVisible();
  }
  await expect(resumen).toContainText(/1\.340,25.*Ingresos del mes.*100,50.*Egresos del mes.*10,25/);
  await expect(page.getByRole("row").filter({ hasText: "Ingreso " + id })).toContainText("Vale");
  const registro = await db.cashMovement.findFirstOrThrow({ where: { reason: "Ingreso " + id } });
  expect(registro.register).toBe("ADMINISTRATION");
  expect(await db.auditLog.count({ where: { entityId: registro.id, actorId: id + "ADMIN" } })).toBe(1);
  await page.getByRole("link", { name: "Ver egresos del mes" }).click();
  await expect(page.getByRole("table")).toContainText("Egreso " + id);
  await expect(page.getByRole("table")).not.toContainText("Ingreso " + id);
  await page.getByRole("searchbox", { name: "Motivo o responsable" }).fill("inexistente");
  await page.getByRole("search").getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByText(/Sin coincidencias/)).toBeVisible();
  await page.getByRole("link", { name: "Ver todos", exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Ingreso " + id);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "USD", exact: true }).click();
  await expect(page.getByRole("region", { name: "Efectivo administrativo en USD" })).toContainText("124,00");
  await page.getByRole("link", { name: "Mes anterior" }).click();
  await expect(page.getByText("Apertura " + id)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ingreso", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Volver a Egresos" }).click();
  await expect(page).toHaveURL(/gasto=a-mano/);
  await expect(page).toHaveURL(new RegExp("month=" + mes));
  await navegacion.getByText("Secciones", { exact: true }).click();
  await navegacion.getByRole("link", { name: "Ingresos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ingresos", exact: true }).first()).toBeVisible();
  await entrar("ACCOUNTANT");
  await page.goto("/admin/contabilidad/caja-administrativa?month=" + mes);
  await expect(resumen).toContainText("1.340,25");
  await expect(page.getByRole("button", { name: "Ingreso", exact: true })).toHaveCount(0);
  await entrar("SECRETARY");
  await page.goto("/admin/contabilidad/caja-administrativa");
  await expect(page).toHaveURL(/\/admin\/reservas/);
});

test("un egreso desde la vista diaria conserva el día consultado al guardar", async ({ page }) => {
  const fecha = "2042-05-06";
  expect((await page.request.post("/api/v1/auth/login", { data: { email: email("ADMIN"), password: id } })).status()).toBe(200);
  await page.goto("/admin/contabilidad?seccion=dia&fecha=" + fecha);
  await page.getByRole("button", { name: "Agregar egreso" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('[name="occurredAt"]')).toHaveValue(fecha);
  await dialog.getByLabel("Monto", { exact: false }).fill("123,45");
  await dialog.getByLabel("Proveedor").fill(id);
  await dialog.locator('[name="method"]').selectOption("CASH");
  await dialog.getByRole("button", { name: "Guardar egreso" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL(/fecha=2042-05-06/);
  expect((await db.accountingEntry.findFirstOrThrow({ where: { vendor: id } })).occurredAt.toISOString().slice(0,10)).toBe(fecha);
});
