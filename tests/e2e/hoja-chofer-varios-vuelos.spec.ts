import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { createReservationCode, createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * En Aeropuerto, «Hoja del chofer» abre un modal donde se eligen las órdenes del día —una por vuelo, o
 * una por combi en las recorridas que salen con varias— y permite armar las hojas en la vista previa.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID().slice(0, 8);
const email = `hoja-${suffix}@example.com`;
const password = `Test-${suffix}-hoja`;
const day = "2031-04-09";
let driverId: string;
const vuelos: Array<{ id: string; number: string; hour: string }> = [
  { id: "", number: `AR${1000 + Math.floor(Math.random() * 3000)}`, hour: "09:10" },
  { id: "", number: `AR${4000 + Math.floor(Math.random() * 3000)}`, hour: "13:40" },
  { id: "", number: `AR${7000 + Math.floor(Math.random() * 2999)}`, hour: "18:20" },
  { id: "", number: `FO${1000 + Math.floor(Math.random() * 3000)}`, hour: "19:30" }
];

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin hoja", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const driver = await db.user.create({ data: { email: `chofer-hoja-${suffix}@example.com`, name: `Chofer ${suffix}`, role: "DRIVER" } });
  driverId = driver.id;
  const vehicle = await db.vehicle.create({ data: { name: `Sprinter ${suffix}`, seats: { create: Array.from({ length: 19 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  for (const [indice, vuelo] of vuelos.entries()) {
    const direction = indice === 3 ? "ARRIVAL" : "DEPARTURE";
    const flight = await db.flight.create({ data: {
      number: vuelo.number, airline: "AR", origin: "Aeroparque", direction, source: "MANUAL", status: "SCHEDULED",
      scheduledAt: new Date(`${day}T${vuelo.hour}:00-03:00`)
    } });
    vuelo.id = flight.id;
    await db.airportVehicleAssignment.create({ data: { flightId: flight.id, vehicleId: vehicle.id, driverId: driver.id } });
    if (indice === 1 || indice === 3) continue; // Un OUT y un IN para vender en el aeropuerto.
    for (const nombre of ["Ana", "Beto", "Ceci"]) {
      await db.reservation.create({ data: {
        code: `ARA-2604-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`, shortCode: createReservationShortCode(),
        bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: 2, totalCents: 2000000, currency: "ARS",
        passenger: { create: { firstName: nombre, lastName: `${vuelo.number} ${suffix}`, email: "hoja@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
        airportDetails: { create: {
          flightId: flight.id, flightNumber: flight.number, direction: "DEPARTURE", serviceDate: new Date(`${day}T12:00:00-03:00`),
          pickupName: `Hotel ${nombre}`, pickupLatitude: -40.15, pickupLongitude: -71.35
        } }
      } });
    }
  }
});
// Dos partidas llenas que se coordinan juntas, cada una con su trafic, y gente de dos zonas en cada vuelo.
const recorrida: Array<{ id: string; number: string; hour: string; nave: string }> = [
  { id: "", number: `JA${1000 + Math.floor(Math.random() * 4000)}`, hour: "21:00", nave: `Trafic Centro ${suffix}` },
  { id: "", number: `JA${5000 + Math.floor(Math.random() * 4999)}`, hour: "21:20", nave: `Trafic Lago ${suffix}` }
];

test.beforeAll(async () => {
  const grupo = `grupo-${suffix}`;
  for (const [indice, vuelo] of recorrida.entries()) {
    const nave = await db.vehicle.create({ data: { name: vuelo.nave, seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
    const flight = await db.flight.create({ data: {
      number: vuelo.number, airline: "JA", origin: "Aeroparque", direction: "DEPARTURE", source: "MANUAL", status: "SCHEDULED",
      scheduledAt: new Date(`${day}T${vuelo.hour}:00-03:00`), pickupGroupId: grupo
    } });
    vuelo.id = flight.id;
    await db.airportVehicleAssignment.create({ data: { flightId: flight.id, vehicleId: nave.id } });
    // 8 lugares por vuelo: 16 en total no entran en una trafic de 8 (12 butacas menos 4 de equipaje).
    for (const [n, [latitude, longitude]] of [[-40.157, -71.353], [-40.158, -71.352], [-40.18, -71.45], [-40.181, -71.449]].entries()) {
      await db.reservation.create({ data: {
        code: createReservationCode(), shortCode: createReservationShortCode(),
        bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: 2, totalCents: 2000000, currency: "ARS",
        passenger: { create: { firstName: `P${indice}${n}`, lastName: suffix, email: "hoja@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
        airportDetails: { create: {
          flightId: flight.id, flightNumber: flight.number, direction: "DEPARTURE", serviceDate: new Date(`${day}T12:00:00-03:00`),
          pickupName: `Hotel ${n}`, pickupLatitude: latitude, pickupLongitude: longitude
        } }
      } });
    }
  }
});
// Un arribo de la noche, sin combi: es el IN que después hace una de las trafics de la recorrida.
const arribo = { id: "", number: `AR${2000 + Math.floor(Math.random() * 6000)}`, hour: "22:40" };

test.beforeAll(async () => {
  const flight = await db.flight.create({ data: {
    number: arribo.number, airline: "AR", origin: "Aeroparque", direction: "ARRIVAL", source: "MANUAL", status: "SCHEDULED",
    scheduledAt: new Date(`${day}T${arribo.hour}:00-03:00`)
  } });
  arribo.id = flight.id;
  await db.reservation.create({ data: {
    code: `ARA-2604-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`, shortCode: createReservationShortCode(),
    bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: 3, totalCents: 3000000, currency: "ARS",
    passenger: { create: { firstName: "Ivo", lastName: suffix, email: "hoja@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
    airportDetails: { create: {
      flightId: flight.id, flightNumber: flight.number, direction: "ARRIVAL", serviceDate: new Date(`${day}T12:00:00-03:00`),
      pickupName: "Hotel Ivo", pickupLatitude: -40.157, pickupLongitude: -71.353
    } }
  } });
});
test.afterAll(async () => { await db.$disconnect(); });

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

test("incluye los cuatro vuelos asignados aunque un OUT y un IN estén vacíos", async ({ page }) => {
  await page.goto(`/admin/aeropuerto?date=${day}&agrupar=chofer`);
  const jornada = page.locator(`details[aria-label="Chofer ${suffix}"]`);
  await expect(jornada.locator(".flight-card")).toHaveCount(4);
  for (const vuelo of [vuelos[1], vuelos[3]]) {
    const card = jornada.locator(`#vuelo-${vuelo.id}`);
    await expect(card.locator(".flight-pax strong")).toHaveText("0");
    await expect(card.getByRole("button", { name: `Hoja del chofer del ${vuelo.number}` })).toBeVisible();
  }
  const href = await jornada.getByRole("link", { name: /Imprimir IN\/OUT/ }).getAttribute("href");
  await page.goto(href!);
  const previa = page.getByRole("dialog", { name: "Vista previa de impresión" });
  const inVacio = previa.locator(".orden-bloque").filter({ hasText: vuelos[3].number });
  const ajuste = previa.getByRole("slider", { name: /Renglones en blanco IN/ });
  await expect(ajuste).toBeVisible();
  const cantidad = Number(await ajuste.inputValue());
  expect(cantidad).toBeGreaterThan(4);
  await expect(inVacio.locator(".orden-ventas-manuales tr:visible")).toHaveCount(cantidad);
  await previa.getByRole("button", { name: "Cerrar" }).click();
  await page.emulateMedia({ media: "print" });
  const ordenes = page.locator("section.orden-bloque:visible");
  await expect(ordenes).toHaveCount(4);
  for (const vuelo of [vuelos[1], vuelos[3]]) {
    const orden = ordenes.filter({ has: page.getByRole("heading", { name: new RegExp(vuelo.number) }) });
    await expect(orden.locator(".orden-ventas-manuales tr:visible")).toHaveCount(4);
    await expect(orden.locator(".orden-pasajeros:visible")).toContainText(/Pasajeros (IN|OUT) 0/);
  }
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(4);

  await page.emulateMedia({ media: "screen" });
  const imprimir = page.getByRole("button", { name: "Imprimir las 4 órdenes" });
  const hojas = page.getByRole("dialog", { name: "Vista previa de impresión" }).locator(".orden-bloque");
  await imprimir.click();
  await expect(hojas).toHaveCount(4);
  const desdeAeropuerto = await hojas.allTextContents();

  await page.goto(`/admin/choferes/${driverId}/ordenes?fecha=${day}`);
  await expect(page.getByRole("button", { name: "Visualizar recorrido" })).toHaveCount(2);
  await expect(page.getByRole("group", { name: "Qué órdenes imprimir" })).toHaveCount(0);
  await imprimir.click();
  const preview = page.getByRole("dialog", { name: "Vista previa de impresión" });
  await expect(preview.locator(".driver-print-sheet")).toHaveCount(4);
  await expect(hojas).toHaveText(desdeAeropuerto);
});

test("«Hoja del chofer» permite editar las hojas en la vista previa antes de imprimir", async ({ page, context }, info) => {
  await page.goto(`/admin/aeropuerto?date=${day}`);
  const [, , c] = vuelos.map((vuelo) => page.locator(`#vuelo-${vuelo.id}`));
  // Ya no hay casilla «Juntar» en las tarjetas.
  await expect(page.getByLabel(/para la hoja del chofer/)).toHaveCount(0);

  await c.getByRole("button", { name: `Hoja del chofer del ${vuelos[2].number}` }).click();
  const modal = page.getByRole("dialog", { name: `Hoja del chofer · ${vuelos[2].number}` });
  const check = modal.getByRole("checkbox").first();
  await expect(check).toHaveCSS("width", "20px");
  await expect(check).toHaveCSS("height", "20px");
  const gap = await check.evaluate(input => input.nextElementSibling!.getBoundingClientRect().left - input.getBoundingClientRect().right);
  expect(gap).toBeCloseTo(10, 0);
  // Viene marcado sólo el vuelo propio: la hoja es la de ese vuelo.
  await expect(modal.getByRole("checkbox", { name: new RegExp(vuelos[2].number) })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: new RegExp(vuelos[0].number) })).not.toBeChecked();
  await expect(modal.getByRole("link", { name: "Abrir hoja del chofer" })).toHaveAttribute("href", `/admin/aeropuerto/orden-de-servicio/ver?date=${day}&flight=${vuelos[2].id}`);

  await modal.getByRole("checkbox", { name: new RegExp(vuelos[0].number) }).check();
  // En el orden del día, no en el que se marcaron.
  const juntos = `/admin/aeropuerto/orden-de-servicio/ver?date=${day}&ordenes=${vuelos[0].id}%7E%2C${vuelos[2].id}%7E&imprimir=1`;
  await expect(modal.getByRole("link", { name: "Abrir hoja del chofer (2 órdenes)" })).toHaveAttribute("href", juntos);
  await page.screenshot({ path: "/tmp/araucana-hoja-marcar.png" });

  await context.addInitScript(() => {
    (window as unknown as { impresiones: number }).impresiones = 0;
    window.print = () => { (window as unknown as { impresiones: number }).impresiones += 1; };
  });
  const [hoja] = await Promise.all([context.waitForEvent("page"), modal.getByRole("link", { name: "Abrir hoja del chofer (2 órdenes)" }).click()]);
  await hoja.waitForLoadState();
  await expect(hoja.locator("section.orden-bloque")).toHaveCount(2);
  await expect(hoja.locator("section.orden-bloque").nth(0)).toContainText(vuelos[0].number);
  await expect(hoja.locator("section.orden-bloque").nth(1)).toContainText(vuelos[2].number);
  await expect(hoja.locator("section.orden-bloque")).not.toContainText([vuelos[1].number]);
  const imprimir = hoja.getByRole("button", { name: "Imprimir las 2 órdenes" });
  await expect(imprimir).toBeVisible();
  await expect(hoja.getByRole("group", { name: "Qué órdenes imprimir" })).toHaveCount(0);
  await imprimir.click();
  const preview = hoja.getByRole("dialog", { name: "Vista previa de impresión" });
  const papel = preview.locator(".driver-print-sheet");
  const ajustes = preview.getByRole("complementary", { name: "Ajustes de impresión" });
  const confirmar = preview.getByRole("button", { name: "Imprimir ahora" });
  await expect(preview).toBeVisible();
  await expect(papel.locator(".orden-bloque > .orden-cabecera:visible")).toHaveCount(2);
  expect((await ajustes.boundingBox())!.x).toBeGreaterThan((await papel.first().boundingBox())!.x);
  await expect(papel.first()).toContainText(vuelos[0].number);
  await expect(papel.nth(1)).toContainText(vuelos[2].number);
  expect(await hoja.evaluate(() => (window as unknown as { impresiones: number }).impresiones)).toBe(0);

  const letras = ajustes.getByRole("region", { name: "Tamaños de letra" });
  const encabezado = [
    ["Título principal", "27", ".orden-bloque .orden-titulo", "36px"],
    ["Título del servicio", "18", ".orden-bloque-titulo", "24px"],
    ["Textos del encabezado y fecha", "12", ".orden-subtitulo", "16px"]
  ] as const;
  const columnas = [
    ["Títulos de columnas", "12", ".orden-tabla thead th", "16px"],
    ["Nombre del pasajero", "15", 'td[data-columna="Pasajero"]', "20px"],
    ["Cantidad", "9", 'td[data-columna="Cant"]', "12px"],
    ["Alojamiento o parada", "18", 'td[data-columna="Alojamiento"]', "24px"],
    ["Pago", "15", 'td[data-columna="Pago"]', "20px"],
    ["Teléfono", "18", 'td[data-columna="Contacto"]', "24px"],
    ["Forma de pago", "12", ".orden-forma-pago", "16px"]
  ] as const;
  await letras.getByText("Encabezado", { exact: true }).click();
  const tituloSlider = letras.getByRole("slider", { name: "Título principal, deslizador", exact: true });
  await expect(tituloSlider).toHaveValue("14");
  await tituloSlider.press("ArrowRight");
  await expect(tituloSlider).toHaveValue("15");
  await expect(letras.getByRole("spinbutton", { name: "Título principal", exact: true })).toHaveValue("15");
  await expect(papel.first().locator(".orden-bloque .orden-titulo")).toHaveCSS("font-size", "20px");
  for (const [label, valor] of encabezado) await letras.getByRole("spinbutton", { name: label, exact: true }).fill(valor);
  await letras.getByText("Columnas", { exact: true }).click();
  for (const [label, valor] of columnas) {
    await letras.getByRole("spinbutton", { name: label, exact: true }).fill(valor);
    await expect(letras.getByRole("slider", { name: `${label}, deslizador`, exact: true })).toHaveValue(valor);
  }
  for (const [, , selector, tamaño] of [...encabezado, ...columnas]) {
    await expect(papel.first().locator(selector).first()).toHaveCSS("font-size", tamaño);
  }

  await hoja.emulateMedia({ media: "print" });
  await hoja.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const papelImpreso = hoja.locator(".service-print-only .driver-print-sheet").first();
  for (const [, , selector, tamaño] of [...encabezado, ...columnas]) {
    await expect(papelImpreso.locator(selector).first()).toHaveCSS("font-size", tamaño);
  }
  await hoja.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await hoja.emulateMedia({ media: null });
  await hoja.screenshot({ path: info.outputPath("vista-previa.png") });
  const pdf = await hoja.pdf({ preferCSSPageSize: true, printBackground: true });
  const paginas = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(paginas).toBe(2);

  const hojaDelSegundoVuelo = ajustes.getByRole("combobox", { name: new RegExp(vuelos[2].number) });
  await hojaDelSegundoVuelo.selectOption("1");
  await expect(papel).toHaveCount(1);
  await expect(papel).toContainText(vuelos[2].number);
  const pdfJuntas = await hoja.pdf({ preferCSSPageSize: true, printBackground: true, path: info.outputPath("ordenes-juntas.pdf") });
  expect((pdfJuntas.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  await letras.getByRole("button", { name: "Restaurar tamaño de Teléfono", exact: true }).click();
  await expect(papel.locator('td[data-columna="Contacto"]').first()).toHaveCSS("font-size", "9.5px");
  await expect(papel.locator('td[data-columna="Pasajero"]').first()).toHaveCSS("font-size", "20px");
  await letras.getByRole("button", { name: "Restaurar tamaños" }).click();
  await expect(papel).toHaveCount(1);
  await expect(papel.locator('td[data-columna="Pasajero"]').first()).toHaveCSS("font-size", "13px");

  await ajustes.getByRole("button", { name: "Desmarcar todas" }).click();
  await expect(papel).toHaveCount(0);
  await expect(confirmar).toBeDisabled();
  await ajustes.getByRole("checkbox", { name: new RegExp(vuelos[0].number) }).check();
  await expect(confirmar).toBeEnabled();
  await expect(papel).toHaveCount(1);
  await expect(papel).not.toContainText(vuelos[2].number);
  await confirmar.click();
  await expect.poll(() => hoja.evaluate(() => (window as unknown as { impresiones: number }).impresiones)).toBe(1);

  await hoja.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(imprimir).toBeFocused();
  await hoja.locator("section.orden-bloque").nth(1).getByRole("button", { name: "Imprimir", exact: true }).click();
  await expect(papel).toHaveCount(1);
  await expect(papel).toContainText(vuelos[2].number);
  await expect(papel).not.toContainText(vuelos[0].number);
  const pdfIndividual = await hoja.pdf({ preferCSSPageSize: true, printBackground: true });
  expect((pdfIndividual.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);

  await hoja.setViewportSize({ width: 390, height: 844 });
  await expect(ajustes.getByLabel("Ajustar a una hoja", { exact: true })).toBeVisible();
  await expect.poll(async () => (await papel.boundingBox())!.width).toBeLessThan(390);
  await ajustes.getByLabel("Ajustar a una hoja", { exact: true }).uncheck();
  await expect(papel).toHaveAttribute("data-fit-page", "false");
  await hoja.screenshot({ path: info.outputPath("vista-previa-movil.png") });
});

test("en una recorrida con dos trafics, la hoja del chofer se elige por combi", async ({ page }) => {
  const [primero, segundo] = recorrida;
  await page.goto(`/admin/aeropuerto?date=${day}`);
  await page.locator(`#vuelo-${segundo.id}`).getByRole("button", { name: `Hoja del chofer del ${segundo.number}` }).click();
  const modal = page.getByRole("dialog", { name: `Hoja del chofer · ${segundo.number}` });
  // Una orden por trafic, cada una con los dos vuelos y 8 pasajeros, las dos marcadas.
  const centro = modal.getByRole("checkbox", { name: new RegExp(`Trafic Centro ${suffix}`) });
  const lago = modal.getByRole("checkbox", { name: new RegExp(`Trafic Lago ${suffix}`) });
  await expect(centro).toBeChecked();
  await expect(lago).toBeChecked();
  for (const fila of [centro, lago]) await expect(fila).toHaveAccessibleName(new RegExp(`${primero.number} \\+ ${segundo.number}.* 8 pasajeros`));
  const viewport = page.viewportSize()!;
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(centro).toHaveCSS("width", "20px");
    await expect(centro).toHaveCSS("height", "20px");
    const gap = await centro.evaluate(input => {
      const text = input.nextElementSibling!.getBoundingClientRect();
      return text.left - input.getBoundingClientRect().right;
    });
    expect(gap).toBeGreaterThanOrEqual(6);
    expect(gap).toBeLessThanOrEqual(12);
    expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.setViewportSize(viewport);
  await page.screenshot({ path: "/tmp/araucana-hoja-por-combi.png" });

  // Sólo la del lago: abre la orden de esa trafic, con gente de los dos vuelos.
  await centro.uncheck();
  const href = await modal.getByRole("link", { name: "Abrir hoja del chofer" }).getAttribute("href");
  expect(href).toContain("&vehicle=");
  await page.goto(href!);
  await expect(page.locator("section.orden-bloque")).toHaveCount(1);
  const orden = page.locator("section.orden-bloque");
  await expect(orden).toContainText(`Trafic Lago ${suffix}`);
  await expect(orden).toContainText(primero.number);
  await expect(orden).toContainText(segundo.number);
});

test("«Por chofer» permite asignar un vuelo al chofer y abrir la hoja IN/OUT", async ({ page }) => {
  const nombre = `Chofer Lago ${suffix}`;
  const lago = await db.user.create({ data: { email: `lago-${suffix}@example.com`, name: nombre, role: "DRIVER", isActive: true } });
  await db.airportVehicleAssignment.updateMany({ where: { flightId: recorrida[1].id }, data: { driverId: lago.id } });
  await page.goto(`/admin/aeropuerto?date=${day}`);
  await expect(page.getByText("Recorridas por combi")).toHaveCount(0);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  const grupo = page.locator(`details[aria-label="${nombre}"]`);
  await expect(grupo.locator(".flight-card")).toHaveCount(2);
  await expect(page.getByText("Recorridas por combi")).toHaveCount(0);
  const boton = grupo.getByRole("button", { name: `Asignar vuelo a ${nombre}` });
  await expect(boton).toHaveText("Asignar");
  await expect(boton.locator("svg")).toBeVisible();
  await boton.click();
  const asignar = page.getByRole("dialog", { name: nombre });
  const opciones = asignar.getByRole("group", { name: "Vuelo", exact: true });
  const partida = opciones.getByRole("button", { name: new RegExp(`${vuelos[0].number}.*09:10.*OUT`) });
  await expect(partida.getByRole("img", { name: "AR" })).toBeVisible();
  await partida.click();
  await opciones.getByRole("button", { name: /Cambiar vuelo/ }).click();
  await opciones.getByRole("button", { name: new RegExp(`${arribo.number}.*22:40.*IN`) }).click();
  await expect(asignar.locator(".flota-resumen")).toContainText(`Trafic Lago ${suffix}`);
  await expect(asignar.locator(".flota-resumen")).toContainText(nombre);
  await asignar.getByRole("button", { name: "Asignar", exact: true }).click();
  await expect(page.getByText("Combi asignada al vuelo.")).toBeVisible();
  await expect(asignar).toHaveCount(0);
  await expect(grupo).toContainText(arribo.number);
  await expect(page).toHaveURL(/agrupar=chofer/);
  const [hoja] = await Promise.all([page.waitForEvent("popup"), grupo.getByRole("link", { name: /Imprimir IN\/OUT/ }).click()]);
  const preview = hoja.getByRole("dialog", { name: "Vista previa de impresión" });
  const ordenes = preview.locator("section.orden-bloque");
  await expect(ordenes).toHaveCount(2);
  await expect(ordenes.nth(0)).toContainText(`Trafic Lago ${suffix}`);
  await expect(ordenes.nth(0)).toContainText(recorrida[0].number);
  await expect(ordenes.nth(1)).toContainText(`Ivo ${suffix}`);
  await expect(ordenes.nth(0).locator(".orden-pasajeros:visible > span")).toHaveText(["Pasajeros OUT 8"]);
  await expect(ordenes.nth(1).locator(".orden-pasajeros:visible > span")).toHaveText(["Pasajeros IN 3"]);
  await expect(preview.locator(".driver-print-sheet")).toHaveCount(1);
  await expect(preview.locator(".orden-bloque")).toHaveCount(2);
  const pdf = await hoja.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  await hoja.close();
});

test("con las dos órdenes de la recorrida abiertas, arrastrar un pasajero de una a otra lo cambia de trafic", async ({ page }) => {
  // Las dos trafics están llenas. Reservamos dos lugares adicionales para el traslado de esta reserva.
  const destino = await db.airportVehicleAssignment.findFirstOrThrow({ where: { flightId: recorrida[1].id } });
  await db.vehicle.update({ where: { id: destino.vehicleId }, data: {
    seats: { create: [13, 14].map(row => ({ number: String(row), row, column: 1 })) }
  } });
  await page.setViewportSize({ width: 1280, height: 2000 });
  await page.goto(`/admin/aeropuerto?date=${day}`);
  await page.locator(`#vuelo-${recorrida[1].id}`).getByRole("button", { name: `Hoja del chofer del ${recorrida[1].number}` }).click();
  const modal = page.getByRole("dialog", { name: `Hoja del chofer · ${recorrida[1].number}` });
  const href = await modal.getByRole("link", { name: "Abrir hoja del chofer (2 órdenes)" }).getAttribute("href");
  await page.goto(href!.replace("&imprimir=1", ""));
  await expect(page.locator("section.orden-bloque")).toHaveCount(2);
  // Por el título de cada orden: el selector «Nave» de cada fila nombra las dos trafics.
  const deLaTrafic = (nombre: string) => page.locator("section.orden-bloque").filter({ has: page.getByRole("heading", { name: new RegExp(nombre) }) });
  const centro = deLaTrafic(`Trafic Centro ${suffix}`);
  const lago = deLaTrafic(`Trafic Lago ${suffix}`);
  const filasDe = (bloque: typeof centro) => bloque.locator("tbody tr[data-codigo]");
  const enCentro = await filasDe(centro).count();
  const enLago = await filasDe(lago).count();
  // Con códigos de reserva reales (41 caracteres): antes el guardado los rechazaba con
  // «No se pudo leer el orden de la recorrida».
  const fila = filasDe(centro).first();
  const codigo = await fila.getAttribute("data-codigo");
  expect(codigo).toHaveLength(41);
  await fila.dragTo(filasDe(lago).first(), { targetPosition: { x: 20, y: 4 } });
  await expect.poll(() => filasDe(lago).count()).toBe(enLago + 1);
  await expect.poll(() => filasDe(centro).count()).toBe(enCentro - 1);
  await expect(filasDe(lago).first()).toHaveAttribute("data-codigo", codigo!);
  await expect(page.getByText("No se pudo leer el orden de la recorrida.")).toHaveCount(0);
  await page.reload();
  await expect(lago.locator(`tr[data-codigo="${codigo}"]`)).toHaveCount(1);
  await expect(centro.locator(`tr[data-codigo="${codigo}"]`)).toHaveCount(0);
});

test("agrupa los vuelos por chofer en Día y Mes y mantiene la vista al cerrar el detalle", async ({ page }) => {
  await page.goto(`/admin/aeropuerto?date=${day}`);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  const chofer = page.locator(`details[aria-label="Chofer ${suffix}"]`);
  await expect(chofer.locator(".flight-card")).toHaveCount(4);
  await expect(page.locator('details[aria-label="Sin chofer"]')).toContainText(recorrida[0].number);
  await expect(page.getByRole("link", { name: "Día siguiente" })).toHaveAttribute("href", /agrupar=chofer/);
  await page.getByRole("link", { name: "Mes", exact: true }).click();
  const fila = page.getByRole("row").filter({ hasText: `Chofer ${suffix}` });
  await expect(fila).toContainText("4 vuelos en el mes");
  await fila.getByRole("link", { name: `Asignar nave al ${vuelos[0].number}`, exact: false }).click();
  await expect(page.getByRole("dialog").locator(".flota-selector").last()).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await fila.getByRole("link", { name: new RegExp(`OUT · ${vuelos[0].number}`) }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(vuelos[0].number);
  await dialog.getByRole("link", { name: "Editar vuelo" }).click();
  await expect(dialog.getByRole("button", { name: "Guardar cambios" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(fila).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("link", { name: "Mes siguiente" })).toHaveAttribute("href", /agrupar=chofer/);
  await fila.getByRole("link", { name: "+1 más" }).click();
  await expect(chofer.locator(".flight-card")).toHaveCount(4);
  await expect(page.getByRole("link", { name: "Por chofer", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Mes", exact: true }).click();
  await page.locator(".airport-month").getByRole("link", { name: "Por día", exact: true }).click();
  await expect(page.locator(`#partida-${vuelos[0].id}`)).toBeVisible();
  await expect(fila).toHaveCount(0);
});

test("Imprimir IN/OUT del chofer incluye sólo sus órdenes de aeropuerto en Día y Mes", async ({ page }) => {
  await page.goto(`/admin/aeropuerto?date=${day}&agrupar=chofer`);
  const print = page.getByRole("link", { name: `Imprimir IN/OUT de Chofer ${suffix} · 09/04/2031` });
  const href = await print.getAttribute("href");
  await expect(page.locator('details[aria-label="Sin chofer"] summary a')).toHaveCount(0);
  const [hoja] = await Promise.all([page.waitForEvent("popup"), print.click()]);
  const preview = hoja.getByRole("dialog", { name: "Vista previa de impresión" });
  await expect(preview).toBeVisible();
  const ordenes = preview.locator(".orden-bloque");
  await expect(ordenes).toHaveCount(4);
  for (const vuelo of vuelos) await expect(ordenes.filter({ hasText: vuelo.number })).toHaveCount(1);
  await expect(preview).not.toContainText(recorrida[0].number);
  await expect(preview.getByRole("button", { name: "Imprimir ahora" })).toBeEnabled();
  await hoja.close();
  await page.getByRole("link", { name: "Mes", exact: true }).click();
  await expect(page.locator(".airport-month").getByRole("link", { name: `Imprimir IN/OUT de Chofer ${suffix} · 09/04/2031` })).toHaveAttribute("href", href!);
});

test("Por día mantiene visibles en gris los arribos y las partidas pasados", async ({ page }) => {
  const fecha = "2025-02-03";
  const nave = await db.vehicle.create({ data: { name: `Sprinter 15 ${suffix}` } });
  const pasados = await Promise.all([
    { number: "JA3183", direction: "ARRIVAL", status: "LANDED", hora: "09:58" },
    { number: "JA3182", direction: "DEPARTURE", status: "EN_ROUTE", hora: "11:15" }
  ].map(({ hora, ...vuelo }) => db.flight.create({ data: {
    ...vuelo, airline: "JA", origin: vuelo.direction === "ARRIVAL" ? "Ezeiza" : "Chapelco",
    source: "MANUAL", scheduledAt: new Date(`${fecha}T${hora}:00-03:00`),
    assignments: { create: { vehicleId: nave.id, driverId } }
  } })));
  await page.goto(`/admin/aeropuerto?date=${fecha}`);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(".flights-board details:has(.flight-card)")).toHaveCount(0);
    for (const vuelo of pasados) {
      const card = page.locator(`#vuelo-${vuelo.id}`);
      await expect(card).toBeVisible();
      await expect(card).toHaveCSS("filter", "grayscale(1)");
      await expect(card.getByRole("button", { name: `Hoja del chofer del ${vuelo.number}` })).toBeVisible();
    }
  }
});
