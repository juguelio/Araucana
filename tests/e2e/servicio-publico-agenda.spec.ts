import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Cookie } from "@playwright/test";
import bcrypt from "bcryptjs";
import { sumarDias } from "../../src/lib/school-runs/week";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Estas pruebas requieren una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID().slice(0, 8);
const base = "/admin/servicio-publico";
const date = "2040-09-10";
const emails = ["admin", "secretaria", "primero", "segundo"].map(name => name + token + "@example.test");
const route = "San Martín de los Andes → Villa Traful";
const vehicle = (i: number) => "Combi " + i + " " + token;
const driver = (i: number) => (i === 1 ? "José" : "Mónica") + " " + token;
const sid = (name: string) => token + "-" + name;
const routes = ["sma", "traful", "inactiva", "airport", "otra"].map(sid);
let cookies: Cookie[];

test.beforeAll(async ({ request }) => {
  const passwordHash = await bcrypt.hash(token, 4);
  const users = await Promise.all(["ADMIN", "SECRETARY", "DRIVER", "DRIVER"].map((role, i) =>
    db.user.create({ data: { role, passwordHash, isActive: true, email: emails[i], name: i > 1 ? driver(i - 1) : role } })));
  const cars = await Promise.all([1, 2].map(i => db.vehicle.create({ data: {
    name: vehicle(i), internalNumber: token + i, seats: { create: [1, 2, 3].map(n => ({ number: String(n), row: n, column: 1 })) }
  } })));
  await db.travelRoute.createMany({ data: routes.map((id, i) => ({
    id, slug: id, from: i === 1 ? "Villa Traful" : i === 4 ? "Otro lugar" : "San Martín de los Andes",
    to: i === 1 ? "San Martín de los Andes" : "Villa Traful", bookingMode: i === 3 ? "AIRPORT" : "SEATED",
    isActive: i !== 2, via: "Ruta 40", durationMin: 100, priceCents: 1500000, category: "Regular", description: "", stops: []
  })) });
  const timing = (day: string, hour: string) => {
    const departureAt = new Date(day + "T" + hour + ":00-03:00");
    return { departureAt, arrivalAt: new Date(+departureAt + 6000000) };
  };
  const crew = { vehicleId: cars[0].id, driverId: users[2].id };
  await db.schedule.createMany({ data: [
    { id: sid("ida"), routeId: routes[0], ...timing(date, "07:25"), ...crew },
    { id: sid("vuelta"), routeId: routes[1], ...timing(date, "12:30"), ...crew, status: "CLOSED" },
    { id: sid("segunda"), routeId: routes[0], ...timing(date, "16:20"), ...crew },
    { id: sid("pendiente"), routeId: routes[0], ...timing("2040-09-12", "08:10") },
    { id: sid("ayer"), routeId: routes[0], ...timing("2020-12-31", "23:45"), ...crew },
    ...routes.slice(2).map((routeId, i) => ({ id: sid("oculta" + i), routeId, ...timing(date, "14:00") }))
  ] });
  await db.scheduleUnit.create({ data: { scheduleId: sid("ida"), vehicleId: cars[1].id, driverId: users[3].id } });
  await db.reservation.create({ data: { code: token, shortCode: token, totalCents: 3000000, passengerCount: 2, status: "CONFIRMED",
    schedule: { connect: { id: sid("ida") } },
    passenger: { create: { id: token, firstName: "Rosa", lastName: "Prueba", email: emails[0], phone: "", documentType: "DNI", documentId: token } }
  } });
  expect((await request.post("/api/v1/auth/login", { data: { email: emails[0], password: token } })).status()).toBe(200);
  cookies = (await request.storageState()).cookies;
});

test.beforeEach(async ({ context }) => { await context.addCookies(cookies); });

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { code: token } });
  await db.passenger.deleteMany({ where: { id: token } });
  await db.travelRoute.deleteMany({ where: { id: { in: routes } } });
  await db.vehicle.deleteMany({ where: { name: { in: [vehicle(1), vehicle(2)] } } });
  await db.auditLog.deleteMany({ where: { actorEmail: emails[0] } });
  await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
});

test("Boletería muestra el listado completo, filtra por terminal y conserva el historial por chofer", async ({ page }) => {
  await page.goto(base);
  const list = page.getByRole("region", { name: "Listado de Servicio público" });
  const views = list.getByRole("navigation", { name: "Vista", exact: true });
  await expect(views.getByRole("link")).toHaveText(["Listado", "Mes"]);
  await expect(views.getByText("Listado")).toHaveAttribute("aria-current", "page");
  await expect(list.locator("article")).toHaveCount(3);
  expect(await list.locator("article").evaluateAll(days => days.map(day => day.dataset.date)))
    .toEqual([date, "2040-09-12", "2020-12-31"]);
  await expect(list.locator("[data-schedule]")).toHaveCount(5);
  await expect(list).toContainText("2 pasajeros · 7 lugares a la venta");
  await expect(list.locator('[data-date="' + date + '"]')).toContainText(/07:25.*12:30.*16:20/);
  await expect(list.locator('[data-schedule="' + sid("ida") + '"]')).toContainText("2 de 6 ocupados");
  await expect(list.locator('[data-schedule="' + sid("vuelta") + '"]')).toContainText("Venta cerrada");
  await list.getByRole("navigation", { name: "Terminal" }).getByText("SMA").click();
  await expect(list.locator("[data-schedule]")).toHaveCount(4);
  await list.getByText("Por chofer", { exact: true }).click();
  await expect(list.getByRole("group", { name: driver(2) })).toContainText(vehicle(2));
  await expect(list.getByRole("group", { name: driver(2) })).not.toContainText(vehicle(1));
  const days = list.getByRole("group", { name: driver(1) }).locator("article");
  await expect(days.first()).toHaveAttribute("data-date", date);
  await expect(days.last()).toHaveAttribute("data-date", "2020-12-31");
  await expect(list.getByText("4 salidas", { exact: true }).first()).toBeVisible();
  await list.getByText("Pasados", { exact: true }).click();
  await expect(page).toHaveURL(/vista=pasados&terminal=sma&agrupar=chofer/);
  await expect(list.locator("[data-schedule]")).toHaveCount(1);
  await expect(list.locator('[data-date="2020-12-31"]')).toContainText("23:45");
  await expect(list).toContainText("0 lugares a la venta");
  await expect(list.locator("[data-reservation-plus]")).toHaveCount(0);
  await list.getByText("Próximos", { exact: true }).click();
  await expect(list.locator('[data-date="2020-12-31"]')).toHaveCount(0);
  await list.getByLabel("Filtros", { exact: true }).click();
  await list.getByRole("searchbox").fill("Monica " + token);
  await list.getByRole("button", { name: "Filtrar" }).click();
  await expect(list.locator("[data-schedule]")).toHaveCount(2);
  await expect(list.getByRole("group", { name: driver(2) })).toContainText("07:25");
});

test("la última salida de hoy en hora argentina va antes que las próximas y el historial", async ({ page }) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(new Date());
  const dates = [today, sumarDias(today, 1), sumarDias(today, 4), sumarDias(today, -1), sumarDias(today, -2)];
  const data = dates.map((day, i) => {
    const departureAt = new Date(day + "T23:50:00-03:00");
    return { id: sid("orden" + i), routeId: routes[0], status: "DOCUMENTATION", departureAt, arrivalAt: new Date(+departureAt + 3600000) };
  });
  await db.schedule.createMany({ data });
  try {
    for (const group of ["dia", "chofer"]) {
      await page.goto(base + "?estado=DOCUMENTATION&agrupar=" + group);
      const visible = await page.locator("article[data-date]").evaluateAll(days => days.map(d => d.getAttribute("data-date")));
      expect(visible).toEqual(dates);
    }
  } finally {
    await db.schedule.deleteMany({ where: { id: { in: data.map(d => d.id) } } });
  }
});

test("el estado, la terminal y la agrupación se conservan al navegar entre meses", async ({ page }) => {
  await page.goto(base + "/mes?mes=2040-09&terminal=sma&agrupar=chofer");
  const states = page.getByRole("navigation", { name: "Filtrar por estado" });
  await states.getByRole("link", { name: /Programadas/ }).click();
  await expect(page).toHaveURL(/estado=OPEN/);
  await page.getByRole("link", { name: "Mes anterior" }).click();
  await expect(page).toHaveURL(/mes=2040-08&terminal=sma&agrupar=chofer&estado=OPEN/);
  await expect(page.getByText("No hay salidas con esos filtros.")).toBeVisible();
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(page.getByRole("region", { name: /Mes por chofer/ })).toContainText(driver(1));
  await states.getByRole("link", { name: /Programadas/ }).click();
  await expect(page).not.toHaveURL(/estado=/);
  await expect(page.getByRole("navigation", { name: "Terminal" }).getByText("SMA")).toHaveAttribute("aria-current", "page");
});

test("los eventos abren la ficha completa y el número del día abre el listado con sus filtros", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.goto(base + "/semana?semana=" + date + "&terminal=sma");
  await expect(page).toHaveURL(/servicio-publico\?referencia=2040-09-10&terminal=sma/);
  await page.getByRole("navigation", { name: "Vista", exact: true }).getByText("Mes").click();
  await expect(page).toHaveURL(/terminal=sma&mes=2040-09/);
  const cell = page.locator('.monthly-calendar [data-date="' + date + '"]');
  await cell.getByRole("link", { name: /07:25/ }).click();
  const dialog = page.getByRole("dialog", { name: route });
  await expect(dialog.getByRole("link", { name: "Editar salida" })).toHaveAttribute("href", "/admin/rutas/" + routes[0] + "/salidas/" + sid("ida") + "/editar");
  for (const text of [driver(1), driver(2), vehicle(1), vehicle(2), "2 de 6", "4", "Disponible"]) await expect(dialog).toContainText(text);
  await dialog.getByText(/Reservas de la salida/).click();
  await expect(dialog.getByText(/Rosa Prueba/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await cell.getByRole("link", { name: /Ver el día completo/ }).click();
  await expect(page).toHaveURL(/fecha=2040-09-10&terminal=sma#listado-del-dia/);
  await expect(page.locator("[data-schedule]")).toHaveCount(2);
  await page.locator('[data-schedule="' + sid("ida") + '"]').getByLabel(/Más opciones/).click();
  await page.getByRole("link", { name: "Editar salida" }).click();
  await expect(page.getByRole("button", { name: "Guardar cambios" }).first()).toBeVisible();
});

test("el celular abre la salida del chofer con toda la flota y vende el horario elegido", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/mes?mes=2040-09&terminal=sma");
  await page.getByRole("navigation", { name: "Agrupar" }).getByText("Por chofer").click();
  const month = page.getByRole("region", { name: /Mes por chofer/ });
  await expect(month.getByRole("link", { name: /07:25/ })).toHaveCount(2);
  await month.getByRole("link", { name: /07:25/ }).last().click();
  const dialog = page.getByRole("dialog", { name: route });
  await expect(dialog).toContainText(driver(1));
  await expect(dialog).toContainText(driver(2));
  await expect(dialog.getByRole("link", { name: "Vender pasaje" })).toHaveText("+");
  await dialog.getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("navigation", { name: "Agrupar" }).getByText("Por día").click();
  await page.getByRole("region", { name: "Agenda del mes" }).getByRole("link", { name: /16:20/ }).click();
  const plus = dialog.getByRole("link", { name: "Vender pasaje" });
  await expect(plus).toHaveText("+");
  const passengers = (await dialog.getByText("0 pasajeros", { exact: true }).boundingBox())!;
  const button = (await plus.boundingBox())!;
  expect(button.x).toBeGreaterThanOrEqual(passengers.x + passengers.width);
  expect(button.y + button.height / 2).toBeCloseTo(passengers.y + passengers.height / 2, 0);
  await plus.click();
  await expect(page).toHaveURL(/reservas\/nueva\?servicio=regular/);
  await expect(page.locator('input[name="scheduleId"]')).toHaveValue(sid("segunda"));
  await page.goBack();
  await expect(page.getByRole("region", { name: "Agenda del mes" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("al asignar la nave se vuelve al mismo mes y se respeta la terminal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + "/mes?mes=2040-09&terminal=sma");
  await page.locator(".monthly-calendar").getByRole("link", { name: /08:10/ }).click();
  const dialog = page.getByRole("dialog", { name: route });
  await expect(dialog.getByRole("link", { name: "Vender pasaje" })).toHaveCount(0);
  await dialog.getByRole("button", { name: /Sin nave asignada/ }).click();
  await dialog.getByRole("radio", { name: new RegExp(vehicle(1)) }).check();
  await dialog.getByRole("radio", { name: new RegExp(driver(1)) }).check();
  await dialog.getByRole("button", { name: "Guardar asignación" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/servicio-publico\/mes\?mes=2040-09&terminal=sma&ok=/);
  await page.locator(".monthly-calendar").getByRole("link", { name: /08:10/ }).click();
  await expect(dialog).toContainText(driver(1));
  await expect(dialog).toContainText(vehicle(1));
});

test("secretaría puede vender y ver la planilla sin opciones de edición ni asignación", async ({ page, context }) => {
  await context.clearCookies();
  expect((await page.request.post("/api/v1/auth/login", { data: { email: emails[1], password: token } })).status()).toBe(200);
  await page.goto(base + "?vista=dia&fecha=" + date);
  await expect(page.getByRole("navigation", { name: "Servicio público" }).getByText("Rutas")).toHaveCount(0);
  const list = page.getByRole("region", { name: "Salidas del día" });
  await expect(list.locator("[data-schedule]")).toHaveCount(3);
  await list.locator('[data-schedule="' + sid("ida") + '"]').getByRole("link", { name: /^07:25/ }).click();
  const dialog = page.getByRole("dialog", { name: route });
  await expect(dialog.getByRole("link", { name: "Vender pasaje" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Hoja del chofer" })).toHaveAttribute("href", /\/planilla$/);
  await expect(dialog.getByRole("link", { name: /Editar|Ver ruta/ })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /nave y chofer/ })).toHaveCount(0);
  for (const id of [sid("oculta0"), sid("oculta1"), sid("oculta2")]) {
    expect((await page.request.get(base + "/" + id + "/detalle")).status()).toBe(404);
  }
});


test("el + del listado abre la venta con la salida elegida", async ({ page }) => {
  await page.goto(base + "?fecha=" + date);
  const row = page.locator('[data-schedule="' + sid("segunda") + '"]');
  const plus = row.getByRole("link", { name: /Vender pasaje.*16:20/ });
  await expect(plus).toHaveText("+");
  await plus.click();
  await expect(page.locator('input[name="scheduleId"]')).toHaveValue(sid("segunda"));
});
