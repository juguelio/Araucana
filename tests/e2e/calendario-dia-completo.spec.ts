import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Cookie } from "@playwright/test";
import bcrypt from "bcryptjs";
import { sumarDias } from "../../src/lib/school-runs/week";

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
let cookies: Cookie[];

test.beforeAll(async ({ request }) => {
  const serviceDate = new Date(fecha);
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(token, 4), isActive: true, role: "ADMIN" } });
  // Una sola sesión de prueba para todas las vistas del mismo administrador.
  expect((await request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
  cookies = (await request.storageState()).cookies;
  await db.schoolRun.createMany({ data: nombres.map(routeName => ({
    routeName, serviceDate, shift: "Tarde", companion: "Acompañante de prueba", notes: "Esperar en la puerta norte"
  })) });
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
  await db.specialTrip.update({ where: { id: trip.id }, data: {
    passengers: 23, contactName: "Contacto del club", contactPhone: "+54 9 11 5555 0100", notes: "Llevar equipaje",
    legs: [{ origin: "Terminal", destination: "Villa La Angostura", country: "AR", zone: "America/Argentina/Salta",
      stops: "Lago Hermoso", departure: fecha + "T09:00", arrival: fecha + "T11:00", included: false, description: "Primera salida" }],
    billingMode: "FIXED", totalCents: 15000000,
    payments: [{ date: fecha, amount: "25000", note: "Anticipo del club", method: "Transferencia", kind: "DEPOSIT" }]
  } });
  await db.specialTripAssignment.create({ data: {
    tripId: trip.id, vehicleId: vehicle.id, driverId: driver.id,
    startsAt: new Date(fecha + "T12:00Z"), endsAt: new Date(fecha + "T14:00Z")
  } });
});

test.beforeEach(async ({ context }) => { await context.addCookies(cookies); });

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
        await expect(links).toHaveCount(24);
        await expect(page.getByRole("navigation", { name: "Vista", exact: true }).getByRole("link")).toHaveText(["Listado", "Mes"]);
        await expect(page.getByRole("navigation", { name: "Agrupar" }).getByText("Por día")).toHaveAttribute("aria-current", "page");
        await expect(page.locator(".weekly-calendar-day")).toHaveCount(0);
      }
      await expect(dia).toContainText(/24 (servicios|viajes)/);
      await dia.getByRole("link", { name: /Ver el día completo/ }).click();
      await expect(page).toHaveURL(new RegExp(fecha + "#listado-del-dia$"));
      const lista = page.getByRole("region", { name: region, exact: true });
      const filas = lista.locator(fila).filter({ hasText: token });
      await expect(filas).toHaveCount(nombres.length);
      if (modulo === "viajes-especiales") {
        expect(await lista.evaluate(el => el.clientHeight <= window.innerHeight && el.scrollHeight > el.clientHeight)).toBe(true);
      } else {
        await expect(page.getByRole("link", { name: "Ver todas las fechas" })).toBeVisible();
        expect(await lista.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await filas.last().scrollIntoViewIfNeeded();
      await expect(filas.last()).toBeInViewport();
    }
    await page.goto(`/admin/${modulo}/semana?semana=${fecha}`);
    if (modulo === "viajes-especiales") {
      await expect(page.locator("article[data-date]")).toHaveCount(2);
      await expect(page.locator('article[data-date="2040-09-11"]')).toHaveCount(0);
      await page.goto("/admin/viajes-especiales/dia?fecha=2040-09-11");
    } else {
      await expect(page.locator('article[data-date="2040-09-11"]')).toHaveCount(0);
      await page.getByRole("navigation", { name: "Vista", exact: true }).getByText("Mes").click();
      await page.locator('.monthly-calendar [data-date="2040-09-11"]').click();
    }
    await expect(page.getByText(/No hay (servicios de Concesiones|viajes especiales) para este día/)).toBeVisible();
  });
}

test("el enlace semanal guardado abre el listado completo, sin días vacíos ni viajes repetidos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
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
  test(`${modulo} permite consultar el historial por día y por chofer y volver a los próximos`, async ({ page }) => {
    const group = randomUUID();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(new Date());
    const school = modulo === "escolares";
    const dates = [-3, -2, -1, 0, 1, 8].map(offset => new Date(sumarDias(today, offset)));
    const path = `/admin/${modulo}`;
    const rows = page.locator(school ? "[data-service]" : "[data-trip]");
    const periods = page.getByRole("navigation", { name: "Período del listado" });
    try {
      if (school) {
        await db.schoolRun.createMany({ data: dates.map((serviceDate, i) => ({
          routeName: `${group} ${i}`, serviceDate, shift: "08:15", kind: "otro", review: "Verificar"
        })) });
      } else {
        await db.specialTrip.createMany({ data: dates.map((serviceDate, i) => ({
          client: `${group} ${i}`, serviceDate, destinationSearch: "Centro", legs: [], payments: [],
          billingMode: "UNKNOWN", currency: "ARS", status: ["COMPLETED", "CONFIRMED", "CANCELLED", "PENDING", "PENDING", "PENDING"][i],
          endDate: i === 1 ? new Date(today) : null
        })) });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path + (school ? "?tipo=otro" : "?q=" + group));
      const all = school ? [3, 4, 5, 2, 1, 0] : [1, 3, 4, 5, 2, 0];
      await expect(rows.filter({ hasText: group })).toHaveText(all.map(i => new RegExp(group + " " + i)));
      await expect(page.locator("article[data-date]").first()).toHaveAttribute("data-date", today);
      const past = periods.getByText("Pasados");
      await expect(past).toBeInViewport();
      await past.click();
      await expect(past).toHaveAttribute("aria-current", "page");
      const expected = school ? [2, 1, 0] : [2, 0];
      await expect(rows.filter({ hasText: group })).toHaveText(expected.map(i => new RegExp(group + " " + i)));
      if (school) {
        await page.getByLabel("Filtros", { exact: true }).click();
        await page.getByRole("searchbox").fill(group);
        await page.getByRole("button", { name: "Filtrar", exact: true }).click();
        await expect(page).toHaveURL(/tipo=otro/);
      }
      await page.getByRole("link", { name: "Por chofer", exact: true }).click();
      await expect(page).toHaveURL(/vista=pasados/);
      await expect(rows).toHaveText(expected.map(i => new RegExp(group + " " + i)));
      await page.setViewportSize({ width: 1280, height: 900 });
      await periods.getByText("Hoy").click();
      await expect(rows).toHaveCount(school ? 1 : 2);
      await expect(rows.last()).toContainText(group + " 3");
      await periods.getByText("Próximos").click();
      await expect(rows).toHaveCount(school ? 3 : 4);
      await expect(rows.last()).toContainText(group + " 5");
      await periods.getByRole("link", { name: /^Tod/ }).click();
      await expect(rows).toHaveText(all.map(i => new RegExp(group + " " + i)));
      await expect(page.locator("article[data-date]").first()).toHaveAttribute("data-date", today);
      if (school) {
        await page.goto(path + "?q=" + group + "&filtro=revisar&agrupar=chofer");
        await expect(rows).toHaveText(all.map(i => new RegExp(group + " " + i)));
      }
    } finally {
      if (school) await db.schoolRun.deleteMany({ where: { routeName: { startsWith: group } } });
      else await db.specialTrip.deleteMany({ where: { client: { startsWith: group } } });
    }
  });

  test(`${modulo} abre el mes, conserva los filtros y permite entrar al día desde el celular`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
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
      await expect(mes.getByRole("link", { name: /, 1 de octubre.*1 viaje/ })).toHaveAttribute("aria-description", new RegExp(multiDayClient));
      await expect(mes.getByRole("link", { name: /2 de octubre.*1 viaje/ })).toHaveAttribute("aria-description", new RegExp(multiDayClient));
      await expect(mes.getByRole("link", { name: /, 3 de octubre.*0 viajes/ })).toHaveCount(1);
    }
    await page.getByRole("link", { name: "Mes anterior" }).click();
    const busy = mes.getByRole("link", { name: /10 de septiembre.*24 (servicios|viajes)/ });
    await busy.click();
    await expect(page).toHaveURL(new RegExp(fecha + ".*#listado-del-dia$"));
    await expect(page.getByRole("region", { name: escolares ? "Servicios del día" : "Viajes del día" })
      .locator(escolares ? ".cd-servicio" : "tbody tr")).toHaveCount(24);
  });

  test(`${modulo} abre la ficha del evento, mantiene el mes y permite ir a editar`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const school = modulo === "escolares";
    const url = `/admin/${modulo}/mes?mes=2040-09&q=${token}`;
    await page.goto(url);
    const cell = page.locator(`.monthly-calendar [data-date="${fecha}"]`);
    const event = cell.getByRole("link", { name: new RegExp(nombres[0] + " ·") });
    const href = await event.getAttribute("href");
    await event.click();
    const dialog = page.getByRole("dialog", { name: nombres[0], exact: true });
    await expect(dialog.getByRole("heading", { name: "Naves y choferes" })).toBeVisible();
    await expect(page).toHaveURL(url);
    await expect(dialog.getByRole("link", { name: "Ver ficha completa" })).toHaveAttribute("href", href!);
    if (school) {
      for (const text of ["Tarde", "Acompañante de prueba", "Esperar en la puerta norte"]) await expect(dialog).toContainText(text);
    } else {
      for (const text of ["23 pasajeros", "Contacto del club", "Terminal → Villa La Angostura", "Lago Hermoso",
        "Primera salida", vehicleName, "Chofer del club", "Llevar equipaje", "125.000,00"]) await expect(dialog).toContainText(text);
      await expect(dialog.getByRole("link", { name: "+54 9 11 5555 0100" })).toHaveAttribute("href", "tel:+5491155550100");
      await dialog.getByText("Cobros y comprobantes").click();
      await expect(dialog.getByText(/Anticipo del club/)).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(event).toBeFocused();
    await expect(page).toHaveURL(url);
    await cell.getByRole("link", { name: "+22 más" }).click();
    await expect(page).toHaveURL(new RegExp(fecha + ".*#listado-del-dia$"));
    await page.goBack();
    await expect(page).toHaveURL(url);
    await page.setViewportSize({ width: 390, height: 844 });
    const agenda = page.getByRole("region", { name: "Agenda del mes" });
    await agenda.getByRole("link", { name: new RegExp(nombres[0] + " ·") }).first().click();
    const edit = dialog.getByRole("link", { name: school ? "Editar servicio" : "Editar viaje" });
    await expect(edit).toBeInViewport();
    await expect(edit).toHaveAttribute("href", href + "/editar");
    await edit.click();
    await expect(page).toHaveURL(href + "/editar");
    await expect(page.getByRole("button", { name: school ? "Guardar servicio" : "Guardar viaje" })).toBeVisible();
  });
}

test("un error al consultar un evento permite reintentar sin abandonar el mes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = "/admin/viajes-especiales/mes?mes=2040-09&q=" + token;
  await page.goto(path);
  let unavailable = true;
  await page.route(url => /^\/admin\/viajes-especiales\/[^/]+\/detalle$/.test(url.pathname),
    route => unavailable ? route.fulfill({ status: 503 }) : route.fallback());
  await page.locator(".monthly-calendar").getByRole("link", { name: new RegExp(nombres[12]) }).click();
  const dialog = page.getByRole("dialog", { name: nombres[12] });
  await expect(dialog.getByRole("alert")).toContainText("No se pudo cargar el detalle");
  unavailable = false;
  await dialog.getByRole("button", { name: "Reintentar" }).click();
  await expect(dialog.getByRole("heading", { name: "Naves y choferes" })).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(path);
});

test("se puede asignar la nave desde el detalle y volver al mismo mes filtrado", async ({ page }) => {
  const client = "Grupo de diciembre " + token;
  const trip = await db.specialTrip.create({ data: {
    client, serviceDate: new Date("2040-12-14"), startMinutes: 505, status: "CONFIRMED",
    legs: [], destinationSearch: "Terminal", payments: [], billingMode: "UNKNOWN", currency: "ARS"
  } });
  try {
    const path = "/admin/viajes-especiales/mes?mes=2040-12&q=" + token;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const event = page.locator(".monthly-calendar").getByRole("link", { name: new RegExp(client) });
    await event.click();
    const dialog = page.getByRole("dialog", { name: client });
    await dialog.getByRole("button", { name: /Sin nave asignada/ }).click();
    await dialog.getByRole("radio", { name: new RegExp(vehicleName) }).check();
    await dialog.getByRole("radio", { name: /Chofer del club/ }).check();
    await dialog.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp("mes=2040-12&q=" + token + "&notice="));
    await event.click();
    await expect(dialog).toContainText(vehicleName);
    await expect(dialog).toContainText("Chofer del club");
    await expect(dialog.getByRole("button", { name: /Sin nave asignada/ })).toHaveCount(0);
  } finally {
    await db.specialTrip.delete({ where: { id: trip.id } });
  }
});

test("Viajes especiales muestra la agrupación junto a las vistas y permite recorrer el mes por chofer", async ({ page }) => {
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
  const fechas = tabla.getByRole("link", { name: /^Ver el día completo,/ });
  await expect(fechas).toHaveCount(30);
  expect(await tabla.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(tabla.locator("tbody td:empty:visible")).toHaveCount(0);
  await expect(tabla.getByRole("row").filter({ hasText: "Chofer del club" })).toContainText(nombres[0]);
  await expect(tabla.getByRole("link", { name: new RegExp(nombres[12]) })).toContainText("07:15");
  await tabla.getByRole("link", { name: new RegExp(nombres[12]) }).press("Enter");
  const detalle = page.getByRole("dialog", { name: nombres[12] });
  await expect(detalle.getByRole("link", { name: "Editar viaje" })).toBeVisible();
  await expect(detalle).toContainText("Sin nave asignada");
  await detalle.getByRole("button", { name: "Cerrar", exact: true }).click();
  await tabla.getByRole("button", { name: "Sin nave asignada · " + nombres[12] }).click();
  const modal = page.getByRole("dialog", { name: nombres[12] });
  await expect(modal.getByRole("searchbox", { name: /^Nave para/ })).toBeVisible();
  await expect(modal.getByRole("searchbox", { name: /^Chofer para/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(fechas).toHaveCount(31);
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

test("el mes resume viajes únicos, ordena por hora y deja filtrar sin salir del calendario", async ({ page }) => {
  await page.goto("/admin/viajes-especiales/mes?mes=2040-09");
  const grid = page.locator(".monthly-calendar");
  const busy = grid.locator(`[data-date="${fecha}"]`);
  await expect(page.getByRole("button", { name: "Filtros", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("25 viajes", { exact: true })).toBeVisible();
  await expect(busy).toContainText(/07:15.*09:00.*\+22 más/);
  const estados = page.getByRole("navigation", { name: "Filtrar por estado" });
  await estados.getByRole("link", { name: /Confirmados/ }).click();
  await expect(page).toHaveURL(/mes=2040-09&estado=CONFIRMED/);
  await expect(page.getByText(/No hay viajes con esos filtros/)).toBeVisible();
  await expect(grid.getByRole("link")).toHaveCount(30);
  await estados.getByRole("link", { name: /Pendientes/ }).click();
  await expect(page.getByText("25 viajes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Septiembre 2040" }).click();
  await page.getByRole("dialog", { name: "Elegir mes" }).getByRole("button", { name: /^oct/i }).click();
  await expect(page).toHaveURL(/mes=2040-10&estado=PENDING/);
  await expect(page.getByText("1 viaje", { exact: true })).toBeVisible();
  await expect(page.getByText("en 2 días", { exact: true })).toBeVisible();
  await estados.getByRole("link", { name: /Pendientes/ }).click();
  await expect(page).not.toHaveURL(/estado=/);
  await page.setViewportSize({ width: 390, height: 844 });
  const agenda = page.getByRole("region", { name: "Agenda del mes" });
  await expect(agenda.getByRole("link", { name: new RegExp(multiDayClient) })).toHaveCount(2);
  await agenda.getByRole("link", { name: new RegExp(multiDayClient) }).first().click();
  const dialog = page.getByRole("dialog", { name: multiDayClient });
  await expect(dialog).toContainText(/30 de septiembre.*2 de octubre.*2040/);
  const route = dialog.getByRole("region", { name: "Recorrido por día" });
  await expect(route.getByRole("listitem")).toHaveCount(3);
  await expect(route.locator("[aria-current=date] time")).toHaveAttribute("datetime", "2040-10-01");
  await expect(route.getByText("Ubicación pendiente")).toHaveCount(3);
  await expect(route.getByRole("button", { name: /Sin nave asignada/ })).toHaveCount(3);
  await expect(page).toHaveURL(/mes=2040-10/);
  await dialog.getByRole("link", { name: "Ver ficha completa" }).click();
  await expect(page.getByRole("heading", { name: multiDayClient })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("el mes de viajes largos indica la parada, los internos y la cobertura de la fecha elegida", async ({ page }) => {
  const client = "Neuquentur " + token;
  const driver = await db.user.findUniqueOrThrow({ where: { email: driverEmail } });
  const a = await db.vehicle.create({ data: { name: "Sprinter", internalNumber: "12" } });
  const b = await db.vehicle.create({ data: { name: "Minibús", internalNumber: "24" } });
  const date = (day: number) => "2026-12-" + day;
  const local = (day: number, at: string) => new Date(date(day) + "T" + at + "-03:00");
  const path = "/admin/viajes-especiales/mes?mes=2026-12";
  try {
    const trip = await db.specialTrip.create({ data: {
      client, status: "CONFIRMED", serviceDate: new Date(date(16)), endDate: new Date(date(22)),
      destinationSearch: "Neuquén", payments: [], billingMode: "UNKNOWN", currency: "ARS",
      legs: [{ origin: "San Carlos de Bariloche", destination: "Neuquén", country: "AR", zone: "America/Argentina/Salta",
        stops: "", departure: date(16) + "T09:00", arrival: "", included: false, description: "",
        points: ["Villa La Angostura", "Villa Traful", "Aluminé", "Villa Pehuenia, Departamento Aluminé, Neuquén, Argentina",
          "Caviahue", "Copahue"].map((name, i) => ({ name, date: date(16 + i), amount: "" })) }],
      assignments: { create: [
        { vehicleId: a.id, driverId: driver.id, startsAt: local(16, "08:00"), endsAt: local(19, "00:00") },
        { vehicleId: b.id, startsAt: local(17, "10:00"), endsAt: local(20, "21:00") },
        { vehicleId: a.id, driverId: driver.id, startsAt: local(22, "08:00"), endsAt: local(22, "18:00") }
      ] }
    } });
    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.goto(path);
    const selector = 'a[href="/admin/viajes-especiales/' + trip.id + '"]';
    const card = (day: number) => page.locator('.monthly-calendar [data-date="' + date(day) + '"]').locator(selector);
    await expect(card(16)).toContainText(/09:00.*Villa La Angostura.*Int. 12/);
    await expect(card(17)).toContainText(/Villa Traful.*Int. 12, Int. 24/);
    await expect(card(19)).toContainText(/Villa Pehuenia.*Int. 24/);
    await expect(card(19)).not.toContainText(/Departamento|Int. 12/);
    await expect(card(21)).toContainText(/Copahue.*Sin nave asignada/);
    await expect(card(22)).toContainText(/Neuquén.*Int. 12/);
    await card(17).click();
    const dialog = page.getByRole("dialog", { name: client });
    const route = dialog.getByRole("region", { name: "Recorrido por día" });
    await expect(route.getByRole("listitem")).toHaveCount(7);
    await expect(route).toContainText("6 de 7 días con nave");
    await expect(route.locator("[aria-current=date]")).toContainText(/Villa Traful.*Sprinter.*12.*Minibús.*24/);
    await expect(route.getByRole("button", { name: /Sin nave asignada/ })).toBeVisible();
    await expect(dialog).toContainText("Departamento Aluminé");
    await expect(dialog.getByRole("link", { name: "Editar viaje" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await card(21).click();
    await route.getByRole("button", { name: /Sin nave asignada/ }).click();
    await expect(dialog.locator('input[name="startDay"]')).toHaveValue(date(21));
    await expect(dialog.locator('input[name="endDay"]')).toHaveValue(date(21));
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    const agenda = page.getByRole("region", { name: "Agenda del mes" });
    const mobile = agenda.locator(selector).filter({ hasText: "Aluminé" });
    await expect(mobile).toContainText("Int. 12, Int. 24");
    await mobile.click();
    await expect(route.locator("[aria-current=date] time")).toHaveAttribute("datetime", date(18));
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 940 });
      await page.goto(path + "&vista=chofer");
      const rows = page.getByRole("region", { name: /Mes por chofer/ });
      const unit = rows.locator("tr").filter({ hasText: "Chofer del club" }).locator(selector).filter({ hasText: "Villa Traful" });
      await expect(unit).toContainText("Int. 12");
      await expect(unit).not.toContainText("Int. 24");
      await unit.click();
      await expect(route.locator("[aria-current=date] time")).toHaveAttribute("datetime", date(17));
      await page.keyboard.press("Escape");
    }
    await page.goto(path + "&nave=" + b.id);
    await expect(page.locator(".monthly-calendar").locator(selector)).toHaveCount(4);
    await expect(card(17)).not.toContainText("Int. 12");
  } finally {
    await db.specialTrip.deleteMany({ where: { client } });
    await db.vehicle.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  }
});

test("el viaje de 60 días se ve en una fecha con muchas salidas y abre en la última jornada", async ({ page }) => {
  const client = "Travesía " + token;
  const first = sumarDias(fecha, -59);
  const trip = await db.specialTrip.create({ data: {
    client, serviceDate: new Date(first), endDate: new Date(fecha), legs: [], destinationSearch: "Centro",
    payments: [], status: "PENDING", billingMode: "UNKNOWN", currency: "ARS"
  } });
  try {
    await page.setViewportSize({ width: 390, height: 740 });
    await page.goto("/admin/viajes-especiales/mes?mes=2040-09");
    const agenda = page.getByRole("region", { name: "Agenda del mes" });
    await agenda.getByRole("link", { name: /Travesía .*Día 60 de 60/ }).click();
    const dialog = page.getByRole("dialog", { name: client });
    const selected = dialog.locator("li[aria-current=date]");
    await expect(selected.locator("time")).toHaveAttribute("datetime", fecha);
    await expect(selected).toBeInViewport({ ratio: 0.8 });
    await selected.getByRole("button", { name: /Sin nave asignada/ }).click();
    await expect(dialog.locator('input[name="startDay"]')).toHaveValue(first);
    await expect(dialog.locator('input[name="endDay"]')).toHaveValue(fecha);
  } finally {
    await db.specialTrip.delete({ where: { id: trip.id } });
  }
});
