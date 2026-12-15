import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { read } from "xlsx";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
  throw new Error("Esta prueba requiere PostgreSQL local aislado.");
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const email = id + "@example.test";
const period = "2033-09";
let lote: string | undefined;
test.beforeAll(async () => {
  await db.user.create({ data: { id, email, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(id, 4) } });
  await db.employee.create({ data: { id, name: "Persona " + id } });
});
test.afterAll(async () => {
  await db.payrollSettlement.deleteMany({ where: { employeeId: id } });
  if (lote) await db.payrollBankBatch.delete({ where: { id: lote } });
  await db.auditLog.deleteMany({ where: { actorId: id } });
  await db.employee.deleteMany({ where: { id } });
  await db.user.deleteMany({ where: { id } });
  await db.$disconnect();
});

test("corrige el adelanto, distribuye por canal y descarga el mismo lote sin registrar pagos", async ({ page }) => {
  test.slow();
  page.setDefaultTimeout(12000);
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: id } })).status()).toBe(200);
  await page.goto("/admin/contabilidad?seccion=sueldos&month=" + period);
  await page.getByRole("link", { name: "Preparar liquidación y archivo BPN" }).click();
  await expect(page.getByRole("heading", { name: "Liquidación de haberes", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Persona", exact: true }).selectOption(id);
  await page.getByRole("button", { name: "Abrir recibo" }).click();
  await page.getByLabel("Neto del recibo").fill("220000");
  await page.getByLabel("Otros adelantos entregados").fill("150000");
  await page.getByLabel("BPN", { exact: true }).fill("220000");
  await page.getByLabel("CBU de destino").fill("0000000000000000000001");
  await page.getByLabel("CUIT de destino").fill("20000000001");
  await page.getByRole("button", { name: "Guardar recibo" }).click();
  await expect(page.getByText(/La distribución supera el saldo/)).toContainText("150.000");
  await expect(page.getByRole("button", { name: "Generar archivo BPN" })).toHaveCount(0);
  await page.getByRole("link", { name: "Revisar", exact: true }).click();
  await page.getByLabel("Efectivo", { exact: true }).fill("9999,99");
  await page.getByLabel("BPN", { exact: true }).fill("60000,01");
  await page.getByRole("button", { name: "Guardar recibo" }).click();
  const fecha = new Date(Date.now() + 7 * 86400000);
  while ([0, 6].includes(fecha.getUTCDay())) fecha.setUTCDate(fecha.getUTCDate() + 1);
  await page.getByRole("textbox", { name: "Fecha de acreditación", exact: true }).fill(fecha.toISOString().slice(0, 10).split("-").reverse().join("/"));
  await page.getByLabel("Confirmé que la fecha es hábil").check();
  await page.getByRole("button", { name: "Generar archivo BPN" }).click();
  const link = page.getByRole("link", { name: "Descargar .xls" }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  lote = new URL(href!, page.url()).searchParams.get("id")!;
  const descargado = page.waitForEvent("download");
  await link.click();
  const bytes = await readFile((await (await descargado).path())!);
  const sheet = read(bytes).Sheets["Pago de haberes"];
  expect(sheet.A2.v).toBe("0000000000000000000001");
  expect(sheet.D2.v).toBe(60000.01);
  expect(await (await page.request.get(href!)).body()).toEqual(bytes);
  await expect(page.getByRole("button", { name: "Generar archivo BPN" })).toHaveCount(0);
  expect(await db.accountingEntry.count({ where: { salaryPeriod: period, userId: id } })).toBe(0);
});
