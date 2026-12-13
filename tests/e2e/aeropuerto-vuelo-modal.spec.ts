import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID().slice(0, 8);
const email = `vuelo-modal-${suffix}@example.com`;
const password = `Test-${suffix}-vuelo`;
const numero = `AR${1000 + Math.floor(Math.random() * 8999)}`;

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin vuelos", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
});
test.afterAll(async () => { await db.$disconnect(); });

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

test("el formulario de carga manual está detrás de un botón y se abre en un modal", async ({ page }) => {
  await page.goto("/admin/salidas-del-dia?date=2031-05-20");
  await page.getByText("Agregar al día", { exact: true }).click();
  await expect(page.getByLabel("Número de vuelo")).toHaveCount(0);
  // Ni la clave de AirLabs ni «Actualizar ahora»: los vuelos de hoy se refrescan solos al abrir la pantalla.
  await expect(page.getByText("Clave de AirLabs")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actualizar ahora" })).toHaveCount(0);

  await page.getByRole("button", { name: "Cargar vuelo a mano" }).click();
  const modal = page.getByRole("dialog", { name: "Cargar vuelo a mano" });
  await expect(modal).toBeVisible();


  await modal.getByLabel("Número de vuelo").fill(numero);
  await modal.getByLabel("Aerolínea").fill("Aerolíneas Argentinas");
  await modal.getByLabel(/Origen/).fill("Aeroparque (AEP)");
  await modal.getByLabel("Fecha y hora programada").fill("2031-05-20T14:30");
  await modal.getByRole("button", { name: "Agregar vuelo" }).click();

  await expect(page.getByText(`Vuelo ${numero} cargado.`)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await db.flight.count({ where: { number: numero, source: "MANUAL" } })).toBe(1);
});

test("la pantalla de hoy abre aunque AirLabs no responda (refresco automático)", async ({ page }) => {
  await page.goto("/admin/aeropuerto");
  await expect(page.getByRole("heading", { name: "Aeropuerto" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cargar vuelo a mano" })).toHaveCount(0);
  await expect(page.locator(".admin-top").getByRole("link", { name: /Hoja del día|Nueva reserva/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Nueva reserva", exact: true })).toHaveAttribute("href", /servicio=aeropuerto&date=/);
});

test("un error de carga se muestra dentro del modal, sin cerrarlo", async ({ page }) => {
  await page.goto("/admin/salidas-del-dia?date=2031-05-20");
  await page.getByText("Agregar al día", { exact: true }).click();
  await page.getByRole("button", { name: "Cargar vuelo a mano" }).click();
  const modal = page.getByRole("dialog", { name: "Cargar vuelo a mano" });
  await modal.getByLabel("Número de vuelo").fill(numero);
  await modal.getByLabel(/Origen/).fill("Aeroparque (AEP)");
  await modal.getByLabel("Fecha y hora programada").fill("2031-05-20T14:30");
  await modal.getByRole("button", { name: "Agregar vuelo" }).click();

  await expect(modal.getByText(/ya está cargado/)).toBeVisible();
  await expect(modal).toBeVisible();
});

test("el acceso flotante acompaña el panel y las agendas en celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, href] of [
    ["/admin", "/admin/reservas/nueva"],
    ["/admin/reservas", "/admin/reservas/nueva"],
    ["/admin/servicio-publico", "/admin/reservas/nueva?servicio=regular"],
    ["/admin/viajes-especiales", "/admin/reservas/nueva?servicio=especial"],
  ]) {
    await page.goto(path);
    const plus = page.getByRole("link", { name: "Nueva reserva", exact: true });
    await expect(plus).toHaveAttribute("href", href);
    await expect(plus).toHaveCSS("position", "fixed");
    await expect(plus).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".admin-top, .reservas-cabecera").getByText(/^(Vender pasaje|Salidas del día|Nuevo viaje|Reservar)$/)).toHaveCount(0);
  }
});
