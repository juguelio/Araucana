import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");

const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const token = randomUUID();
const email = `naves-${token}@example.com`;
const password = `Test-${token}`;
const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
const local = (value: string) => new Date(`${value}:00-03:00`);
let routeId = "";
let scheduleId = "";
let activaId = "";
let inactivaId = "";
let asignableId = "";
let driverId = "";
let driverEmail = "";

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin naves", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const activa = await db.vehicle.create({
    data: {
      name: `Combi privada ${token.slice(0, 6)}`,
      internalNumber: `N${token.slice(0, 4)}`,
      isActive: true,
      publicTransport: false,
      kind: "CAMIONETA",
      seats: { create: Array.from({ length: 4 }, (_, index) => ({ number: String(index + 1), row: index + 1, column: 1 })) }
    }
  });
  activaId = activa.id;
  const asignable = await db.vehicle.create({
    data: {
      name: `Combi asignable ${token.slice(0, 6)}`,
      internalNumber: `A${token.slice(0, 4)}`,
      isActive: true,
      publicTransport: true,
      kind: "CAMIONETA",
      seats: { create: Array.from({ length: 4 }, (_, index) => ({ number: String(index + 1), row: index + 1, column: 1 })) }
    }
  });
  asignableId = asignable.id;
  driverEmail = `chofer-${token}@example.com`;
  driverId = (await db.user.create({ data: { email: driverEmail, name: `Chofer ${token.slice(0, 6)}`, role: "DRIVER", isActive: true } })).id;
  const inactiva = await db.vehicle.create({
    data: { name: `Combi vieja ${token.slice(0, 6)}`, internalNumber: `V${token.slice(0, 4)}`, isActive: false, publicTransport: false, kind: "CAMIONETA" }
  });
  inactivaId = inactiva.id;
  const route = await db.travelRoute.create({
    data: {
      slug: `naves-${token}`,
      from: `Neuquén ${token.slice(0, 4)}`,
      to: `San Martín ${token.slice(0, 4)}`,
      via: "Ruta 40",
      durationMin: 240,
      priceCents: 10000,
      category: "Regular",
      description: "Prueba de asignación desde Naves",
      stops: [],
      schedules: { create: { departureAt: local(`${day}T10:00`), arrivalAt: local(`${day}T14:00`) } }
    },
    include: { schedules: { select: { id: true } } }
  });
  routeId = route.id;
  scheduleId = route.schedules[0].id;
});

test.afterAll(async () => {
  if (scheduleId) await db.schedule.delete({ where: { id: scheduleId } });
  if (routeId) await db.travelRoute.delete({ where: { id: routeId } });
  await db.vehicle.deleteMany({ where: { id: { in: [activaId, inactivaId, asignableId].filter(Boolean) } } });
  await db.user.deleteMany({ where: { email: { in: [email, driverEmail].filter(Boolean) } } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

test("una nave activa sin transporte público no se muestra como no habilitada", async ({ page }) => {
  await page.goto("/admin/naves");
  await page.screenshot({ path: "/tmp/araucana-487-naves.png", fullPage: true });
  const activa = page.locator(".naves-fila").filter({ hasText: `N${token.slice(0, 4)}` });
  const inactiva = page.locator(".naves-fila").filter({ hasText: `V${token.slice(0, 4)}` });

  await expect(activa).toContainText("Solo privados");
  await expect(activa).not.toContainText("No habilitada");
  await expect(inactiva).toContainText("No habilitada");

  await page.getByRole("link", { name: /No habilitadas/ }).click();
  await expect(inactiva).toHaveCount(1);
  await expect(activa).toHaveCount(0);
});

test("abre el selector de nave y chofer desde Naves", async ({ page }) => {
  await page.goto(`/admin/naves?fecha=${day}`);
  const section = page.locator("#asignaciones");
  await expect(section.getByRole("heading", { name: "Asignar nave y chofer" })).toBeVisible();
  await page.screenshot({ path: "/tmp/araucana-487-asignar.png", fullPage: true });
  const trigger = section.getByRole("button", { name: /Asignar nave y chofer · Neuquén/ });
  await trigger.click();

  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await page.screenshot({ path: "/tmp/araucana-487-selector.png", fullPage: true });
  await modal.getByRole("searchbox", { name: /^Nave para/ }).fill(`N${token.slice(0, 4)}`);
  await modal.getByRole("radio", { name: new RegExp(`Combi privada`) }).check();
  await expect(modal.getByRole("button", { name: "Guardar asignación" })).toBeEnabled();
});

test("asigna nave y chofer desde Naves y la salida deja de figurar sin nave", async ({ page }) => {
  await page.goto(`/admin/naves?fecha=${day}`);
  const section = page.locator("#asignaciones");
  await section.getByRole("button", { name: /Asignar nave y chofer · Neuquén/ }).click();

  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await modal.getByRole("searchbox", { name: /^Nave para/ }).fill(`A${token.slice(0, 4)}`);
  await modal.getByRole("radio", { name: new RegExp(`Combi asignable`) }).check();
  await modal.getByRole("searchbox", { name: /^Chofer para/ }).fill(`Chofer ${token.slice(0, 6)}`);
  await modal.getByRole("radio", { name: new RegExp(`Chofer ${token.slice(0, 6)}`) }).check();
  await modal.getByRole("button", { name: "Guardar asignación" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Nave asignada a la salida." })).toBeVisible();
  await expect(section.getByText("No hay servicios sin nave")).toBeVisible();

  const saved = await db.schedule.findUniqueOrThrow({ where: { id: scheduleId }, select: { vehicleId: true, driverId: true } });
  expect(saved).toEqual({ vehicleId: asignableId, driverId });
  await expect(page.locator(".naves-fila").filter({ hasText: `A${token.slice(0, 4)}` })).toContainText("Salida de ruta");
});
