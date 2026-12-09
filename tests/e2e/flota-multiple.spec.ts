import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { test, expect, type Locator } from "@playwright/test";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Se requiere una base de prueba local.");
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID().slice(0, 8);
const email = `flota-${token}@example.test`;
const day = "2033-08-15";
const routeName = `Recorrido de prueba ${token}`;
const vehicleName = (index: number) => `Nave ${index} ${token}`;
const driverName = (index: number) => `Chofer ${index} ${token}`;
let routeId: string;
let scheduleId: string;
let schoolId: string;

test.beforeAll(async () => {
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(token, 4), isActive: true, role: "ADMIN" } });
  for (const i of [1, 2]) {
    await db.vehicle.create({ data: { name: vehicleName(i), internalNumber: token + i,
      seats: { create: [{ number: "1", row: 1, column: 1 }] } } });
    await db.user.create({ data: { email: i + email, name: driverName(i), isActive: true, role: "DRIVER" } });
  }
  const route = await db.travelRoute.create({ data: { slug: token, from: "San Martín de los Andes", to: routeName,
    via: "", durationMin: 40, priceCents: 100, category: "Regular", description: "", stops: [],
    schedules: { create: { departureAt: new Date(day + "T12:00Z"), arrivalAt: new Date(day + "T12:40Z") } } },
    include: { schedules: true } });
  routeId = route.id;
  scheduleId = route.schedules[0].id;
  schoolId = (await db.schoolRun.create({ data: { routeName, shift: "Tarde", serviceDate: new Date(day) } })).id;
});

test.afterAll(async () => {
  if (schoolId) await db.schoolRun.delete({ where: { id: schoolId } });
  if (routeId) await db.travelRoute.delete({ where: { id: routeId } });
  await db.vehicle.deleteMany({ where: { name: { in: [vehicleName(1), vehicleName(2)] } } });
  await db.user.deleteMany({ where: { email: { in: [email, "1" + email, "2" + email] } } });
  await db.$disconnect();
});

async function selectPair(modal: Locator, i: number) {
  await modal.getByRole("searchbox", { name: /^Nave para/ }).fill(token + i);
  await modal.getByRole("radio", { name: new RegExp(vehicleName(i)) }).check();
  await modal.getByRole("searchbox", { name: /^Chofer para/ }).fill(driverName(i));
  await modal.getByRole("radio", { name: new RegExp(driverName(i)) }).check();
}

test("Viajes especiales da espacio al selector y ubica los horarios debajo", async ({ page }) => {
  const fecha = "2033-08-16";
  const trip = await db.specialTrip.create({ data: {
    client: routeName, serviceDate: new Date(fecha), status: "PENDING", legs: [], destinationSearch: routeName,
    billingMode: "UNKNOWN", currency: "ARS", payments: []
  } });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.goto(`/admin/viajes-especiales/dia?fecha=${fecha}`);
    const row = page.getByRole("row").filter({ hasText: routeName });
    await row.getByRole("button", { name: /Asignar nave y chofer/ }).click();
    const dialog = page.getByRole("dialog", { name: routeName });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const nave = (await dialog.getByRole("searchbox", { name: /^Nave para/ }).boundingBox())!;
      const chofer = (await dialog.getByRole("searchbox", { name: /^Chofer para/ }).boundingBox())!;
      const desde = (await dialog.getByLabel("Desde").boundingBox())!;
      const selector = (await dialog.locator(".flota-selector").boundingBox())!;
      expect(nave.width).toBeGreaterThan(200);
      expect(chofer.width).toBeGreaterThan(200);
      if (width > 720) expect(chofer.x).toBeGreaterThan(nave.x + nave.width);
      else expect(chofer.y).toBeGreaterThan(nave.y + nave.height);
      expect(desde.y).toBeGreaterThanOrEqual(selector.y + selector.height);
      expect(desde.height).toBeLessThan(65);
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await dialog.getByRole("searchbox", { name: /^Nave para/ }).fill(vehicleName(1));
    await dialog.getByRole("radio", { name: new RegExp(vehicleName(1)) }).check();
    await dialog.getByRole("radio", { name: new RegExp(driverName(1)) }).check();
    await dialog.getByRole("button", { name: "Guardar asignaciones" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toContainText(driverName(1));
    await expect(row).toContainText(vehicleName(1));
  } finally {
    await db.specialTrip.delete({ where: { id: trip.id } });
  }
});

test("la segunda nave se suma a la misma salida desde su ficha", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.goto(`/admin/rutas/${routeId}/salidas/${scheduleId}`);
  const dialog = page.getByRole("dialog");
  for (const i of [1, 2]) {
    await page.getByRole("button", { name: /Asignar nave y chofer/ }).click();
    const add = dialog.locator("details").filter({ has: page.locator("summary", { hasText: "Sumar otra nave" }) });
    if (i === 2) await add.locator("summary").click();
    const editor = i === 2 ? add : dialog;
    await selectPair(editor, i);
    await editor.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: vehicleName(i) })).toContainText(driverName(i));
  }
  await expect(page).toHaveURL(new RegExp(scheduleId));
  expect(await db.scheduleUnit.count({ where: { scheduleId } })).toBe(1);
  await page.reload();
  for (const i of [1, 2]) await expect(page.getByRole("row").filter({ hasText: vehicleName(i) })).toContainText(driverName(i));
});

test("Concesiones conserva las dos parejas y cuenta el recorrido una sola vez", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.goto(`/admin/escolares?fecha=${day}`);
  const row = page.locator(`#servicio-${schoolId}`);
  await row.getByRole("button", { name: /Sin nave asignada/ }).click();
  const dialog = page.getByRole("dialog");
  await selectPair(dialog, 1);
  await dialog.getByRole("button", { name: "Confirmar nave y chofer" }).click();
  await dialog.getByRole("button", { name: "Sumar otra nave" }).click();
  await selectPair(dialog, 2);
  await dialog.getByRole("button", { name: "Confirmar nave y chofer" }).click();
  await dialog.getByRole("button", { name: "Guardar asignación" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText(vehicleName(1));
  await expect(row).toContainText(vehicleName(2));
  const run = await db.schoolRun.findUniqueOrThrow({ where: { id: schoolId }, include: { vehicle: true, driver: true, extraUnits: { include: { vehicle: true, driver: true } } } });
  expect([run, ...run.extraUnits].map(u => [u.vehicle?.name, u.driver?.name])).toEqual([1, 2].map(i => [vehicleName(i), driverName(i)]));
  await page.goto(`/admin/escolares/semana?semana=${day}`);
  const card = page.locator("[data-service]").filter({ hasText: routeName });
  await expect(card).toHaveCount(1);
  for (const i of [1, 2]) await expect(card).toContainText(vehicleName(i));
  await card.getByLabel("Listo · Más opciones de " + routeName).click();
  await expect(card.getByRole("link", { name: "Editar servicio" })).toHaveAttribute("href", "/admin/escolares/" + schoolId + "/editar");
  await page.keyboard.press("Escape");
  const group = page.getByRole("navigation", { name: "Agrupar" });
  await group.getByText("Por chofer").click();
  for (const i of [1, 2]) {
    const assigned = page.getByRole("group", { name: driverName(i) });
    await expect(assigned).toContainText(vehicleName(i));
    await expect(assigned).not.toContainText(vehicleName(3 - i));
  }
  await page.getByRole("navigation", { name: "Vista", exact: true }).getByText("Mes").click();
  const calendar = page.getByRole("region", { name: /Mes por chofer/ });
  await expect(calendar.getByRole("link", { name: new RegExp(routeName) })).toHaveCount(2);
  await calendar.getByRole("link", { name: new RegExp(routeName) }).first().click();
  const detail = page.getByRole("dialog", { name: routeName });
  for (const i of [1, 2]) {
    await expect(detail).toContainText(vehicleName(i));
    await expect(detail).toContainText(driverName(i));
  }
  await detail.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByText("1 servicio", { exact: true })).toBeVisible();
  await group.getByText("Por día").click();
  await expect(page.locator(`.monthly-calendar [data-date="${day}"]`)).toHaveAttribute("aria-label", /1 servicio\./);
  const driver = run.extraUnits[0].driver!;
  await page.goto(`/admin/choferes/${driver.id}/actividad?dia=${day}&tipo=CONCESION`);
  await expect(page.getByRole("row").filter({ hasText: routeName }).filter({ hasText: vehicleName(2) })).toHaveCount(1);
});

test("Concesiones conserva mes, tipo y chofer al asignar y muestra los choques entre tipos", async ({ page }) => {
  const date = "2033-09-12";
  const vehicle = await db.vehicle.findFirstOrThrow({ where: { name: vehicleName(1) } });
  const driver = await db.user.findUniqueOrThrow({ where: { email: "1" + email } });
  const common = { serviceDate: new Date(date), shift: "07:15", vehicleId: vehicle.id, driverId: driver.id };
  const search = "Septiembre-" + token;
  const school = search + " Escuela";
  const staff = search + " Personal";
  const pending = search + " Jardín";
  const otherDate = search + " Colegio";
  await db.schoolRun.createMany({ data: [
    { ...common, kind: "escuela", routeName: school },
    { ...common, serviceDate: new Date("2033-08-03"), kind: "escuela", routeName: otherDate },
    { ...common, kind: "personal-aeropuerto", routeName: staff },
    { serviceDate: new Date(date), shift: "16:00", kind: "escuela", routeName: pending }
  ] });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.setViewportSize({ width: 390, height: 844 });
    const base = "/admin/escolares";
    await page.goto(base + "/mes?mes=2033-09&tipo=escuela&agrupar=chofer&q=" + search);
    const month = page.getByRole("region", { name: /Mes por chofer/ });
    await expect(month.getByRole("link", { name: new RegExp(staff) })).toHaveCount(0);
    await month.getByRole("link", { name: new RegExp(pending) }).click();
    const modal = page.getByRole("dialog", { name: pending });
    await modal.getByRole("button", { name: /Sin nave asignada/ }).click();
    await expect(modal.getByRole("searchbox", { name: /^Nave para/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await month.getByRole("button", { name: "Sin nave asignada · " + pending }).click();
    await selectPair(modal, 2);
    await modal.getByRole("button", { name: "Confirmar nave y chofer" }).click();
    await modal.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(modal).toHaveCount(0);
    await expect(page).toHaveURL(/mes=2033-09&tipo=escuela&agrupar=chofer&q=.*&aviso=/);
    await expect(month.getByRole("row").filter({ hasText: driverName(2) })).toContainText(pending);
    await page.getByRole("navigation", { name: "Filtrar por estado" }).getByText("Choques").click();
    await expect(page.getByText("1 servicio", { exact: true })).toBeVisible();
    await month.getByRole("link", { name: new RegExp(school) }).click();
    const detail = page.getByRole("dialog", { name: school });
    await expect(detail).toContainText("Choque de horario");
    await expect(detail).toContainText(staff);
    await page.keyboard.press("Escape");
    await month.getByRole("link", { name: /Ver el día completo, .*12 de septiembre/ }).click();
    const list = page.getByRole("region", { name: "Listado de Concesiones" });
    await expect(list.locator("[data-service]")).toHaveCount(1);
    await expect(list.locator('[data-status="choque"][data-service]')).toContainText(staff);
    await expect(list.getByRole("link", { name: "Por chofer" })).toHaveAttribute("aria-current", "page");
    await list.getByRole("link", { name: "Ver todas las fechas" }).click();
    await list.getByRole("link", { name: /Choques/ }).click();
    await expect(list.locator("[data-service]")).toHaveCount(3);
    await list.getByRole("link", { name: "Personal aeropuerto" }).click();
    await expect(list.locator("[data-service]")).toHaveCount(1);
    await expect(list.locator("[data-service]")).toContainText(staff);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await db.schoolRun.deleteMany({ where: { routeName: { in: [school, staff, pending, otherDate] } } });
  }
});
