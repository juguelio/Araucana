import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se necesita una base aislada para las pruebas.");
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID();
const email = `creador-${token}@example.test`;
const adminEmail = "admin-" + email;
const password = `Prueba-${token}`;
const date = new Date(Date.now() + 11 * 86400000).toISOString().slice(0, 10);
const sma = { kind: "locality", name: "San Martín de los Andes", label: "San Martín de los Andes" };
const hotel = { name: "Hotel Paraíso Casa de Montaña", point: [-40.1509743, -71.3353727] };
const traful = { kind: "locality", name: "Villa Traful", label: "Villa Traful", point: [-40.656, -71.401] };
const name = `Creador ${token.slice(0, 8)}`;
const baseSinSalidas = `Base ${token.slice(0, 8)}`;
const destinoSinSalidas = `Cabecera ${token.slice(0, 8)}`;
let excursionId: string;
let vehicleId: string;
let scheduleId: string;

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(password, 4);
  await db.user.createMany({ data: [
    { email, isActive: true, name, role: "SECRETARY", passwordHash },
    { email: adminEmail, isActive: true, name, role: "ADMIN", passwordHash }
  ] });
  const vehicle = await db.vehicle.create({ data: { name, seats: { create: { number: "1", row: 1, column: 1 } } } });
  vehicleId = vehicle.id;
  const route = await db.travelRoute.create({ data: {
    slug: `ruta-${token}`, from: "San Martín de los Andes", to: "Villa Traful", via: "Siete Lagos",
    priceCents: 3000000, category: "Argentina", stops: [], durationMin: 135, description: "Ruta para probar el creador"
  } });
  await db.travelRoute.create({ data: {
    slug: `sin-salidas-${token}`, from: baseSinSalidas, to: destinoSinSalidas, via: "Directo",
    priceCents: 3000000, category: "Argentina", stops: [], durationMin: 60, description: "Ruta activa sin horarios"
  } });
  const schedule = await db.schedule.create({ data: { routeId: route.id, vehicleId,
    departureAt: new Date(date + "T12:00:00Z"), arrivalAt: new Date(date + "T14:15:00Z") } });
  scheduleId = schedule.id;
  const excursion = await db.excursion.create({ data: { name, description: "Salida de prueba", duration: "2 horas" } });
  excursionId = excursion.id;
});

async function signIn(context: BrowserContext, userEmail: string) {
  // El servidor de Playwright comparte loopback con las demás pruebas de acceso.
  const localAddresses = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  const keys = localAddresses.flatMap(ip => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
  await db.rateLimitHit.deleteMany({ where: { key: { in: keys } } });
  const response = await context.request.post("/api/v1/auth/login", { data: { email: userEmail, password } });
  expect(response.status()).toBe(200);
  if (process.env.PLAYWRIGHT_USE_BUILD === "1") {
    const { token } = await response.json();
    await context.addCookies([{ name: "araucana_session", value: token, domain: new URL(response.url()).hostname, path: "/", httpOnly: true }]);
  }
}
test.beforeEach(async ({ context }) => { await signIn(context, email); });
test.afterAll(() => db.$disconnect());

test("los cuatro servicios siguen visibles al recorrer el formulario en escritorio y celular", async ({ page }) => {
  await page.goto("/admin/reservas/nueva");
  const services = page.getByRole("group", { name: "Servicios", exact: true });
  const buttons = services.getByRole("button");
  await expect(buttons).toHaveText(["Aeropuerto", "Transporte público", "Viajes especiales", "Excursiones"], { useInnerText: true });
  await expect(services.getByRole("button", { name: "Aeropuerto", pressed: true })).toBeVisible();
  await expect(page.locator('[data-campo="desde"]')).toContainText("San Martín de los Andes");
  await expect(page.locator('[data-campo="hacia"]')).toContainText("Aeropuerto Chapelco");
  await services.getByRole("button", { name: "Viajes especiales" }).click();
  await expect(services.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 680 });
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    for (const button of await buttons.all()) {
      await expect(button).toBeInViewport({ ratio: 1 });
      await button.click({ trial: true });
    }
  }
});

test("los cuatro servicios comparten el estilo de Desde y Hacia", async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "regular", origenLugar: sma.name, date }));
  const services = page.locator(".alta-pagina").getByRole("group", { name: "Servicios", exact: true });
  const panel = page.getByRole("region", { name: "Recorrido y servicio" });
  const origin = panel.getByRole("button", { name: "Desde", exact: true });
  const destination = panel.getByRole("button", { name: "Hacia", exact: true });
  const chip = (field: typeof origin) => field.locator(".trip-search-chip");
  const expectedColor = await services.getByRole("button", { name: "Transporte público", pressed: true })
    .evaluate(button => getComputedStyle(button).backgroundColor);
  await expect(chip(origin)).toHaveCSS("background-color", expectedColor);
  await expect(chip(destination)).toHaveText("Elegir destino");
  await expect(chip(destination)).toHaveCSS("background-color", expectedColor);
  await page.setViewportSize({ width: 390, height: 844 });
  await destination.click();
  const search = panel.getByRole("combobox", { name: "Buscar destino" });
  await expect(search).toBeFocused();
  await search.fill("Traful");
  await search.press("ArrowDown");
  await expect(panel.getByRole("option", { selected: true })).toContainText(traful.name);
  await search.press("Enter");
  await expect(chip(destination)).toHaveText(traful.name);
  for (const service of ["Excursiones", "Viajes especiales", "Aeropuerto"]) {
    await services.getByRole("button", { name: service, exact: true }).click();
    await expect(services.getByRole("button", { name: service, pressed: true })).toBeVisible();
    const fields = service === "Viajes especiales" ? page.getByRole("region", { name: "Fechas e itinerario" }) : panel;
    await expect(fields.locator(".trip-search-chip").first()).toHaveCSS("background-color", expectedColor);
  }
});

test("al reemplazar Chapelco por Villa Traful en un privado desde San Martín ofrece el servicio regular", async ({ page }) => {
  for (const direction of ["ARRIVAL", "DEPARTURE"]) {
    await db.travelRoute.create({ data: { slug: `privado-regular-${direction.toLowerCase()}-${token}`, bookingMode: "AIRPORT",
      specialType: direction, from: direction === "ARRIVAL" ? "Aeropuerto Chapelco" : sma.name,
      to: direction === "ARRIVAL" ? sma.name : "Aeropuerto Chapelco", durationMin: 60, via: "Directo",
      description: "Prueba de cambio de recorrido", category: "Aeropuerto", priceCents: 1000000, stops: [] } });
  }
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "aeropuerto", date }));
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  await page.getByRole("button", { name: "Hacia", exact: true }).click();
  await page.getByRole("combobox", { name: "Buscar destino" }).fill("Traful");
  await page.getByRole("option", { name: /^Villa Traful/ }).click();
  await expect(page.getByRole("button", { name: "Transporte público", pressed: true })).toBeVisible();
  await expect(page.locator('[data-campo="desde"]')).toContainText(sma.name);
  await expect(page.locator('[data-campo="hacia"]')).toContainText(traful.name);
});

test("elegir Neuquén desde San Martín abre y guarda el viaje especial con un solo recorrido", { tag: "@alta-especial" }, async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "regular", origenLugar: sma.name, date }));
  await page.getByRole("button", { name: "Hacia", exact: true }).click();
  const search = page.getByRole("combobox", { name: "Buscar destino" });
  await search.fill("neuquen");
  await expect(page.getByRole("option", { name: "Neuquén Viaje especial", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Transporte público", pressed: true })).toBeVisible();
  await search.press("Enter");
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Desde", { exact: true })).toHaveValue(sma.name);
  await expect(page.getByLabel("Hasta", { exact: true })).toHaveValue("Neuquén");
  await expect(page.locator('input[name="serviceDate"]')).toHaveValue(date);
  const swap = page.getByRole("button", { name: "Invertir origen y destino" });
  const from = page.getByLabel("Desde", { exact: true });
  const to = page.getByLabel("Hasta", { exact: true });
  const [fromBox, toBox, swapBox] = await Promise.all([from.boundingBox(), to.boundingBox(), swap.boundingBox()]);
  const centerX = swapBox!.x + swapBox!.width / 2;
  expect(centerX).toBeGreaterThan(fromBox!.x + fromBox!.width);
  expect(centerX).toBeLessThan(toBox!.x);
  await swap.focus();
  await swap.press("Enter");
  await expect(from).toHaveValue("Neuquén");
  await expect(to).toHaveValue(sma.name);
  await swap.click();
  const client = name + " Neuquén";
  await page.getByRole("textbox", { name: "Salida", exact: true }).fill(date + "T09:30");
  await page.getByLabel("Nombre de referencia").fill(client);
  await page.getByLabel("Referente del grupo").fill("Sol");
  await page.getByLabel("Teléfono de contacto").fill("2944123456");
  await page.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/\/admin\/viajes-especiales\/[^/?]+\?guardado=1/);
  const trips = await db.specialTrip.findMany({ where: { client } });
  expect(trips).toHaveLength(1);
  expect(trips[0]).toMatchObject({ client, contactName: "Sol", contactPhone: "2944123456" });
  expect(trips[0].legs).toMatchObject([{ origin: sma.name, destination: "Neuquén" }]);
});

test("el kilometraje se actualiza antes de cotizar al agregar una parada y la vuelta", { tag: "@alta-especial" }, async ({ page }) => {
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "especial", origenLugar: sma.name, destinoLugar: "Neuquén", date
  }));
  const distancia = page.getByRole("status", { name: "Kilometraje del viaje" });
  const km = distancia.locator("strong");
  await expect(km).toHaveText(/^[\d,]+ km$/);
  const ida = await km.innerText();
  await expect(page.locator(".checkout-summary")).toContainText(ida);
  await page.getByText("Puntos intermedios de los traslados").click();
  await page.getByRole("button", { name: "Agregar punto intermedio" }).click();
  await expect(km).toHaveCount(0);
  await expect(distancia).toContainText("punto intermedio 1");
  const punto = page.getByRole("group", { name: "Punto 1" }).getByRole("combobox", { name: "Lugar" });
  await punto.fill("Villa Traful");
  await expect(km).toHaveText(/^[\d,]+ km$/);
  await expect(km).not.toHaveText(ida);
  await punto.press("Escape");
  await page.getByRole("button", { name: "Quitar punto 1" }).click();
  await expect(km).toHaveText(ida);
  await page.getByRole("button", { name: "Agregar vuelta" }).click();
  await expect(page.getByRole("group", { name: "Tramo 2" })).toContainText(sma.name);
  await expect(distancia).toContainText("en 2 recorridos");
  await expect(km).toHaveText(/^7\d\d(,\d)? km$/);
  await expect(page.getByRole("textbox", { name: "Importe acordado" })).toHaveValue("");
});

test("el mapa busca el destino escrito, permite afinarlo y guarda el punto confirmado", { tag: "@alta-especial" }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const localidad = { label: "Moquehue, Villa Pehuenia, Neuquén", point: [-38.9428851, -71.3280847], approximate: true };
  const calle = { label: "Moquehue, Zapala, Neuquén", point: [-38.9012214, -70.0779133], approximate: true };
  const muelle = { label: "Muelle de prueba, Moquehue", point: [-38.944, -71.326], approximate: false };
  await page.route("**/api/v1/airport/address", async route => {
    const { address, scope } = route.request().postDataJSON();
    expect(scope).toBe("private");
    if (address === "Sin conexión") return route.fulfill({ status: 503, json: {} });
    const places = address === "Moquehue" ? [localidad, calle] : address.startsWith("Muelle") ? [muelle] : [];
    return route.fulfill({ json: { matches: places.map(p => ({
      ...p, source: "photon", precision: p.approximate ? "interpolated" : "exact"
    })) } });
  });
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "especial", origenLugar: sma.name, destinoEspecial: "Moquehue", date
  }));
  const destination = page.getByRole("combobox", { name: "Hasta", exact: true });
  await destination.focus();
  const panel = page.getByRole("region", { name: "Ubicación del destino" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const confirm = panel.getByRole("button", { name: "Listo" });
  await expect(destination).toHaveValue("Moquehue");
  await expect(page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option")).toHaveCount(2);
  await expect(panel.locator(".leaflet-marker-icon")).toHaveCount(0);
  await page.getByRole("option", { name: localidad.label }).click();
  await expect(destination).toHaveValue(localidad.label);
  await expect(page.getByRole("status", { name: "Kilometraje del viaje" })).toContainText("Distancia en línea recta");
  await expect(panel.getByText(/Punto elegido/)).toContainText("-38.94289");
  await destination.fill("Muelle");
  await expect(panel.locator(".leaflet-marker-icon")).toHaveCount(0);
  await expect(page.getByRole("option", { name: muelle.label })).toBeVisible();
  await destination.press("ArrowDown");
  await destination.press("Enter");
  const map = panel.getByRole("region", { name: "Mapa del punto del traslado" });
  await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  await map.click({ position: { x: 210, y: 190 } });
  await panel.getByText("Ingresar coordenadas", { exact: true }).click();
  const adjusted = [Number(await panel.getByLabel("Latitud").inputValue()), Number(await panel.getByLabel("Longitud").inputValue())];
  expect(adjusted).not.toEqual(muelle.point);
  expect(adjusted[0]).toBeCloseTo(muelle.point[0], 2);
  expect(adjusted[1]).toBeCloseTo(muelle.point[1], 2);
  await confirm.click();
  await expect(destination).toHaveValue(muelle.label);

  await page.getByRole("button", { name: "Editar ubicación del destino" }).click();
  await expect(confirm).toBeEnabled();
  await destination.fill("Sin conexión");
  await expect(page.getByText("No se pudo completar la búsqueda. Podés marcar el punto en el mapa.")).toBeVisible();
  await panel.getByRole("button", { name: "Cancelar" }).click();
  await expect(destination).toHaveValue(muelle.label);
  const swap = page.getByRole("button", { name: "Invertir origen y destino" });
  const from = page.getByRole("combobox", { name: "Desde", exact: true });
  const [fromBox, toBox, swapBox] = await Promise.all([from.boundingBox(), destination.boundingBox(), swap.boundingBox()]);
  const centerX = swapBox!.x + swapBox!.width / 2;
  expect(centerX).toBeGreaterThan(fromBox!.x + fromBox!.width);
  expect(centerX).toBeLessThan(toBox!.x);
  await swap.click();
  await expect(from).toHaveValue(muelle.label);
  await expect(destination).toHaveValue(sma.name);
  const client = name + " Moquehue";
  await page.getByRole("textbox", { name: "Salida", exact: true }).fill(date + "T09:30");
  await page.getByLabel("Cliente o grupo").fill(client);
  await page.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/\/admin\/viajes-especiales\/[^/?]+\?guardado=1/);
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client }, select: { legs: true } });
  expect(trip.legs).toMatchObject([{ origin: muelle.label, originPoint: adjusted, destination: sma.name }]);
});

test("un lugar fuera del catálogo se elige como especial y conserva el otro extremo", async ({ page }) => {
  const lugar = "Paraje Ñire & Coihue";
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ destinoLugar: traful.name }));
  await page.getByRole("button", { name: "Desde", exact: true }).click();
  const search = page.getByRole("combobox", { name: "Buscar origen" });
  await search.fill(lugar);
  await search.press("Tab");
  const action = page.getByRole("button", { name: `Usar «${lugar}» Viaje especial` });
  await expect(action).toBeFocused();
  await action.press("Enter");
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await expect(page.getByLabel("Desde", { exact: true })).toHaveValue(lugar);
  await expect(page.getByLabel("Hasta", { exact: true })).toHaveValue(traful.name);
  await page.getByRole("button", { name: "Transporte público", exact: true }).click();
  await expect(page.getByRole("button", { name: "Desde", exact: true })).toContainText("Elegir origen");
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText(traful.name);
});

test("una ruta activa sin horarios sigue siendo regular y un tramo sin ruta pasa a especial", async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "regular", origenLugar: baseSinSalidas, destinoLugar: destinoSinSalidas
  }));
  await expect(page.getByRole("button", { name: "Transporte público", pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "Hacia", exact: true }).click();
  await page.getByRole("combobox", { name: "Buscar destino" }).fill("Traful");
  await page.getByRole("option", { name: "Villa Traful Viaje especial", exact: true }).click();
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await expect(page.getByLabel("Desde", { exact: true })).toHaveValue(baseSinSalidas);
  await expect(page.getByLabel("Hasta", { exact: true })).toHaveValue(traful.name);
  await page.getByRole("button", { name: "Transporte público", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("Elegir destino");

  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ origenLugar: baseSinSalidas, destinoLugar: traful.name }));
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await expect(page.getByLabel("Hasta", { exact: true })).toHaveValue(traful.name);
});

test("desde Viajes especiales se puede reservar Falkner como viaje especial", { tag: "@alta-especial" }, async ({ page }) => {
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "especial", origenLugar: sma.name, date }));
  const destination = page.getByRole("combobox", { name: "Hasta", exact: true });
  await destination.focus();
  await expect(page.getByRole("option", { name: "Falkner · Transporte público" })).toBeVisible();
  await destination.fill("falkner");
  await expect(page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option").first()).toHaveAccessibleName("Falkner · Transporte público");
  await page.getByRole("option", { name: "Falkner · Viaje especial" }).click();
  await expect(destination).toHaveValue("Falkner");
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Salida", exact: true }).fill(date + "T22:15");
  const client = name + " Falkner";
  await page.getByLabel("Cliente o grupo").fill(client);
  await page.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/guardado=1/);
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client } });
  expect(trip.legs).toMatchObject([{ origin: sma.name, destination: "Falkner", departure: date + "T22:15" }]);
});

test("elegir primero Falkner y luego San Martín abre las salidas sólo al seleccionar Transporte público", async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "especial", date }));
  const destination = page.getByRole("combobox", { name: "Hasta", exact: true });
  await destination.fill("falk");
  await page.getByRole("option", { name: "Falkner · Parada del recorrido" }).click();
  await expect(destination).toHaveValue("Falkner");
  const origin = page.getByRole("combobox", { name: "Desde", exact: true });
  await origin.fill("San Martin");
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await expect(page.getByRole("option", { name: sma.name + " · Transporte público" })).toBeVisible();
  await origin.press("ArrowDown");
  await origin.press("Enter");
  await expect(page.getByRole("button", { name: "Transporte público", pressed: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Desde", exact: true })).toContainText(sma.name);
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("Falkner");
  await expect(page.locator(".trip-search-flight").first()).toBeVisible();
});

test("el viaje especial conserva el tramo base y permite elegir después el hotel del retiro", { tag: "@alta-especial" }, async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "regular", origenLugar: JSON.stringify(sma), destinoLugar: JSON.stringify(traful)
  }));
  await page.getByRole("group", { name: "Servicios" }).getByRole("button", { name: "Viajes especiales" }).click();
  const form = page.locator("form").filter({ has: page.getByLabel(/Cliente o grupo/) });
  const pickup = form.getByRole("combobox", { name: "Desde", exact: true });
  await expect(pickup).toHaveValue(sma.name);
  await expect(form.getByRole("button", { name: "Ubicar el origen en el mapa" })).toBeVisible();
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await pickup.fill(hotel.name);
  await page.getByRole("option", { name: new RegExp(hotel.name) }).click();
  const hotelLabel = await pickup.inputValue();
  await expect(form.getByRole("combobox", { name: "Hasta", exact: true })).toHaveValue(traful.name);
  await expect(form.getByRole("status", { name: "Kilometraje del viaje" })).toContainText(/Distancia estimada por ruta\s*10\d(,\d)? km/);
  await form.getByRole("textbox", { name: "Salida", exact: true }).fill(date + "T10:15");
  await form.getByLabel(/Cliente o grupo/).fill(name);
  await form.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/\/admin\/viajes-especiales\/[^/?]+\?guardado=1/);
  await page.reload();
  await expect(page.getByRole("main")).toContainText(hotel.name);
  const trips = await db.specialTrip.findMany({ where: { client: name } });
  expect(trips).toHaveLength(1);
  expect(trips[0].legs).toMatchObject([{ origin: hotelLabel, originPoint: hotel.point, destination: traful.name }]);
  expect(await db.reservation.count({ where: { scheduleId } })).toBe(0);
});

test("el acceso de regreso conserva los parámetros del panel y el cliente corporativo", { tag: "@alta-especial" }, async ({ page }) => {
  const params = new URLSearchParams({ fecha: date, desde: "Hotel del muelle, Villa Traful", hacia: "San Martín de los Andes", hora: "17:15", nave: vehicleId, cliente: name + " regreso" });
  await page.goto("/admin/viajes-especiales/nuevo?" + params);
  await expect(page).toHaveURL(/\/admin\/reservas\/nueva\?.*servicio=especial/);
  const form = page.locator("form").filter({ has: page.getByLabel(/Cliente o grupo/) });
  await expect(form.getByLabel(/Cliente o grupo/)).toHaveValue(name + " regreso");
  await expect(form.getByRole("combobox", { name: "Desde", exact: true })).toHaveValue("Hotel del muelle, Villa Traful");
  await expect(form.getByRole("textbox", { name: "Salida", exact: true })).toHaveValue(date.split("-").reverse().join("/") + " 17:15");
  await expect(page.getByText(/Nave sugerida:/)).toContainText(name);
  await form.getByText("Puntos intermedios de los traslados").click();
  await form.getByRole("button", { name: "Agregar punto intermedio" }).click();
  const point = form.getByRole("group", { name: "Punto 1" });
  await point.getByRole("combobox", { name: "Lugar" }).fill("Mirador del lago");
  await point.getByLabel(/Importe opcional/).fill("12,50");
  await form.getByText("Recorridos, horarios y otras opciones", { exact: true }).click();
  await form.getByLabel("Incluido en el paquete").check();
  const nextDay = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  await form.getByRole("button", { name: "Abrir selector · Fecha de fin" }).click();
  const calendar = page.getByRole("dialog", { name: "Fecha de fin" });
  if (nextDay.slice(0, 7) !== date.slice(0, 7)) await calendar.getByRole("button", { name: /Siguiente/ }).click();
  await calendar.getByRole("gridcell").getByText(String(Number(nextDay.slice(-2))), { exact: true }).click();
  await form.getByLabel("Pasajeros", { exact: true }).fill("100001");
  await form.locator('select[name="status"]').selectOption("CONFIRMED");
  await form.getByRole("textbox", { name: "Importe acordado", exact: true }).fill("250,50");
  await form.getByRole("radiogroup", { name: "Moneda", exact: true }).getByRole("radio", { name: /USD/ }).check();
  await form.getByRole("button", { name: "Cargar seña" }).click();
  const deposit = form.getByRole("group", { name: "Seña 1" });
  await deposit.getByLabel("Importe").fill("50");
  await deposit.getByLabel("Forma de pago", { exact: true }).selectOption("Tarjeta");
  await form.getByRole("button", { name: "Agregar pago" }).click();
  const balance = form.getByRole("group", { name: "Pago 2" });
  await balance.getByLabel("Importe").fill("200,50");
  await balance.getByLabel("Forma de pago", { exact: true }).selectOption({ label: "Otro" });
  await balance.getByLabel("Otra forma de pago").fill("Cheque");
  await form.getByText("Datos de facturación", { exact: true }).click();
  await form.getByLabel("Factura", { exact: true }).fill("E2E-" + token);
  const phone = form.getByLabel("Teléfono de contacto");
  await phone.fill("incorrecto");
  await form.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(form.getByRole("alert")).toContainText("Ingresá un teléfono de contacto válido");
  expect(await db.specialTrip.count({ where: { client: name + " regreso" } })).toBe(0);
  await phone.fill("+54 294 4123456");
  await form.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/guardado=1/);
  const trips = await db.specialTrip.findMany({ where: { client: name + " regreso" } });
  expect(trips).toHaveLength(1);
  expect(trips[0]).toMatchObject({ passengers: 100001, status: "CONFIRMED", invoice: "E2E-" + token,
    currency: "USD", totalCents: 25050, billingMode: "FIXED",
    endDate: new Date(nextDay), payments: [{ kind: "DEPOSIT", amount: "50", method: "Tarjeta" }, { kind: "PAYMENT", amount: "200,50", method: "Cheque" }],
    legs: [{ departure: date + "T17:15", included: true, points: [{ name: "Mirador del lago", amount: "12,50" }] }] });
});

for (const withPickup of [false, true]) {
  test(`venta de excursión ${withPickup ? "con punto de retiro elegido después de la base" : "por catálogo sin recorrido"}`, async ({ page }) => {
    const firstName = withPickup ? "Micaela" : "Luciana";
    const query = new URLSearchParams({ servicio: "excursion" });
    if (withPickup) {
      query.set("origenLugar", JSON.stringify(sma));
      query.set("agencia", name);
    }
    await page.goto("/admin/reservas/nueva?" + query);
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Registrar venta" }) });
    const pickup = form.getByRole("combobox", { name: "Desde", exact: true });
    await expect(pickup).toHaveValue("");
    let hotelLabel = "";
    if (withPickup) {
      const homonym = hotel.name + ", Mendoza";
      await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [
        { label: hotel.name + ", San Martín de los Andes", point: [-40.15095, -71.33536], source: "photon", precision: "exact", approximate: false },
        { label: homonym, point: [-32.89, -68.84], source: "photon", precision: "exact", approximate: false }
      ] } }));
      await pickup.fill(hotel.name);
      await expect(page.getByRole("option", { name: homonym })).toBeVisible();
      const selected = page.getByRole("option", { name: /Hotel Paraíso Casa de Montaña, PJE/i });
      await expect(page.getByRole("option", { name: new RegExp(hotel.name) })).toHaveCount(2);
      await selected.click();
      hotelLabel = await pickup.inputValue();

      const destination = form.getByRole("combobox", { name: "Hacia", exact: true });
      await destination.fill("Pailacura");
      const unlocated = page.getByRole("option", { name: /Pailacura/i });
      await expect(unlocated).toContainText("Sin marcador");
      await unlocated.click();
      await expect(form.getByRole("button", { name: "Ubicar el destino en el mapa" })).toBeVisible();
      await destination.fill("");
    }
    await form.getByRole("combobox", { name: "Excursión", exact: true }).selectOption(excursionId);
    await form.getByRole("radiogroup", { name: "Moneda del precio" }).getByRole("radio", { name: withPickup ? /ARS/ : /USD/ }).check();
    await form.getByLabel("Cantidad de lugares").fill("85");
    await form.getByLabel("Fecha de la salida").fill(date.split("-").reverse().join("/"));
    await form.getByLabel("Hora de la salida").fill("10:20");
    for (const [field, value] of Object.entries({ firstName, lastName: "Pérez", phone: "+5492944123456", documentId: "30111222", total: "12000" })) {
      await form.locator(`[name="${field}"]`).fill(value);
    }
    await form.evaluate(element => {
      if (!(element instanceof HTMLFormElement)) throw new Error("Falta el formulario de venta.");
      element.requestSubmit();
      element.requestSubmit();
    });
    await expect(page).toHaveURL(/\/admin\/excursiones\/planilla\?date=/);
    await page.reload();
    await expect(page.getByRole("main")).toContainText(firstName);
    const bookings = await db.excursionBooking.findMany({ where: { excursionId, passenger: { firstName } } });
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({ passengerCount: 85, currency: withPickup ? "ARS" : "USD" });
    await expect(page.getByRole("main")).toContainText(name);
    await expect(page.getByRole("main")).toContainText(bookings[0].shortCode);
    if (withPickup) {
      expect(bookings[0].locations).toEqual({ origin: { name: hotelLabel, point: hotel.point } });
      expect(bookings[0].referredBy).toBe(name);
    } else {
      const row = page.getByRole("row").filter({ hasText: bookings[0].shortCode });
      await row.locator("summary", { hasText: "Registrar cobro" }).click();
      await row.getByRole("radiogroup", { name: "Moneda recibida" }).getByRole("radio", { name: /ARS/ }).check();
      await row.getByLabel("Importe recibido (ARS)").fill("1500000");
      await row.getByRole("button", { name: "Registrar cobro" }).click();
      await expect(page.getByText("Cobro registrado.", { exact: true })).toBeVisible();
      expect(await db.excursionBooking.findUnique({ where: { id: bookings[0].id } })).toMatchObject({
        status: "CONFIRMED", totalCents: 1200000, currency: "USD", paidCurrency: "ARS", paidAmountCents: 150000000
      });
    }
  });
}

test("recepción queda fuera de Concesiones incluso por enlace directo", async ({ page }) => {
  await page.goto("/admin/reservas/nueva");
  await expect(page.getByRole("link", { name: "Concesiones", exact: true })).toHaveCount(0);
  for (const path of ["/admin/escolares", "/admin/escolares/nuevo", "/admin/escolares/importar", "/admin/reservas/nueva?servicio=concesion"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/reservas$/);
  }
  const calendar = await page.request.get("/admin/escolares/semana/datos?semana=2026-12-07");
  expect(calendar.status()).toBe(403);
});

test("los enlaces anteriores a concesiones abren el módulo con la fecha y el tipo", async ({ page, context }) => {
  await signIn(context, adminEmail);
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "concesion", tipo: "escuela", date }));
  await expect(page).toHaveURL(new RegExp("/admin/escolares/nuevo\\?fecha=" + date + "&tipo=escuela$"));
  await expect(page.getByLabel("Tipo de servicio")).toHaveValue("escuela");
});

test("concesión de personal aeropuerto conserva el tipo y la nave al corregir el turno", async ({ page, context }) => {
  await signIn(context, adminEmail);
  await page.goto(`/admin/escolares/nuevo?tipo=personal-aeropuerto&fecha=${date}`);
  await expect(page.getByRole("heading", { name: "Nuevo servicio", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aeropuerto", exact: true, pressed: false })).toHaveCount(0);
  await expect(page.getByLabel("Tipo de servicio")).toHaveValue("personal-aeropuerto");
  await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue(date.split("-").reverse().join("/"));
  await page.getByLabel("Nombre del servicio").fill(name);
  await page.getByRole("button", { name: /Asignar nave y chofer/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: new RegExp(name) }).check();
  await dialog.getByRole("button", { name: "Confirmar nave y chofer" }).click();
  await dialog.getByRole("button", { name: "Listo" }).click();
  await page.getByLabel("Turno u horario").fill(" ");
  await page.getByRole("button", { name: "Guardar servicio" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Revisá la fecha");
  await expect(page.getByLabel("Nombre del servicio")).toHaveValue(name);
  await expect(page.locator("input[name=vehicleId]")).toHaveValue(vehicleId);
  await page.getByLabel("Turno u horario").fill("Mañana");
  await page.getByRole("button", { name: "Guardar servicio" }).click();
  await expect(page).toHaveURL(/\/admin\/escolares\/[^/?]+\?aviso=/);
  await page.reload();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Mañana");
  const runs = await db.schoolRun.findMany({ where: { routeName: name } });
  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({ kind: "personal-aeropuerto", shift: "Mañana", vehicleId });
});

test("el calendario del transporte público ofrece sólo los días con salida y vuelve a la lista de horarios", async ({ page }) => {
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "regular", origenLugar: sma.name, destinoLugar: traful.name, date
  }));
  const toggle = page.getByRole("button", { name: "Ver calendario", exact: true });
  if (!await toggle.isVisible()) await page.locator('[data-campo="ida"]').click();
  await toggle.click();
  const picker = page.getByRole("dialog", { name: "Fecha", exact: true });
  await expect(picker.getByRole("grid")).toBeVisible();
  await expect(picker.getByRole("button", { name: "Hoy", exact: true })).toBeDisabled();
  await picker.locator(".react-aria-CalendarCell[data-selected]").click();
  await expect(picker).toHaveCount(0);
  await expect(toggle).toBeVisible();
  await expect(page.locator(".viaje-dia[aria-pressed=true]")).toContainText(String(Number(date.slice(-2))));
});

for (const sale of ["familia", "discapacidad", "agencia"] as const) {
  test("transporte público guarda la tarifa y los pasajeros de una venta por " + sale, { tag: "@alta-regular" }, async ({ page }) => {
    const from = "Base " + sale + " " + token.slice(0, 8);
    const to = "Cabecera " + sale + " " + token.slice(0, 8);
    const vehicle = await db.vehicle.create({ data: { name: from, seats: { create: Array.from({ length: sale === "agencia" ? 28 : 3 }, (_, i) => i + 1).map(n => ({ number: String(n), row: n, column: 1 })) } } });
    const schedule = await db.schedule.create({ data: { vehicle: { connect: { id: vehicle.id } },
      departureAt: new Date(date + "T15:00:00Z"), arrivalAt: new Date(date + "T17:00:00Z"),
      route: { create: { from, to, via: "Directo", slug: sale + "-" + token, category: "Argentina",
        description: "Servicio de prueba", durationMin: 120, priceCents: 1000000, stops: [{ name: "Mirador", priceCents: 650000 }] } }
    } });
    if (sale === "agencia") await db.referralAgency.create({ data: { name: from, nameKey: from.toLowerCase() } });
    await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "regular", origenLugar: from, destinoLugar: to, date }));
    await page.locator(".trip-search-flight").click();
    if (sale === "familia") {
      await page.getByRole("radio", { name: /Mirador/ }).click();
      for (const label of [/media tarifa/, /sin cargo/]) {
        await page.getByRole("group", { name: label }).getByRole("button", { name: "Sumar uno" }).click();
      }
      await expect(page.getByRole("group", { name: /tarifa completa/ }).getByRole("button", { name: "Sumar uno" })).toBeDisabled();
    } else if (sale === "discapacidad") {
      await page.getByRole("checkbox", { name: /Solicitar viaje gratuito/ }).check();
      await expect(page.locator("aside .price")).toHaveText(/^\$\s*0(?:,00)?$/);
    } else {
      const sumar = page.getByRole("group", { name: /tarifa completa/ }).getByRole("button", { name: "Sumar uno" });
      for (let i = 1; i < 28; i++) await sumar.click();
      await expect(sumar).toBeDisabled();
      await page.getByLabel("Derivado por (opcional)").selectOption({ label: from });
      await page.getByRole("radiogroup", { name: "Moneda del precio" }).getByRole("radio", { name: /USD/ }).check();
      await page.getByLabel("Precio total de la reserva (USD)").fill("2500,01");
      await expect(page.locator("aside .price")).toHaveText(/^US\$\s*2\.?500,01$/);
    }
    const nationality = page.getByRole("combobox", { name: /Nacionalidad/ });
    await expect(nationality).toHaveValue("Argentina");
    if (sale === "agencia") {
      await nationality.fill("Chile");
      await page.getByRole("option", { name: "Chile", exact: true }).click();
    }
    if (sale === "discapacidad") await nationality.fill("");
    await page.getByLabel("Nombre", { exact: true }).fill("Luz");
    await page.getByLabel("Apellido", { exact: true }).fill(sale);
    await page.getByLabel("Codigo de pais").selectOption("+54");
    await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
    const email = page.getByRole("textbox", { name: /Email/ });
    const validEmail = "luz.diaz+reservas@example.com";
    if (sale !== "familia") {
      await email.fill("luz..diaz@example.com");
      await email.blur();
      await expect(email).toHaveAttribute("aria-invalid", "true");
      await page.getByRole("button", { name: "Crear reserva", exact: true }).click();
      await expect(page.locator("#email-error")).toContainText("Ingresá un email válido");
      expect(await db.reservation.count({ where: { scheduleId: schedule.id } })).toBe(0);
      await email.fill(sale === "agencia" ? validEmail : "");
      await expect(email).toHaveAttribute("aria-invalid", "false");
    }
    await page.getByRole("button", { name: "Crear reserva", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
    const bookings = await db.reservation.findMany({ where: { scheduleId: schedule.id }, include: { passenger: true, payment: true, ticket: true, serviceTickets: true } });
    expect(bookings).toHaveLength(1);
    const booking = bookings[0];
    expect(booking.passenger.email).toBe(sale === "agencia" ? validEmail : "");
    const nationalities = { familia: "Argentina", agencia: "Chile", discapacidad: null };
    expect(booking.passenger.nationality).toBe(nationalities[sale]);
    const cents = sale === "familia" ? 975000 : sale === "agencia" ? 250001 : 0;
    const currency = sale === "agencia" ? "USD" : "ARS";
    expect(booking).toMatchObject({ totalCents: cents, currency, passengerCount: sale === "familia" ? 3 : sale === "agencia" ? 28 : 1,
      halfFareCount: sale === "familia" ? 1 : 0, freeFareCount: sale === "familia" ? 1 : 0,
      referredBy: sale === "agencia" ? from : null, payment: { amountCents: cents, currency } });
    if (sale === "familia") expect(booking.dropoffStop).toBe("Mirador");
    if (sale === "discapacidad") {
      expect(booking).toMatchObject({ status: "DOCUMENTATION_PENDING", payment: { provider: "DISABILITY_DOCUMENT" } });
      expect(booking.ticket).toBeNull();
      expect(booking.serviceTickets).toMatchObject([{ fareCents: 0 }]);
    } else {
      expect(booking.serviceTickets.length).toBeGreaterThan(0);
      expect(booking.serviceTickets.every(ticket => ticket.currency === currency)).toBe(true);
      const ticketCents = booking.serviceTickets.reduce((sum, ticket) => sum + ticket.fareCents, 0);
      expect(ticketCents).toBe(booking.totalCents);
      const [boleto] = await Promise.all([
        page.waitForEvent("popup"),
        page.getByRole("link", { name: "Ver boleto", exact: true }).click()
      ]);
      const printedPrice = new Intl.NumberFormat("es-AR", { style: "currency", currency, minimumFractionDigits: 0 }).format(cents / 100);
      await expect(boleto.locator(".boleto")).toContainText(printedPrice);
      await boleto.close();
      await page.goto(`/admin/reservas?code=${booking.code}`);
      await page.getByRole("button", { name: /^Editar pasajero y cantidades/ }).click();
      const modal = page.getByRole("dialog", { name: "Editar pasajero" });
      await expect(modal.getByLabel("Codigo de pais")).toHaveValue("+54");
      await expect(modal.getByLabel(/Teléfono/)).toHaveValue("92944000000");
      await expect(modal.getByRole("group", { name: /tarifa completa/ }).locator("strong")).toHaveText(sale === "familia" ? "1" : "28");
      await expect(modal.getByRole("group", { name: /media tarifa/ }).locator("strong")).toHaveText(sale === "familia" ? "1" : "0");
      await expect(modal.getByRole("group", { name: /sin cargo/ }).locator("strong")).toHaveText(sale === "familia" ? "1" : "0");
    }
  });
}

test("la vuelta sigue la base y el paseo guarda su origen manual y su fecha sin hora", { tag: "@alta-especial" }, async ({ page }) => {
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto("/admin/reservas/nueva?" + new URLSearchParams({
    servicio: "especial", origenLugar: "Neuquén", destinoLugar: sma.name, date
  }));
  const row = (n: number) => page.getByRole("group", { name: `Tramo ${n}`, exact: true });
  const day = (offset: number) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
  await row(1).getByLabel("Salida", { exact: true }).fill(date + "T08:10");
  await page.getByRole("button", { name: "Agregar parada" }).click();
  await expect(row(2).getByLabel("Desde")).toHaveValue(sma.name);
  await row(2).getByLabel("Hasta").fill("Cerro Catedral");
  await row(2).getByLabel("Desde").fill("Dina Huapi");
  await row(2).getByLabel("Fecha", { exact: true }).fill(day(1));
  await row(2).getByLabel("Paseo").check();
  await expect(row(2)).toContainText("Regresa a Dina Huapi");
  await page.getByRole("button", { name: "Agregar vuelta" }).click();
  await row(3).getByLabel("Fecha", { exact: true }).fill(day(2));
  await row(1).getByLabel("Hasta").fill("Bariloche");
  await expect(row(3).getByLabel("Desde")).toHaveValue("Bariloche");
  await expect(row(3)).toContainText("Neuquén");
  await expect(page.locator('input[name="endDate"]')).toHaveValue(day(2));
  await page.getByLabel("Cliente o grupo").fill(name + " paseo");
  await page.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page).toHaveURL(/guardado=1/);
  await page.getByRole("link", { name: "Editar viaje", exact: true }).click();
  await expect(row(2).getByLabel("Paseo")).toBeChecked();
  await expect(row(2).getByLabel("Desde")).toHaveValue("Dina Huapi");
  await expect(row(2).getByLabel("Hora (opcional)", { exact: true })).toHaveValue("");
  await expect(row(2).getByLabel("Fecha", { exact: true })).toHaveValue(day(1).split("-").reverse().join("/"));
  await row(2).getByRole("button", { name: "Usar origen automático" }).click();
  await expect(row(2).getByLabel("Desde")).toHaveValue("Bariloche");
});
