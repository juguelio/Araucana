import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");

const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const token = randomUUID();
const email = `naves-${token}@example.com`;
const secretaria = `secretaria-${token}@example.com`;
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
  await db.user.create({ data: { email: secretaria, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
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
  await db.user.deleteMany({ where: { email: { in: [email, driverEmail, secretaria].filter(Boolean) } } });
  await db.$disconnect();
});

async function entrar(page: import("@playwright/test").Page, cuenta: string) {
  expect((await page.request.post("/api/v1/auth/login", { data: { email: cuenta, password } })).status()).toBe(200);
}

test("una nave activa sin transporte público no se muestra como no habilitada", async ({ page }) => {
  await entrar(page, email);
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

test("abre la asignación desde la fila de la nave", async ({ page }) => {
  await entrar(page, email);
  await page.goto(`/admin/naves?fecha=${day}#flota`);
  await page.screenshot({ path: "/tmp/araucana-490-before.png", fullPage: true });
  const fila = page.locator(".naves-fila").filter({ hasText: `A${token.slice(0, 4)}` });
  await fila.locator(".menu-fila-boton").click();
  await page.screenshot({ path: "/tmp/araucana-490-menu.png", fullPage: true });
  await fila.getByRole("link", { name: "Asignar a un servicio" }).click();

  await expect(page).toHaveURL(new RegExp(`asignar=${asignableId}`));
  const asignar = page.locator(`#asignar-${asignableId}`);
  await expect(asignar.getByText(new RegExp(`Asignar .*A${token.slice(0, 4)}`))).toBeVisible();
  await page.screenshot({ path: "/tmp/araucana-490-asignar.png", fullPage: true });
});

test("asigna nave y chofer desde la fila de la nave", async ({ page }) => {
  await entrar(page, email);
  await page.goto(`/admin/naves?fecha=${day}&asignar=${asignableId}#flota`);
  const asignar = page.locator(`#asignar-${asignableId}`);
  await expect(asignar).toBeVisible();
  await asignar.getByRole("button", { name: new RegExp(`Asignar esta nave · Neuquén ${token.slice(0, 4)}`) }).click();

  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("radio", { name: new RegExp(`Combi asignable`) })).toBeChecked();
  await modal.getByRole("searchbox", { name: /^Chofer para/ }).fill(`Chofer ${token.slice(0, 6)}`);
  await modal.getByRole("radio", { name: new RegExp(`Chofer ${token.slice(0, 6)}`) }).check();
  await modal.getByRole("button", { name: "Guardar asignación" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Nave asignada a la salida." })).toBeVisible();
  await expect(page.getByText("No hay servicios sin nave")).toHaveCount(0);

  const saved = await db.schedule.findUniqueOrThrow({ where: { id: scheduleId }, select: { vehicleId: true, driverId: true } });
  expect(saved).toEqual({ vehicleId: asignableId, driverId });
  await expect(page.locator(".naves-fila").filter({ hasText: `A${token.slice(0, 4)}` })).toContainText("Salida de ruta");
});

test("secretaría accede a la flota, edita una nave y gestiona choferes sin borrar cuentas ni unidades", async ({ page }) => {
  await entrar(page, secretaria);
  await page.goto("/admin/naves/en-vivo");
  await expect(page.getByRole("heading", { name: "Naves en vivo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Naves", exact: true }).first()).toBeVisible();
  for (const endpoint of ["driver-locations", "driver-trails?dia=hoy", "vehicles", "vehicles/" + activaId]) {
    expect((await page.request.get("/api/v1/admin/" + endpoint)).status(), endpoint).toBe(200);
  }
  await page.getByRole("link", { name: "Tablero de flota" }).click();
  await expect(page.getByRole("link", { name: "Agregar nave" })).toBeVisible();
  await page.goto(`/admin/naves/${activaId}/editar`);
  await expect(page.getByRole("button", { name: /Borrar nave|Archivar nave/ })).toHaveCount(0);
  const nombre = "Unidad editada " + token.slice(0, 6);
  await page.locator('input[name="name"]').fill(nombre);
  await page.locator('input[name="brand"]').fill("Mercedes-Benz");
  await page.locator('input[name="model"]').fill("Sprinter");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(new RegExp("/admin/naves/" + activaId + "[?]notice="));
  expect((await db.vehicle.findUniqueOrThrow({ where: { id: activaId } })).name).toBe(nombre);
  for (const seccion of ["documentacion", "vencimientos", "recorridos", "danios", "reparaciones", "service", "consumos"]) {
    await page.goto(`/admin/naves/${activaId}/${seccion}`);
    await expect(page).toHaveURL(new RegExp("/" + seccion + "$"));
    await expect(page.locator("h1").first()).toBeVisible();
  }
  await page.goto(`/admin/choferes/${driverId}/actividad?dia=${day}`);
  await expect(page.getByRole("button", { name: /Asignar viaje a/ })).toBeVisible();
  await page.getByRole("link", { name: "Editar chofer" }).click();
  await expect(page.locator('input[name="role"]')).toHaveValue("DRIVER");
  await expect(page.getByRole("button", { name: "Eliminar chofer" })).toHaveCount(0);
  await page.goto(`/admin/choferes/calendario?dia=${day}`);
  await expect(page.getByRole("button", { name: /Asignar viaje a/ }).first()).toBeVisible();
});
