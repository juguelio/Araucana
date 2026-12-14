import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test, type Page } from "@playwright/test";
import { createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * Orden de servicio por nave: un vuelo con dos naves da dos órdenes, cada una con su imprimir, su
 * Excel y su link para el chofer, y la recorrida se ordena desde la misma pantalla.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID().slice(0, 8);
const email = `orden-${suffix}@example.com`;
const password = `Test-${suffix}-orden`;
const day = "2031-03-14";
const naves = { a: { name: `Sprinter ${suffix}`, id: "", assignment: "" }, b: { name: `Master ${suffix}`, id: "", assignment: "" } };
// Del aeropuerto hacia el centro: Ana queda más cerca que Beto, y Beto más que Ceci.
const pasajeros = {
  ana: { firstName: "Ana", pickupName: "Hotel Ana", seats: 3, lat: -40.08, lng: -71.15, code: "" },
  beto: { firstName: "Beto", pickupName: "Mariano Moreno 829", seats: 2, lat: -40.12, lng: -71.3, code: "" },
  ceci: { firstName: "Ceci", pickupName: "Plaza Mayor", seats: 2, lat: -40.157, lng: -71.353, code: "" }
};
let flightId = "";
const chofer = `Rosa ${suffix}`;
const oficina = { enabled: false, label: "la sucursal", address: "Oficina de prueba 123", point: [-40.16, -71.36] };
let oficinaAnterior: { value: string; updatedBy: string | null } | null = null;

test.beforeAll(async () => {
  oficinaAnterior = await db.appSetting.findUnique({ where: { key: "airport.officePickup" }, select: { value: true, updatedBy: true } });
  await db.user.create({ data: { email: `chofer-${suffix}@example.com`, name: chofer, role: "DRIVER", isActive: true } });
  await db.user.create({ data: { email, name: "Admin orden", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const flight = await db.flight.create({ data: {
    number: `AR${1000 + Math.floor(Math.random() * 8999)}`, origin: "Aeroparque", direction: "DEPARTURE",
    scheduledAt: new Date(`${day}T15:15:00-03:00`), source: "MANUAL"
  } });
  flightId = flight.id;
  for (const nave of Object.values(naves)) {
    const vehicle = await db.vehicle.create({ data: { name: nave.name, seats: { create: Array.from({ length: 8 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
    nave.id = vehicle.id;
    nave.assignment = (await db.airportVehicleAssignment.create({ data: { flightId, vehicleId: vehicle.id } })).id;
  }
  for (const pasajero of Object.values(pasajeros)) {
    pasajero.code = `ARA-2603-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
    await db.reservation.create({ data: {
      code: pasajero.code, shortCode: createReservationShortCode(), bookingMode: "AIRPORT", status: "CONFIRMED",
      passengerCount: pasajero.seats, totalCents: pasajero.seats * 1000000, currency: "ARS",
      passenger: { create: { firstName: pasajero.firstName, lastName: suffix, email: "orden@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
      airportDetails: { create: {
        flightId, flightNumber: flight.number, direction: "DEPARTURE", serviceDate: new Date(`${day}T12:00:00-03:00`),
        pickupName: pasajero.pickupName, pickupLatitude: pasajero.lat, pickupLongitude: pasajero.lng
      } }
    } });
  }
});
test.afterAll(async () => {
  if (oficinaAnterior) {
    await db.appSetting.upsert({ where: { key: "airport.officePickup" }, create: { key: "airport.officePickup", ...oficinaAnterior }, update: oficinaAnterior });
  } else {
    await db.appSetting.deleteMany({ where: { key: "airport.officePickup" } });
  }
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  await db.payment.deleteMany({ where: { reservation: { code: { in: Object.values(pasajeros).map((pasajero) => pasajero.code) } } } });
  await db.appSetting.upsert({
    where: { key: "airport.officePickup" },
    create: { key: "airport.officePickup", value: JSON.stringify(oficina) },
    update: { value: JSON.stringify(oficina) }
  });
  await db.airportReservationDetails.updateMany({ where: { flightId }, data: { routePosition: null, assignmentId: null } });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

const orden = (page: Page, nave: string) => page.locator("section.orden-bloque").filter({ has: page.getByRole("heading", { name: new RegExp(nave) }) });
const nombres = async (page: Page, nave: string) =>
  (await orden(page, nave).locator("tbody tr[data-codigo] td:first-child").allInnerTexts()).map((texto) => texto.replace(/^\W*\d+\.\s*/, "").split(" ")[0]);

async function abrir(page: Page) {
  await page.goto(`/admin/aeropuerto/orden-de-servicio/ver?date=${day}&flight=${flightId}`);
  await expect(page.locator("section.orden-bloque")).toHaveCount(2);
}

test("un vuelo con dos naves da una orden por nave, repartida por capacidad en el orden de la recorrida", async ({ page }) => {
  await abrir(page);
  expect(await nombres(page, naves.a.name)).toEqual(["Ana"]);
  // Es una partida: la recorrida termina en el aeropuerto, así que arranca por la más lejana (Ceci).
  expect(await nombres(page, naves.b.name)).toEqual(["Ceci", "Beto"]);
  // Naves de 8 butacas venden 4 para el aeropuerto (las de menos de 26 dejan 4 para el equipaje).
  await expect(orden(page, naves.a.name).locator(".orden-inicio-recorrida")).toContainText(/Inicio de recorrida\s*\d{2}:\d{2}/);
  await expect(orden(page, naves.b.name).locator("tfoot")).toContainText(`Total OUT`);
  await expect(orden(page, naves.b.name).locator("tfoot")).toContainText(naves.b.name);

  for (const nave of [naves.a.name, naves.b.name]) {
    const bloque = orden(page, nave);
    await expect(bloque.getByRole("button", { name: "Imprimir" })).toBeVisible();
    await expect(bloque.getByRole("link", { name: "Descargar Excel" })).toBeVisible();
    await expect(bloque.getByRole("button", { name: "Copiar link" })).toBeVisible();
  }
  // El contacto usa el mismo botón verde «W» del listado de reservas, sin el texto «WhatsApp».
  const whatsapp = orden(page, naves.a.name).getByRole("link", { name: "Enviar WhatsApp a +5492944000000" });
  await expect(whatsapp).toHaveText("W");
  await expect(whatsapp).toHaveClass(/whatsapp-link/);
  await expect(whatsapp).toHaveAttribute("href", /wa\.me|whatsapp/);
  await expect(orden(page, naves.a.name)).not.toContainText("· WhatsApp");
  // Las opciones ya no están arriba para todo el día.
  await expect(page.locator(".orden-link-chofer")).toHaveCount(0);

  const excel = await orden(page, naves.b.name).getByRole("link", { name: "Descargar Excel" }).getAttribute("href");
  expect(excel).toContain(`vehicle=${naves.b.assignment}`);
  const respuesta = await page.request.get(excel!);
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-disposition"]).toContain(`master-${suffix.toLowerCase()}`);
  await page.screenshot({ path: "/tmp/araucana-orden-por-nave.png", fullPage: true });
});

test("las flechas reordenan la recorrida y queda guardada para el chofer", async ({ page }) => {
  await abrir(page);
  await orden(page, naves.b.name).getByRole("button", { name: `Bajar Ceci ${suffix}` }).click();
  await expect(orden(page, naves.b.name).getByText("Recorrida guardada.")).toBeVisible();
  const guardado = await db.airportReservationDetails.findMany({ where: { flightId, assignmentId: naves.b.assignment }, orderBy: { routePosition: "asc" }, include: { reservation: { select: { code: true } } } });
  expect(guardado.map((detalle) => detalle.reservation.code)).toEqual([pasajeros.beto.code, pasajeros.ceci.code]);

  await page.reload();
  expect(await nombres(page, naves.b.name)).toEqual(["Beto", "Ceci"]);
  await expect(orden(page, naves.b.name).getByRole("button", { name: "Orden sugerido" })).toBeVisible();
  await orden(page, naves.b.name).getByRole("button", { name: "Orden sugerido" }).click();
  await expect.poll(() => nombres(page, naves.b.name)).toEqual(["Ceci", "Beto"]);
});

test("la orden exporta al Excel el recorrido editado a mano", async ({ page }) => {
  await abrir(page);
  const bloque = orden(page, naves.b.name);
  await expect(bloque.getByText("Recorrido de Quique", { exact: true })).toHaveCount(0);
  await bloque.getByRole("button", { name: `Bajar Ceci ${suffix}` }).click();
  await expect(bloque.getByText("Recorrida guardada.")).toBeVisible();
  const paradas = [pasajeros.beto.pickupName, pasajeros.ceci.pickupName];

  const enlace = await bloque.getByRole("link", { name: "Descargar Excel" }).getAttribute("href");
  const respuesta = await page.request.get(enlace!);
  expect(respuesta.status()).toBe(200);
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await respuesta.body() as unknown as Parameters<typeof libro.xlsx.load>[0]);
  const exportadas: string[] = [];
  libro.getWorksheet("Orden de servicio")!.eachRow(fila => {
    if (paradas.includes(fila.getCell(4).text)) exportadas.push(fila.getCell(4).text);
  });
  expect(exportadas).toEqual(paradas);
});

test("arrastrar una fila cambia el orden, y soltarla en la otra nave la pasa a esa nave", async ({ page }) => {
  // Las dos órdenes tienen que entrar en pantalla: un arrastre HTML que tiene que hacer scroll a mitad de
  // camino no suelta en Chromium.
  await page.setViewportSize({ width: 1280, height: 1400 });
  await abrir(page);
  const b = orden(page, naves.b.name);
  await b.locator(`tr[data-codigo="${pasajeros.beto.code}"]`).dragTo(b.locator(`tr[data-codigo="${pasajeros.ceci.code}"]`), { targetPosition: { x: 20, y: 4 } });
  await expect.poll(() => nombres(page, naves.b.name)).toEqual(["Beto", "Ceci"]);
  // Que el primer cambio termine de guardarse antes de arrastrar otra vez.
  await expect(b.getByText("Recorrida guardada.")).toBeVisible();

  const a = orden(page, naves.a.name);
  await b.locator(`tr[data-codigo="${pasajeros.ceci.code}"]`).dragTo(a.locator(`tr[data-codigo="${pasajeros.ana.code}"]`), { targetPosition: { x: 20, y: 4 } });
  await expect.poll(() => nombres(page, naves.a.name)).toEqual(["Ceci", "Ana"]);
  await expect.poll(() => nombres(page, naves.b.name)).toEqual(["Beto"]);
  const ceci = await db.airportReservationDetails.findFirstOrThrow({ where: { reservation: { code: pasajeros.ceci.code } } });
  expect(ceci.assignmentId).toBe(naves.a.assignment);
});

test("el selector de vehículo pasa al pasajero al final de la otra recorrida", async ({ page }) => {
  await abrir(page);
  await orden(page, naves.a.name).getByLabel(`Vehículo de Ana ${suffix}`).selectOption(naves.b.assignment);
  await expect.poll(() => nombres(page, naves.b.name)).toEqual(["Ceci", "Beto", "Ana"]);
  // La nave que quedó vacía sigue en pantalla para poder volver a soltar gente.
  await expect(orden(page, naves.a.name)).toContainText("Sin pasajeros en este vehículo");
});

test("WhatsApp abre sólo la orden de la nave asignada al chofer", async ({ page, browser }) => {
  const driver = await db.user.findUniqueOrThrow({ where: { email: `chofer-${suffix}@example.com` } });
  await db.airportVehicleAssignment.update({ where: { id: naves.b.assignment }, data: { driverId: driver.id } });
  try {
    await abrir(page);
    const b = orden(page, naves.b.name);
    await b.getByRole("link", { name: `Cargar WhatsApp de ${chofer}` }).click();
    await page.getByLabel("WhatsApp del chofer").fill("2972 12-3456");
    await page.getByLabel("DNI", { exact: true }).fill("11111111");
    await page.getByLabel("Categoría de la licencia").fill("D3");
    await page.getByLabel("Vencimiento de la licencia").fill("2032-01-01");
    await page.getByLabel("Vencimiento del certificado").fill("2032-01-01");
    await page.getByRole("button", { name: "Guardar cuenta" }).click();
    await expect(page).toHaveURL(/notice=/);
    await abrir(page);
    const send = b.getByRole("link", { name: `Enviar por WhatsApp a ${chofer}` });
    const href = new URL((await send.getAttribute("href"))!);
    expect(href.origin + href.pathname).toBe("https://wa.me/5492972123456");
    await expect(orden(page, naves.a.name).getByRole("link", { name: /Enviar por WhatsApp/ })).toHaveCount(0);
    const publicPage = await browser.newPage();
    try {
      await publicPage.goto(href.searchParams.get("text")!.split("\n").at(-1)!);
      await expect(publicPage.locator("section.orden-bloque")).toHaveCount(1);
      await expect(publicPage.locator("section.orden-bloque")).toContainText(naves.b.name);
      const contacto = publicPage.getByRole("link", { name: "Enviar WhatsApp a +5492944000000" }).first();
      await expect(contacto).toBeVisible();
      const aviso = new URL((await contacto.getAttribute("href"))!);
      expect(aviso.origin + aviso.pathname).toBe("https://wa.me/5492944000000");
      expect(aviso.searchParams.get("text")).toBe("¡Hola! Somos de Araucana. Ya estamos afuera 😊");
    } finally {
      await publicPage.close();
    }
  } finally {
    await db.airportVehicleAssignment.update({ where: { id: naves.b.assignment }, data: { driverId: null } });
  }
});

test("el link copiado abre sólo la orden de esa nave, sin usuario", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await abrir(page);
  await orden(page, naves.a.name).getByRole("button", { name: "Copiar link" }).click();
  await expect(orden(page, naves.a.name).getByRole("button", { name: "Link copiado" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/orden\//);

  const anonimo = await browser.newContext();
  const chofer = await anonimo.newPage();
  await chofer.goto(link);
  await expect(chofer.locator("section.orden-bloque")).toHaveCount(1);
  await expect(chofer.locator("section.orden-bloque")).toContainText(`Ana ${suffix}`);
  await expect(chofer.locator("section.orden-bloque")).not.toContainText(`Beto ${suffix}`);
  await chofer.getByRole("button", { name: "Visualizar recorrido" }).click();
  await expect(chofer.locator(".recorrido-mapa-oficina")).toHaveAttribute("title", `Oficina · ${oficina.address} (inicio del recorrido)`);
  await expect(chofer.locator(".recorrido-mapa-parada")).toHaveText(["1"]);
  await anonimo.close();
});

test("cada orden tiene su «Vehículo y chofer», que abre el modal de la combi y vuelve a la orden", async ({ page }) => {
  await abrir(page);
  // Ya no hay un botón general que mandaba a «Salidas del día».
  await expect(page.getByRole("link", { name: "Asignar naves y choferes" })).toHaveCount(0);
  const b = orden(page, naves.b.name);
  const boton = b.getByRole("button", { name: /vehículo y chofer del/ });
  await expect(boton).toHaveText(`Vehículo y chofer: ${naves.b.name} · sin chofer`);
  await expect(orden(page, naves.a.name).getByRole("button", { name: /vehículo y chofer del/ })).toHaveText(`Vehículo y chofer: ${naves.a.name} · sin chofer`);

  await boton.click();
  const modal = page.getByRole("dialog", { name: /Combi del/ });
  const combi = modal.locator(".aero-combi-asignada").filter({ hasText: naves.b.name });
  await combi.getByText("Cambiar chofer").click();
  await expect(combi.getByRole("searchbox", { name: /Nave para/ })).toBeVisible();
  await combi.getByRole("searchbox", { name: /Chofer para/ }).fill(chofer);
  await combi.getByRole("radio", { name: new RegExp(chofer) }).check();
  await combi.getByRole("button", { name: "Guardar chofer" }).click();

  await expect(page.getByText("Chofer asignado a la combi.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/aeropuerto\/orden-de-servicio\/ver\?date=2031-03-14&flight=/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(orden(page, naves.b.name).getByRole("button", { name: /vehículo y chofer del/ })).toHaveText(`Vehículo y chofer: ${naves.b.name} · ${chofer}`);
  expect((await db.airportVehicleAssignment.findUniqueOrThrow({ where: { id: naves.b.assignment }, include: { driver: true } })).driver?.name).toBe(chofer);
  await page.screenshot({ path: "/tmp/araucana-orden-asignada.png", fullPage: true });
  await db.airportVehicleAssignment.update({ where: { id: naves.b.assignment }, data: { driverId: null } });
});

test("Imprimir de una orden deja sólo esa orden en el papel", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => undefined; });
  await abrir(page);
  await expect(page.locator(".orden-cabecera:visible").getByRole("heading", { name: "Orden de servicio" })).toBeVisible();
  await orden(page, naves.b.name).getByRole("button", { name: "Imprimir" }).click();
  await expect(page.getByRole("dialog", { name: "Vista previa de impresión" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const papel = page.locator(".service-print-only section.orden-bloque");
  await expect(papel).toHaveCount(1);
  await expect(papel).toBeVisible();
  await expect(papel).not.toContainText(naves.a.name);
  const cabecera = papel.locator(".orden-cabecera:visible");
  const titulo = cabecera.getByRole("heading", { name: "Orden de servicio" });
  await expect(titulo).toBeVisible();
  const fontSize = (el: Element) => Number.parseFloat(getComputedStyle(el).fontSize);
  expect(await titulo.evaluate(fontSize)).toBeGreaterThan(await cabecera.getByText("Traslados Aeropuerto Chapelco").evaluate(fontSize));
  await expect(papel.locator(".orden-nave")).toContainText(`Vehículo/interno: ${naves.b.name}`);
});

test("«Visualizar recorrido» muestra debajo de la orden el mapa con las paradas numeradas", async ({ page }) => {
  await abrir(page);
  const b = orden(page, naves.b.name);
  await b.getByRole("button", { name: "Visualizar recorrido" }).click();
  const mapa = b.getByRole("img", { name: /Mapa del recorrido/ });
  await expect(mapa).toBeVisible();
  // La oficina no ocupa un número de pasajero, incluso con el atajo del checkout apagado.
  await expect(b.locator(".recorrido-mapa-parada")).toHaveText(["1", "2"]);
  await expect(b.locator(".recorrido-mapa-aeropuerto")).toHaveCount(1);
  const marcaOficina = b.locator(".recorrido-mapa-oficina");
  await expect(marcaOficina).toHaveAttribute("title", `Oficina · ${oficina.address} (inicio del recorrido)`);
  await expect(b).toContainText(`La línea sale de la oficina (${oficina.address})`);
  // El primer vértice de la línea coincide con la oficina, no con el primer retiro.
  const primerVertice = await b.locator("path.leaflet-interactive").getAttribute("d");
  const posicionOficina = await marcaOficina.evaluate((element) => {
    const posicion = element.style.transform.match(/translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/)!;
    return `${posicion[1]} ${posicion[2]}`;
  });
  expect(primerVertice?.startsWith(`M${posicionOficina}L`)).toBe(true);
  await b.screenshot({ path: "/tmp/araucana-orden-mapa.png" });
  await b.getByRole("button", { name: "Ocultar recorrido" }).click();
  await expect(mapa).toHaveCount(0);
});

test("sin coordenadas de la oficina avisa que falta el tramo inicial", async ({ page }) => {
  await db.appSetting.update({ where: { key: "airport.officePickup" }, data: { value: JSON.stringify({ ...oficina, point: null }) } });
  await abrir(page);
  const b = orden(page, naves.b.name);
  await b.getByRole("button", { name: "Visualizar recorrido" }).click();
  await expect(b.getByRole("img", { name: /Mapa del recorrido/ })).toBeVisible();
  await expect(b).toContainText("Falta configurar su punto en el mapa para mostrar el tramo inicial.");
  await expect(b.locator(".recorrido-mapa-oficina")).toHaveCount(0);
  await expect(b.locator(".recorrido-mapa-parada")).toHaveText(["1", "2"]);
});

test("los arribos siguen saliendo del aeropuerto", async ({ page }) => {
  await db.flight.update({ where: { id: flightId }, data: { direction: "ARRIVAL" } });
  await db.airportReservationDetails.updateMany({ where: { flightId }, data: { direction: "ARRIVAL" } });
  try {
    await abrir(page);
    const b = orden(page, naves.b.name);
    await expect(b.locator("tbody tr[data-codigo]")).not.toHaveCount(0);
    await expect(page.locator(".orden-ventas-manuales tr:visible")).toHaveCount(0);
    await b.getByRole("button", { name: "Imprimir", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Vista previa de impresión" });
    const libres = preview.locator(".orden-ventas-manuales tr:visible");
    const slider = preview.getByRole("slider", { name: /Renglones en blanco IN/ });
    await expect(slider).toBeVisible();
    const automaticas = Number(await slider.inputValue());
    expect(automaticas).toBeGreaterThan(2);
    await expect(libres).toHaveCount(automaticas);
    await slider.press("ArrowLeft");
    await expect(libres).toHaveCount(automaticas - 1);
    await slider.press("Home");
    await expect(libres).toHaveCount(0);
    await preview.getByRole("button", { name: /Agrandar Renglones/ }).click();
    await expect(libres).toHaveCount(1);
    await preview.getByRole("button", { name: /Automático · Renglones/ }).click();
    await expect(libres).toHaveCount(automaticas);
    await preview.press("Escape");
    await page.getByRole("button", { name: "Imprimir las 2 órdenes" }).click();
    await expect(slider).toHaveCount(2);
    await preview.getByRole("button", { name: "Juntar seleccionadas" }).click();
    await expect(slider).toHaveCount(1);
    const juntas = Number(await slider.inputValue());
    expect(juntas).toBeLessThan(automaticas);
    expect(juntas).toBeGreaterThan(1);
    await expect(libres).toHaveCount(juntas);
    await slider.press("ArrowRight");
    await expect(libres).toHaveCount(juntas + 1);
    await page.evaluate(() => window.addEventListener("beforeprint", () => {
      document.body.dataset.filasImpresas = String(document.querySelectorAll(".service-print-output .orden-ventas-manuales tr:not([style*='display: none'])").length);
    }, { once: true }));
    const pdf = await page.pdf({ preferCSSPageSize: true });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1);
    await expect(page.locator("body")).toHaveAttribute("data-filas-impresas", String(juntas + 1));
    await preview.press("Escape");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".orden-ventas-manuales tr:visible")).toHaveCount(4);
    await page.emulateMedia({ media: "screen" });
    await expect(page.locator(".orden-ventas-manuales tr:visible")).toHaveCount(0);
    await b.getByRole("button", { name: "Visualizar recorrido" }).click();
    await expect(b.locator(".recorrido-mapa-aeropuerto")).toHaveAttribute("title", "Aeropuerto Chapelco (inicio del recorrido)");
    await expect(b.locator(".recorrido-mapa-oficina")).toHaveCount(0);
    await expect(b).toContainText("la línea sale del aeropuerto");
  } finally {
    await db.flight.update({ where: { id: flightId }, data: { direction: "DEPARTURE" } });
    await db.airportReservationDetails.updateMany({ where: { flightId }, data: { direction: "DEPARTURE" } });
  }
});

test("desde el panel se registra un cobro con tarjeta y se marca su casillero al imprimir", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await abrir(page);
  const a = orden(page, naves.a.name);
  const selector = a.getByRole("combobox", { name: `Forma de pago de Ana ${suffix}` });
  await expect(selector).toHaveValue("");
  await expect(selector.locator("option")).toHaveText(["Sin indicar", "Efectivo", "Transferencia", "Tarjeta"]);
  const casilleros = a.locator(".orden-forma-pago-casillero");
  await a.getByRole("button", { name: "Imprimir", exact: true }).click();
  const vistaPrevia = page.getByRole("dialog", { name: "Vista previa de impresión" });
  await expect(vistaPrevia.locator('abbr[title="Tarjeta"]')).toHaveText("TJ");
  await expect(vistaPrevia.locator('abbr[title="Tarjeta"]')).toBeVisible();
  await vistaPrevia.press("Escape");
  await page.emulateMedia({ media: "print" });
  await expect(selector).toBeHidden();
  await expect(casilleros.first()).toBeVisible();
  await expect(casilleros).toHaveText(["", "", ""]);
  await page.emulateMedia({ media: "screen" });

  await selector.selectOption("Tarjeta");
  await a.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(a.getByRole("status")).toHaveText("Cobro registrado.");
  await expect(selector).toHaveValue("Tarjeta");
  const reserva = await db.reservation.findUniqueOrThrow({ where: { code: pasajeros.ana.code }, include: { payment: true } });
  expect(reserva.status).toBe("CONFIRMED");
  expect(reserva.payment).toMatchObject({ method: "Tarjeta", status: "APPROVED", amountCents: reserva.totalCents });

  await page.reload();
  await expect(selector).toHaveValue("Tarjeta");
  await page.emulateMedia({ media: "print" });
  await expect(casilleros).toHaveText(["", "", "✓"]);
  await expect(casilleros.first()).toBeVisible();
  await page.screenshot({ path: "/tmp/araucana-orden-forma-pago-impresa.png", fullPage: true });
  await page.emulateMedia({ media: "screen" });

  // La descarga lee el método guardado, igual que el papel.
  const respuesta = await page.request.get((await a.getByRole("link", { name: "Descargar Excel" }).getAttribute("href"))!);
  expect(respuesta.status()).toBe(200);
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await respuesta.body() as unknown as Parameters<typeof libro.xlsx.load>[0]);
  let metodoExcel = "";
  libro.getWorksheet("Orden de servicio")!.eachRow((fila) => {
    if (String(fila.getCell(1).value).includes(`Ana ${suffix}`)) metodoExcel = String(fila.getCell(8).value);
  });
  expect(metodoExcel).toBe("[ ] Efectivo\n[ ] Transferencia\n[x] Tarjeta");

  await a.getByRole("button", { name: "Copiar link" }).click();
  await expect(a.getByRole("button", { name: "Link copiado" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const anonimo = await browser.newContext();
  try {
    const chofer = await anonimo.newPage();
    await chofer.goto(link);
    await expect(chofer.locator(".orden-forma-pago-casillero")).toHaveText(["", "", "✓"]);
    await expect(chofer.getByRole("combobox", { name: /Forma de pago/ })).toHaveCount(0);
    await chofer.getByRole("button", { name: "Imprimir", exact: true }).click();
    const papelChofer = chofer.getByRole("dialog", { name: "Vista previa de impresión" });
    await expect(papelChofer.locator(".orden-forma-pago-casillero")).toHaveText(["", "", "✓"]);
    await expect(papelChofer.locator(".orden-acciones")).toHaveCount(0);
  } finally {
    await anonimo.close();
  }

  await selector.selectOption("");
  await a.getByRole("button", { name: "Guardar método" }).click();
  await expect(selector).toHaveValue("");
  await expect.poll(async () => (await db.payment.findUnique({ where: { reservationId: reserva.id } }))?.method).toBeNull();
  await expect(casilleros).toHaveText(["", "", ""]);
});

test("el chofer registra la transferencia en dólares y administración copia los datos del pasajero", async ({ page, context, browser }) => {
  const driver = await db.user.create({ data: { email: `cobro-${suffix}@example.com`, role: "DRIVER", name: "Chofer de cobro" } });
  await db.airportVehicleAssignment.update({ where: { id: naves.a.assignment }, data: { driverId: driver.id } });
  const anonimo = await browser.newContext();
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await abrir(page);
    const a = orden(page, naves.a.name);
    for (const [campo, valor] of [["nombre", `Ana ${suffix}`], ["teléfono", "+5492944000000"]]) {
      await a.getByRole("button", { name: `Copiar ${campo} de pasajero: ${valor}` }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(valor);
    }
    await a.getByRole("button", { name: /Copiar link/ }).click();
    await expect(a.getByRole("button", { name: "Link copiado" })).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    const hoja = await anonimo.newPage();
    await hoja.goto(url);
    const medios = hoja.getByRole("combobox", { name: `Forma de pago de Ana ${suffix}` });
    await expect(medios.locator("option")).toHaveText(["Sin indicar", "Efectivo", "Transferencia"]);
    await medios.selectOption("Transferencia");
    await hoja.getByRole("radiogroup", { name: `Moneda recibida de Ana ${suffix}` }).getByRole("radio", { name: /USD/ }).check();
    const registrar = hoja.getByRole("button", { name: "Registrar cobro" });
    await expect(registrar).toBeDisabled();
    await hoja.getByRole("textbox", { name: `Importe recibido de Ana ${suffix} en USD` }).fill("10,25");
    await registrar.click();
    await expect(hoja.locator('.orden-bloque tbody [data-columna="Pago"]')).toContainText(/Pagado US\$\s*10,25/);
    await expect(hoja.getByRole("button", { name: "Registrar cobro" })).toHaveCount(0);
    await page.reload();
    await expect(a.locator('tbody [data-columna="Pago"]')).toContainText(/Pagado US\$\s*10,25/);
    expect(await db.reservation.findUniqueOrThrow({ where: { code: pasajeros.ana.code }, include: { payment: true } }))
      .toMatchObject({ currency: "ARS", totalCents: 3000000, payment: {
        provider: "MANUAL", method: "Transferencia", status: "APPROVED", currency: "USD", amountCents: 1025, appliedCents: 3000000
      } });
  } finally {
    await anonimo.close();
    await db.airportVehicleAssignment.update({ where: { id: naves.a.assignment }, data: { driverId: null } });
  }
});

test("actualiza un cobro externo sin recargar la orden ni conservar un borrador viejo", async ({ page }) => {
  await abrir(page);
  const fila = orden(page, naves.a.name);
  const selector = fila.getByRole("combobox", { name: `Forma de pago de Ana ${suffix}` });
  await selector.selectOption("Transferencia");
  const reserva = await db.reservation.findUniqueOrThrow({ where: { code: pasajeros.ana.code } });
  await db.payment.create({ data: {
    reservationId: reserva.id, method: "Efectivo", status: "APPROVED", provider: "MANUAL",
    amountCents: reserva.totalCents, currency: "ARS"
  } });
  await expect(selector).toHaveValue("Efectivo", { timeout: 5_000 });
  await expect(fila.getByRole("button", { name: "Guardar método" })).toBeDisabled();
});

test("cargar transferencia conserva el pago aprobado y sus datos", async ({ page }) => {
  const reserva = await db.reservation.findUniqueOrThrow({ where: { code: pasajeros.ana.code } });
  await db.payment.create({ data: {
    reservationId: reserva.id, method: "Efectivo", status: "APPROVED", provider: "MANUAL",
    amountCents: reserva.totalCents, currency: "ARS", externalRef: "Referencia previa"
  } });
  await abrir(page);
  const selector = orden(page, naves.a.name).getByRole("combobox", { name: `Forma de pago de Ana ${suffix}` });
  await selector.selectOption("Transferencia");
  await orden(page, naves.a.name).getByRole("button", { name: "Guardar método" }).click();
  await expect(orden(page, naves.a.name).getByRole("status")).toHaveText("Forma de pago guardada.");
  await expect(selector).toHaveValue("Transferencia");
  expect(await db.payment.findUniqueOrThrow({ where: { reservationId: reserva.id } })).toMatchObject({
    method: "Transferencia", status: "APPROVED", amountCents: reserva.totalCents,
    provider: "MANUAL", currency: "ARS", externalRef: "Referencia previa"
  });
  await expect(orden(page, naves.a.name).locator(".orden-forma-pago-casillero")).toHaveText(["", "✓", ""]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(selector).toBeVisible();
  await orden(page, naves.a.name).screenshot({ path: "/tmp/araucana-orden-forma-pago-celular.png" });
});

test("optimiza oficina → retiros → aeropuerto igual en panel, Excel y enlace del chofer", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const vuelo = await db.flight.create({ data: {
    number: `OPT${suffix}`, origin: "Aeroparque", direction: "DEPARTURE", scheduledAt: new Date(`${day}T15:15:00-03:00`), source: "MANUAL"
  } });
  const puntos = [
    { firstName: "Oeste", lat: -40.165, lng: -71.365 },
    { firstName: "Este", lat: -40.15, lng: -71.337 },
    { firstName: "Oficina", lat: oficina.point[0], lng: oficina.point[1] },
    { firstName: "Sin punto", lat: null, lng: null }
  ];
  for (const p of puntos) {
    await db.reservation.create({ data: {
      code: `ARA-OPT-${randomUUID().replaceAll("-", "")}`, shortCode: createReservationShortCode(),
      bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: 1, totalCents: 1000000, currency: "ARS",
      passenger: { create: { firstName: p.firstName, lastName: suffix, email: "opt@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
      airportDetails: { create: {
        flightId: vuelo.id, flightNumber: vuelo.number, direction: "DEPARTURE", serviceDate: new Date(`${day}T12:00:00-03:00`),
        pickupName: p.firstName, pickupLatitude: p.lat, pickupLongitude: p.lng
      } }
    } });
  }
  await page.goto(`/admin/aeropuerto/orden-de-servicio/ver?date=${day}&flight=${vuelo.id}`);
  const filas = page.locator(".orden-tabla tbody tr[data-codigo] td:first-child");
  const esperado = ["Oficina", "Oeste", "Este", "Sin punto"].map((nombre) => `${nombre} ${suffix}`);
  await expect(filas).toContainText(esperado);
  await page.getByRole("button", { name: "Visualizar recorrido" }).click();
  await expect(page.locator(".recorrido-mapa-parada")).toHaveText(["1", "2", "3"]);
  await expect(page.locator(".recorrido-mapa-parada").first()).toHaveAttribute("title", /1\. Oficina/);
  await expect(page.locator(".recorrido-mapa-oficina")).toBeVisible();
  await expect(page.getByText("Línea punteada orientativa entre los puntos", { exact: false })).toBeVisible();
  await expect(page.locator(".recorrido-mapa-sin-ubicar")).toContainText("Sin punto");

  const respuesta = await page.request.get((await page.getByRole("link", { name: "Descargar Excel" }).getAttribute("href"))!);
  expect(respuesta.status()).toBe(200);
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await respuesta.body() as unknown as Parameters<typeof libro.xlsx.load>[0]);
  const nombresExcel: string[] = [];
  libro.getWorksheet("Orden de servicio")!.eachRow((fila) => {
    const nombre = String(fila.getCell(1).value ?? "");
    if (esperado.includes(nombre)) nombresExcel.push(nombre);
  });
  expect(nombresExcel).toEqual(esperado);

  await page.getByRole("button", { name: "Copiar link" }).click();
  await expect(page.getByRole("button", { name: "Link copiado" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const anonimo = await browser.newContext();
  try {
    const chofer = await anonimo.newPage();
    await chofer.goto(link);
    await expect(chofer.locator(".orden-tabla tbody tr td:first-child")).toContainText(esperado);
  } finally {
    await anonimo.close();
  }
});

test("sincroniza altas, cobros, cupos y cancelaciones sin recargar las tres pantallas", async ({ page, browser }) => {
  const fecha = "2031-03-18";
  const apellido = `Sync${suffix}`;
  const vuelo = await db.flight.create({ data: {
    number: "AR" + Math.floor(1000 + Math.random() * 8000), origin: "Aeroparque", direction: "ARRIVAL",
    scheduledAt: new Date(`${fecha}T15:15:00-03:00`), source: "MANUAL",
    assignments: { create: { vehicleId: naves.a.id } }
  } });
  const otro = await db.flight.create({ data: {
    number: vuelo.number.replace("AR", "JA"), origin: "Aeroparque", direction: "ARRIVAL",
    scheduledAt: new Date(`${fecha}T18:15:00-03:00`), source: "MANUAL"
  } });
  const tablero = await browser.newPage();
  const listado = await browser.newPage();
  const codigo = `ARA-SYNC-${suffix}`;
  try {
    for (const otra of [tablero, listado]) {
      expect((await otra.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    }
    const abrirVista = async (vista: Page, ruta: string) => {
      const conectado = vista.waitForResponse(r => r.url().endsWith("/api/orden/cambios") && r.ok());
      await vista.goto(ruta);
      await conectado;
    };
    await abrirVista(page, `/admin/aeropuerto/orden-de-servicio/ver?date=${fecha}&flight=${vuelo.id}`);
    await abrirVista(tablero, `/admin/aeropuerto?date=${fecha}`);
    await abrirVista(listado, `/admin/reservas?q=${apellido}`);
    const tarjeta = tablero.locator(`#vuelo-${vuelo.id}`);
    const pax = tarjeta.locator(".flight-pax strong");
    const libres = tarjeta.locator(".flight-disponibles");
    const pasajeros = page.locator(".orden-pasajeros:visible");
    await expect(libres).toHaveText("4 lugares libres");
    await expect(pasajeros).toContainText("Pasajeros IN 0");
    const navegaciones: string[] = [];
    for (const vista of [page, tablero, listado]) vista.on("request", r => {
      if (r.isNavigationRequest()) navegaciones.push(r.url());
    });
    const reserva = await db.reservation.create({ data: {
      code: codigo, shortCode: createReservationShortCode(), bookingMode: "AIRPORT", status: "CONFIRMED",
      passengerCount: 2, totalCents: 2000000, currency: "ARS",
      passenger: { create: { firstName: "Luz", lastName: apellido, email, phone: "", documentType: "DNI", documentId: "30111222" } },
      airportDetails: { create: { flightId: vuelo.id, flightNumber: vuelo.number, direction: "ARRIVAL",
        serviceDate: new Date(`${fecha}T00:00:00-03:00`), pickupName: "Hotel Luz" } }
    } });
    await expect(pasajeros).toContainText("Pasajeros IN 2");
    await expect(pax).toHaveText("2");
    await expect(libres).toHaveText("2 lugares libres");
    await expect(listado.locator(".reservas-fila-nombre")).toContainText(apellido);
    await db.payment.create({ data: { reservationId: reserva.id, status: "APPROVED", provider: "MANUAL",
      method: "Efectivo", amountCents: reserva.totalCents, currency: "ARS" } });
    await expect(tarjeta.locator(".flight-saldo")).toContainText("1 reserva pagada");
    await expect(page.getByRole("combobox", { name: /Forma de pago de Luz/ })).toHaveValue("Efectivo");
    await expect(listado.locator(".reservas-fila-estado")).toContainText("Pagada");
    await db.reservation.update({ where: { id: reserva.id }, data: { passengerCount: 3 } });
    await expect(libres).toHaveText("1 lugar libre");
    await expect(pasajeros).toContainText("Pasajeros IN 3");
    await db.seat.create({ data: { vehicleId: naves.a.id, number: "9", row: 9, column: 1 } });
    await expect(libres).toHaveText("2 lugares libres");
    await db.reservation.update({ where: { id: reserva.id }, data: { status: "CANCELLED" } });
    await expect(pax).toHaveText("0");
    await expect(libres).toHaveText("5 lugares libres");
    await expect(pasajeros).toContainText("Pasajeros IN 0");
    await db.reservation.update({ where: { id: reserva.id }, data: { status: "CONFIRMED" } });
    await expect(pasajeros).toContainText("Pasajeros IN 3");
    await expect(libres).toHaveText("2 lugares libres");
    const otroPax = tablero.locator(`#vuelo-${otro.id} .flight-pax strong`);
    await db.airportReservationDetails.update({ where: { reservationId: reserva.id }, data: { flightId: otro.id, flightNumber: otro.number } });
    await expect(otroPax).toHaveText("3");
    await expect(libres).toHaveText("5 lugares libres");
    await expect(pasajeros).toContainText("Pasajeros IN 0");
    await db.airportReservationDetails.update({ where: { reservationId: reserva.id }, data: { flightId: vuelo.id, flightNumber: vuelo.number } });
    await expect(otroPax).toHaveText("0");
    await expect(pasajeros).toContainText("Pasajeros IN 3");
    await expect(libres).toHaveText("2 lugares libres");
    expect(navegaciones).toEqual([]);
  } finally {
    await tablero.close();
    await listado.close();
    await db.seat.deleteMany({ where: { vehicleId: naves.a.id, number: "9" } });
    await db.reservation.deleteMany({ where: { code: codigo } });
    await db.flight.deleteMany({ where: { id: { in: [vuelo.id, otro.id] } } });
  }
});
