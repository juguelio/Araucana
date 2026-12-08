import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * Listado de reservas: la fila entera abre el detalle (#483).
 * Los controles de la fila (acción, estado/pago y menú) siguen siendo interactivos.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");

const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const email = `fila-click-${suffix}@example.com`;
const password = `Test-${suffix}`;
const code = `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`;
const shortCode = createReservationShortCode();

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin fila", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const route = await db.travelRoute.create({
    data: { slug: `fila-click-${suffix}`, from: "Aeropuerto Chapelco (CPC)", to: "San Martín", via: "Directo", durationMin: 30, priceCents: 1500000, category: "Argentina", description: "Prueba aislada", stops: [] }
  });
  const vehicle = await db.vehicle.create({ data: { name: `Fila ${suffix}`, seats: { create: Array.from({ length: 4 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const day = new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10);
  const schedule = await db.schedule.create({
    data: { routeId: route.id, vehicleId: vehicle.id, departureAt: new Date(`${day}T10:09:00-03:00`), arrivalAt: new Date(`${day}T10:39:00-03:00`), status: "OPEN" }
  });
  await db.reservation.create({
    data: {
      code,
      shortCode,
      route: { connect: { id: route.id } },
      schedule: { connect: { id: schedule.id } },
      passengerCount: 1,
      status: "PENDING_PAYMENT",
      totalCents: 1500000,
      currency: "ARS",
      passenger: { create: { firstName: "Fila", lastName: "Click", email: "fila@example.com", phone: "+549****0000", documentType: "DNI", documentId: "30111222" } },
      payment: { create: { provider: "MANUAL", status: "PENDING", amountCents: 1500000, currency: "ARS" } }
    }
  });
});

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { code } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

for (const ancho of [1280, 390]) {
  test(`los tres puntos abren las opciones de la reserva a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    const listado = `/admin/reservas?code=${code}`;
    await page.goto(listado);
    const row = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
    const opciones = row.getByLabel(/^Más opciones de/);
    await opciones.click();
    const menu = row.locator(".menu-fila-lista");
    await expect(menu).toBeVisible();
    await expect(menu.getByText(/^(Ver reserva|Editar reserva|Subir comprobante)$/)).toHaveCount(0);
    await menu.getByRole("button", { name: "Cancelar reserva" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(listado);
  });
}

test("click en la fila abre la reserva y los controles no navegan", async ({ page }) => {
  await page.goto(`/admin/reservas?code=${code}`);
  const row = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
  await expect(row).toHaveCount(1);
  const hit = row.locator(".reservas-fila-hit");
  await expect(hit).toHaveAttribute("href", `/admin/reservas/${code}`);
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  await page.screenshot({ path: "/tmp/araucana-483-e2e-list.png", fullPage: true });
  await page.mouse.click(box.x + 18, box.y + box.height / 2);
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${code}$`));
  await page.screenshot({ path: "/tmp/araucana-483-e2e-detail.png", fullPage: true });

  await page.goto(`/admin/reservas?code=${code}`);
  const rowAgain = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
  await rowAgain.getByRole("button", { name: /Ver estado y pago/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/reservas\\?code=${code}`));
});
