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
const multiDayClient = `Cruce de mes ${token}`;
const nombres = Array.from({ length: 24 }, (_, i) => `Servicio ${token} ${i + 1}`);

test.beforeAll(async () => {
  const serviceDate = new Date(fecha);
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(token, 4), isActive: true, role: "ADMIN" } });
  await db.schoolRun.createMany({ data: nombres.map(routeName => ({ routeName, serviceDate, shift: "Tarde" })) });
  await db.specialTrip.createMany({ data: nombres.map((client, index) => ({
    startMinutes: index === 12 ? 7 * 60 + 15 : null,
    client, serviceDate, legs: [], destinationSearch: "Terminal", payments: [], status: "PENDING", billingMode: "UNKNOWN", currency: "ARS"
  })) });
  await db.specialTrip.create({ data: {
    client: multiDayClient, serviceDate: new Date("2040-09-30"), endDate: new Date("2040-10-02"),
    legs: [], destinationSearch: "Terminal", payments: [], status: "PENDING", billingMode: "UNKNOWN", currency: "ARS"
  } });
  const driver = await db.user.create({ data: { email: driverEmail, name: "Chofer del club", role: "DRIVER", isActive: true } });
  const vehicle = await db.vehicle.create({ data: { name: vehicleName } });
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client: nombres[0] } });
  await db.specialTripAssignment.create({ data: {
    tripId: trip.id, vehicleId: vehicle.id, driverId: driver.id,
    startsAt: new Date(fecha + "T12:00Z"), endsAt: new Date(fecha + "T14:00Z")
  } });
});

test.afterAll(async () => {
  await db.schoolRun.deleteMany({ where: { routeName: { in: nombres } } });
  await db.specialTrip.deleteMany({ where: { client: { in: [...nombres, multiDayClient] } } });
  await db.vehicle.deleteMany({ where: { name: vehicleName } });
  await db.user.deleteMany({ where: { email: { in: [email, driverEmail] } } });
  await db.$disconnect();
});

for (const [modulo, region, fila] of [
  ["escolares", "Servicios del día", ".cd-servicio"],
  ["viajes-especiales", "Viajes del día", "tbody tr"]
]) {
  test(`${modulo} permite abrir el detalle del día completo al tocar la fecha`, async ({ page }) => {
    test.setTimeout(120_000);
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/admin/${modulo}/semana?semana=${fecha}`);
      const dia = page.locator(`article[data-date="${fecha}"]`);
      const links = dia.getByRole("link").filter({ hasText: token });
      if (modulo === "viajes-especiales") {
        await expect(links).toHaveCount(24);
        await expect(links.first()).toContainText("07:15");
        await expect(links.filter({ hasText: "09:00" })).toHaveCount(1);
        await expect(links.filter({ hasText: "Sin horario" })).toHaveCount(22);
      } else {
        await expect(links).toHaveCount(3);
        await expect(dia.getByRole("link", { name: /\+21 más/ })).toBeVisible();
        expect((await dia.boundingBox())!.height).toBeLessThan(350);
      }
      await expect(dia).toContainText(/24 (servicios|viajes)/);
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
    if (modulo === "viajes-especiales") {
      await expect(page.locator("article[data-date]")).toHaveCount(2);
      await expect(page.locator('article[data-date="2040-09-11"]')).toHaveCount(0);
      await page.goto("/admin/viajes-especiales/dia?fecha=2040-09-11");
    } else {
      await page.locator('.weekly-calendar-day[data-date="2040-09-11"]').getByRole("link", { name: /Ver el día completo/ }).click();
    }
    await expect(page.getByText(/No hay (servicios de Concesiones|viajes especiales) para este día/)).toBeVisible();
  });
}

test("el enlace semanal guardado abre el listado completo, sin días vacíos ni viajes repetidos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.goto(`/admin/viajes-especiales/semana?semana=2040-09-17&q=${token}`);
  await expect(page).toHaveURL(/viajes-especiales\?/);
  const list = page.getByRole("region", { name: "Listado de viajes especiales" });
  await expect(list.getByRole("article")).toHaveCount(2);
  await expect(list.locator("[data-trip]")).toHaveCount(25);
  await expect(list.getByRole("link", { name: new RegExp(multiDayClient) })).toHaveCount(1);
  await expect(list.locator('article[data-date="2040-09-30"]')).toContainText("3 días");
  expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await list.getByLabel("Cliente, destino o contacto").fill("sin resultados " + token);
  await list.getByRole("button", { name: "Filtrar" }).click();
  await expect(list.getByText("Sin viajes para esta vista.")).toBeVisible();
  await list.getByRole("link", { name: "Limpiar", exact: true }).click();
  await expect(list.getByRole("article")).toHaveCount(2);
});

for (const byDriver of [false, true]) {
  test(`Sin nave asignada abre el selector y guarda en el listado por ${byDriver ? "chofer" : "día"}`, async ({ page }) => {
    const first = "2040-11-05", last = "2040-11-06";
    const client = `Club ${token}`;
    const vehicle = await db.vehicle.findFirstOrThrow({ where: { name: vehicleName } });
    const driver = await db.user.findUniqueOrThrow({ where: { email: driverEmail } });
    const trip = await db.specialTrip.create({ data: {
      client, serviceDate: new Date(first), endDate: new Date(last), status: "CONFIRMED", startMinutes: 7 * 60 + 15,
      legs: [], destinationSearch: "Terminal", payments: [], billingMode: "UNKNOWN", currency: "ARS",
      assignments: byDriver ? { create: {
        vehicleId: vehicle.id, driverId: driver.id, startsAt: new Date(first + "T12:00Z"), endsAt: new Date(first + "T14:00Z")
      } } : undefined
    } });
    try {
      expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
      const path = `/admin/viajes-especiales?q=${token}&estado=CONFIRMED${byDriver ? "&agrupar=chofer" : ""}`;
      await page.setViewportSize({ width: byDriver ? 1280 : 390, height: 844 });
      await page.goto(path);
      const day = byDriver ? page.getByRole("group", { name: "Sin chofer" }) : page.locator(`article[data-date="${first}"]`);
      const trigger = day.getByRole("button", { name: `Sin nave asignada · ${client}` });
      const dialog = page.getByRole("dialog", { name: client });
      await trigger.click();
      await expect(dialog.getByRole("searchbox", { name: /^Nave para/ })).toBeVisible();
      await expect(dialog.getByRole("searchbox", { name: /^Chofer para/ })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(path);
      await trigger.press("Enter");
      await dialog.getByRole("radio", { name: new RegExp(vehicleName) }).check();
      await dialog.getByRole("radio", { name: /Chofer del club/ }).check();
      await dialog.getByRole("button", { name: "Guardar asignación" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("status").filter({ hasText: "Nave sumada al viaje." })).toBeVisible();
      await expect(page).toHaveURL(path + "&notice=Nave+sumada+al+viaje.");
      await expect(page.getByRole("button", { name: /Sin nave asignada/ })).toHaveCount(0);
      const trips = byDriver ? page.getByRole("group", { name: "Chofer del club" }) : day;
      await expect(trips).toContainText(vehicleName);
      const units = await db.specialTripAssignment.findMany({ where: { tripId: trip.id }, orderBy: { startsAt: "asc" } });
      expect(units).toHaveLength(byDriver ? 2 : 1);
      expect(units.at(-1)).toMatchObject({
        vehicleId: vehicle.id, driverId: driver.id,
        startsAt: new Date(byDriver ? last + "T11:00Z" : first + "T10:15Z"), endsAt: new Date(last + "T21:00Z")
      });
      await trips.getByRole("link", { name: new RegExp(client) }).first().click();
      await expect(page).toHaveURL(`/admin/viajes-especiales/${trip.id}`);
    } finally {
      await db.specialTrip.delete({ where: { id: trip.id } });
    }
  });
}

test("Por chofer conserva los filtros y usa las mismas tarjetas, sin limitar los viajes del día", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.goto(`/admin/viajes-especiales/semana?semana=${fecha}&q=${token}&estado=PENDING&vista=chofer`);
  const switcher = page.getByRole("navigation", { name: "Agrupar" });
  await expect(switcher.getByText("Por chofer")).toHaveAttribute("aria-current", "page");
  const assigned = page.getByRole("group", { name: "Chofer del club" });
  const pending = page.getByRole("group", { name: "Sin chofer" });
  await expect(pending.locator(":scope > summary")).toContainText("24 viajes");
  await expect(pending.locator(`article[data-date="${fecha}"] [data-trip]`)).toHaveCount(23);
  await expect(assigned.locator("[data-trip]")).toHaveCount(1);
  await expect(assigned).toContainText(nombres[0]);
  await expect(assigned).toContainText("09:00");
  await expect(assigned).toContainText(vehicleName);
  await expect(assigned.getByRole("button", { name: /^Pendiente/ })).toBeVisible();
  await expect(assigned.getByLabel(`Más opciones de ${nombres[0]}`, { exact: true })).toBeVisible();
  await pending.locator(":scope > summary").click();
  await expect(pending.getByRole("article")).toHaveCount(0);
  await expect(assigned.getByRole("article")).toBeVisible();
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(switcher.getByText("Por chofer")).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Cliente, destino o contacto")).toHaveValue(token);
  await expect(page.getByRole("combobox", { name: /^Estado/ })).toHaveValue("PENDING");
  await switcher.getByText("Por día").click();
  await expect(switcher.getByText("Por día")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(`article[data-date="${fecha}"] [data-trip]`)).toHaveCount(24);
  await expect(page).toHaveURL(/estado=PENDING/);
  await expect(page).not.toHaveURL(/\/semana|agrupar=chofer/);
});

for (const modulo of ["escolares", "viajes-especiales"]) {
  test(`${modulo} abre el mes, conserva los filtros y permite entrar al día desde el celular`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    const escolares = modulo === "escolares";
    const filtro = escolares ? "tipo=escuela" : `q=${token}&estado=PENDING`;
    await page.goto(`/admin/${modulo}/semana?semana=${fecha}&${filtro}`);
    const vistas = page.getByRole("navigation", { name: "Vista", exact: true });
    await vistas.getByRole("link", { name: "Mes", exact: true }).click();
    await expect(vistas.getByRole("link", { name: "Mes", exact: true })).toHaveAttribute("aria-current", "page");
    const mes = page.locator(".monthly-calendar");
    await expect(mes.getByRole("link")).toHaveCount(30);
    expect(await mes.evaluate(el => el.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
    await page.getByRole("link", { name: "Mes siguiente" }).click();
    await expect(page).toHaveURL(new RegExp(filtro));
    await expect(mes.getByRole("link")).toHaveCount(31);
    if (!escolares) {
      await expect(mes.getByRole("link", { name: /, 1 de octubre.*1 viaje/ })).toContainText(multiDayClient);
      await expect(mes.getByRole("link", { name: /2 de octubre.*1 viaje/ })).toContainText(multiDayClient);
      await expect(mes.getByRole("link", { name: /, 3 de octubre.*0 viajes/ })).toHaveCount(1);
    }
    await page.getByRole("link", { name: "Mes anterior" }).click();
    const busy = mes.getByRole("link", { name: /10 de septiembre.*24 (servicios|viajes)/ });
    await busy.click();
    await expect(page).toHaveURL(new RegExp(fecha + ".*#listado-del-dia$"));
    await expect(page.getByRole("region", { name: escolares ? "Servicios del día" : "Viajes del día" })
      .locator(escolares ? ".cd-servicio" : "tbody tr")).toHaveCount(24);
  });
}

test("Viajes especiales muestra la agrupación junto a las vistas y permite recorrer el mes por chofer", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  const base = "/admin/viajes-especiales";
  const vistas = page.getByRole("navigation", { name: "Vista", exact: true });
  const agrupar = page.getByRole("navigation", { name: "Agrupar" });
  for (const url of [base + "?modo=listado", base + "/dia?fecha=" + fecha, base + "/semana?semana=" + fecha,
    base + "/mes?mes=2040-09&fecha=" + fecha + "&q=" + token]) {
    await page.goto(url);
    await expect(vistas.getByRole("link")).toHaveText(["Listado", "Mes"]);
    if (url.includes("/dia?")) continue;
    await expect(vistas.locator("+ nav")).toHaveAttribute("aria-label", "Agrupar");
    await expect(agrupar.getByText("Por día")).toBeVisible();
    await expect(agrupar.getByText("Por chofer")).toBeVisible();
    await expect(page.getByRole("link", { name: "Importar" })).toHaveCount(0);
  }
  await agrupar.getByText("Por chofer").click();
  await expect(vistas.getByText("Mes", { exact: true })).toHaveAttribute("aria-current", "page");
  await expect(agrupar.getByText("Por chofer")).toHaveAttribute("aria-current", "page");
  const tabla = page.getByRole("region", { name: /Mes por chofer/ });
  await expect(tabla.getByRole("columnheader")).toHaveCount(31);
  await expect(tabla.getByRole("row").filter({ hasText: "Chofer del club" })).toContainText(nombres[0]);
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(tabla.getByRole("columnheader")).toHaveCount(32);
  await expect(tabla.getByRole("link", { name: new RegExp(multiDayClient) })).toHaveCount(2);
  await expect(page.getByRole("searchbox")).toHaveValue(token);
  await vistas.getByText("Listado", { exact: true }).click();
  await expect(vistas.getByText("Listado")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-trip]")).toHaveCount(25);
  await expect(page).not.toHaveURL(/mes=2040-10/);
  await expect(agrupar.getByText("Por chofer")).toHaveAttribute("aria-current", "page");
  await page.goto(base + "/importar");
  await expect(page.getByRole("heading", { name: "Historial de viajes especiales" })).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
});
