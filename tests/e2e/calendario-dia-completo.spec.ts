import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base de prueba local.");
}
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID();
const email = `calendario-${token}@example.test`;
const driverEmail = `chofer-${email}`;
const vehicleName = `Combi ${token}`;
const fecha = "2040-09-10";
const nombres = Array.from({ length: 24 }, (_, i) => `Servicio ${token} ${i + 1}`);

test.beforeAll(async () => {
  const serviceDate = new Date(fecha);
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(token, 4), isActive: true, role: "ADMIN" } });
  await db.schoolRun.createMany({ data: nombres.map(routeName => ({ routeName, serviceDate, shift: "Tarde" })) });
  await db.specialTrip.createMany({ data: nombres.map(client => ({
    client, serviceDate, legs: [], destinationSearch: "Terminal", payments: [], status: "PENDING", billingMode: "UNKNOWN", currency: "ARS"
  })) });
  const driver = await db.user.create({ data: { email: driverEmail, name: "Chofer del club", role: "DRIVER" } });
  const vehicle = await db.vehicle.create({ data: { name: vehicleName } });
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client: nombres[0] } });
  await db.specialTripAssignment.create({ data: {
    tripId: trip.id, vehicleId: vehicle.id, driverId: driver.id,
    startsAt: new Date(fecha + "T12:00Z"), endsAt: new Date(fecha + "T14:00Z")
  } });
});

test.afterAll(async () => {
  await db.schoolRun.deleteMany({ where: { routeName: { in: nombres } } });
  await db.specialTrip.deleteMany({ where: { client: { in: nombres } } });
  await db.vehicle.deleteMany({ where: { name: vehicleName } });
  await db.user.deleteMany({ where: { email: { in: [email, driverEmail] } } });
  await db.$disconnect();
});

for (const [modulo, region, fila] of [
  ["escolares", "Servicios del día", ".cd-servicio"],
  ["viajes-especiales", "Viajes del día", "tbody tr"]
]) {
  test(`${modulo} muestra tres servicios en la semana y el día completo al tocar la fecha`, async ({ page }) => {
    test.setTimeout(120_000);
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/admin/${modulo}/semana?semana=${fecha}`);
      const dia = page.locator(`.weekly-calendar-day[data-date="${fecha}"]`);
      await expect(dia.locator(".weekly-calendar-card")).toHaveCount(3);
      await expect(dia.locator(".weekly-calendar-count")).toContainText("24");
      await expect(dia.getByRole("link", { name: /\+21 más/ })).toBeVisible();
      expect((await dia.boundingBox())!.height).toBeLessThan(350);
      await dia.getByRole("link", { name: /Ver el día completo/ }).click();
      await expect(page).toHaveURL(new RegExp(fecha + "#listado-del-dia$"));
      const lista = page.getByRole("region", { name: region, exact: true });
      const filas = lista.locator(fila).filter({ hasText: token });
      await expect(filas).toHaveCount(nombres.length);
      expect(await lista.evaluate(el => el.clientHeight <= window.innerHeight && el.scrollHeight > el.clientHeight)).toBe(true);
      await filas.last().scrollIntoViewIfNeeded();
      await expect(filas.last()).toBeInViewport();
    }
    await page.goto(`/admin/${modulo}/semana?semana=${fecha}`);
    await page.locator('.weekly-calendar-day[data-date="2040-09-11"]').getByRole("link", { name: /Ver el día completo/ }).click();
    await expect(page.getByText(/No hay (servicios de Concesiones|viajes especiales) para este día/)).toBeVisible();
  });
}

test("Viajes especiales conserva semana y filtros al alternar Por día y Por chofer", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.goto(`/admin/viajes-especiales/semana?semana=2040-09-03&q=${token}&estado=PENDING`);
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  const switcher = page.getByRole("navigation", { name: "Agrupar" });
  await expect(switcher.getByText("Por chofer")).toHaveAttribute("href", new RegExp(fecha));
  await switcher.getByText("Por chofer").click();
  const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Sin chofer/ }) });
  await expect(row.getByRole("rowheader")).toContainText("23 viajes");
  const assigned = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Chofer del club/ }) });
  await expect(assigned.getByRole("link")).toContainText(nombres[0]);
  await expect(assigned.getByRole("link")).toContainText("09:00 · " + vehicleName);
  await expect(row.locator(".cn-chofer-servicio")).toHaveCount(3);
  await expect(row.getByText("Ver el día completo")).toHaveAttribute("href", `/admin/viajes-especiales/dia?fecha=${fecha}#listado-del-dia`);
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(switcher.getByText("Por chofer")).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Semana siguiente" }).click();
  await expect(page.getByText("No hay viajes especiales esta semana.")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue(token);
  await expect(page.getByRole("combobox", { name: /^Estado/ })).toHaveValue("PENDING");
  await switcher.getByText("Por día").click();
  await expect(switcher.getByText("Por día")).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/semana=2040-09-17/);
});
