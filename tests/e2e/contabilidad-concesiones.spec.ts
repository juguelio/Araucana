import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("La prueba de acuerdos requiere una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const mes = "2043-12";
const ruta = "/admin/contabilidad?month=" + mes + "&seccion=concesiones";
const correo = (role: string) => role.toLowerCase() + "-" + id + "@example.test";

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(id, 4);
  await db.user.createMany({ data: ["ADMIN", "ACCOUNTANT"].map(role => ({ role, email: correo(role), passwordHash, isActive: true })) });
  await db.schoolRun.createMany({ data: ["Escuela", "Escuela", "Aeropuerto"].map((nombre, i) => ({
    id: id + i, routeName: nombre + " " + id, shift: "Mañana", serviceDate: new Date(mes + "-0" + (i + 1))
  })) });
});

test.afterAll(async () => {
  await db.auditLog.deleteMany({ where: { entityId: { endsWith: id } } });
  await db.concessionAgreement.deleteMany({ where: { period: mes, routeName: { endsWith: id } } });
  await db.schoolRun.deleteMany({ where: { id: { startsWith: id } } });
  await db.user.deleteMany({ where: { email: { in: [correo("ADMIN"), correo("ACCOUNTANT")] } } });
  await db.$disconnect();
});

test("un importe por recorrido y mes, separado por moneda, también en móvil y en lectura", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email: correo("ADMIN"), password: id } })).status()).toBe(200);
  await page.goto(ruta);
  const resumen = page.locator("dl", { hasText: "Servicios del mes" });
  const contratos = page.getByRole("table", { name: "Importes por recorrido" });
  const escuela = contratos.getByRole("row").filter({ hasText: "Escuela " + id });
  const aeropuerto = contratos.getByRole("row").filter({ hasText: "Aeropuerto " + id });
  await expect(escuela).toContainText("Sin importe cargado");
  await escuela.getByText("Cargar importe").click();
  await escuela.getByLabel("Importe pactado").fill("25.000.000,51");
  await escuela.getByRole("button", { name: "Guardar importe" }).click();
  await expect(resumen).toContainText(/Pactado · ARS.*25\.000\.000,51/);
  await aeropuerto.getByText("Cargar importe").click();
  await aeropuerto.getByLabel("Moneda").selectOption("USD");
  await aeropuerto.getByLabel("Importe pactado").fill("345,75");
  await aeropuerto.getByRole("button", { name: "Guardar importe" }).click();
  await expect(resumen).toContainText(/Pactado · USD.*345,75/);
  await expect(resumen).toContainText(/Recorridos sin importe0Servicios del mes3/);
  await escuela.getByText("Editar importe").click();
  await escuela.getByLabel("Importe pactado").fill("50.000");
  await escuela.getByRole("button", { name: "Guardar importe" }).click();
  await expect(resumen).toContainText(/Pactado · ARS.*50\.000/);
  await page.getByRole("link", { name: "Mes anterior" }).click();
  await expect(page.getByText(/Sin servicios ni contratos registrados/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(escuela).toContainText("50.000");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await page.request.post("/api/v1/auth/login", { data: { email: correo("ACCOUNTANT"), password: id } })).status()).toBe(200);
  await page.goto(ruta);
  await expect(resumen).toContainText("50.000");
  await expect(contratos.getByText("Editar importe")).toHaveCount(0);
});
