import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createReservationCode, createReservationShortCode } from "../../src/lib/booking/codes";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const id = randomUUID();
const email = `cartel-${id}@example.com`;
const llegada = new Date("2031-04-10T13:05:00-03:00");
const grupos = [
  [["Sofía", "Moreno"]],
  [["Valentina", "Ríos"], ["Martín", "Álvarez"]],
  [["María de los Ángeles", "Fernández Gutiérrez"], ["Juan", "Cruz"], ["Sol", "Gómez"], ["Ana", "Ruiz"], ["Luis", "Díaz"]]
];

let cookies: Awaited<ReturnType<import("@playwright/test").BrowserContext["cookies"]>>;
test.beforeAll(async ({ request }) => {
  await db.user.create({ data: { email, name: "Operaciones", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(id, 4) } });
  expect((await request.post("/api/v1/auth/login", { data: { email, password: id } })).status()).toBe(200);
  cookies = (await request.storageState()).cookies;
  const vuelo = await db.flight.create({ data: {
    id, number: "AR1654", origin: "AEP", destination: "CPC", direction: "ARRIVAL", scheduledAt: llegada
  } });
  for (const [i, grupo] of grupos.entries()) {
    const passengers = grupo.map(([firstName, lastName]) => ({ firstName, lastName, documentType: "DNI", documentId: "" }));
    await db.reservation.create({ data: {
      code: createReservationCode(), shortCode: createReservationShortCode(), bookingMode: "AIRPORT", status: "CONFIRMED",
      passengerCount: passengers.length + (i === 0 ? 2 : 0), passengers, totalCents: 0, currency: "ARS",
      passenger: { create: { ...passengers[0], email, phone: "+5492944000000" } },
      airportDetails: { create: { flightId: id, flightNumber: vuelo.number, direction: "ARRIVAL", serviceDate: llegada, isPrivate: i === 0 } }
    } });
  }
});

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { airportDetails: { flightId: id } } });
  await db.flight.deleteMany({ where: { id } });
  await db.passenger.deleteMany({ where: { email } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.context().addCookies(cookies);
  await page.goto(`/admin/aeropuerto/${id}/imprimir-nombres`);
  await expect(page.getByText("Ajustes guardados en este navegador para este vuelo.")).toBeVisible();
});

test("el cartel A4 horizontal muestra la marca y los nombres y separa los privados", async ({ page }, info) => {
  for (const porReserva of [false, true]) {
    if (porReserva) await page.getByRole("link", { name: "Uno por reserva" }).click();
    const hojas = page.locator(".cartel-aeropuerto-hoja");
    const cantidad = porReserva ? grupos.length : 2;
    await expect(hojas).toHaveCount(cantidad);
    await expect(hojas.locator("li")).toHaveCount(grupos.flat().length);
    await expect(hojas.first().locator("li")).toHaveCount(1);
    await expect(hojas.first()).toContainText("Sofía");

    for (const media of ["screen", "print"] as const) {
      await page.emulateMedia({ media });
      await expect(hojas.first()).not.toContainText(/acompañantes?/i);
      for (const hoja of await hojas.all()) {
        const logo = hoja.getByRole("img", { name: "La Araucana Viajes" });
        await logo.evaluate(element => (element as HTMLImageElement).decode());
        const rect = (await hoja.boundingBox())!;
        const marca = (await logo.boundingBox())!;
        const saludo = (await hoja.getByText("Bienvenidos").boundingBox())!;
        const nombres = (await hoja.locator("ul").boundingBox())!;
        const pie = (await hoja.locator("footer").boundingBox())!;
        expect(rect.width / rect.height).toBeCloseTo(297 / 210, 2);
        expect(marca.width).toBeGreaterThan(rect.width * 0.4);
        expect(marca.y + marca.height).toBeLessThan(saludo.y);
        expect(saludo.height).toBeGreaterThan(rect.height * 0.11);
        expect(saludo.y + saludo.height).toBeLessThan(nombres.y);
        expect(nombres.width).toBeLessThan(rect.width);
        expect(nombres.y + nombres.height).toBeLessThan(pie.y);
        expect(pie.y + pie.height).toBeLessThan(rect.y + rect.height);
      }
    }
    const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath(porReserva ? "reservas.pdf" : "vuelo.pdf") });
    const paginas = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
    expect(paginas).toHaveLength(cantidad);
    for (const [, ancho, alto] of paginas) {
      expect(Math.abs(Number(ancho) - 842)).toBeLessThan(2);
      expect(Math.abs(Number(alto) - 595)).toBeLessThan(2);
    }
    await page.emulateMedia({ media: "screen" });
  }
});

test("elige nombres por hoja, conserva la selección y la imprime sin mezclar al privado", async ({ page }, info) => {
  const cartel = page.locator(".cartel-aeropuerto-hoja");
  await expect(page.getByLabel("Hoja de Sofía Moreno", { exact: true })).toHaveValue("0");
  await expect(page.locator(".cartel-privado")).toHaveText("Privado");
  await page.getByLabel("Hoja de Valentina Ríos", { exact: true }).selectOption("nueva");
  await expect(cartel).toHaveCount(3);
  await page.getByLabel("Hoja de Juan Cruz", { exact: true }).selectOption("2");
  await page.getByLabel("Hoja de Luis Díaz", { exact: true }).selectOption("excluir");
  await expect(cartel.locator("li")).toHaveCount(7);
  await page.reload();
  await expect(page.getByLabel("Hoja de Valentina Ríos", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Hoja de Juan Cruz", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Hoja de Luis Díaz", { exact: true })).toHaveValue("excluir");
  await expect(cartel.nth(0).locator("li")).toHaveCount(1);
  await expect(cartel.nth(0)).toContainText("Sofía");
  await expect(cartel.nth(2).locator("li")).toHaveCount(2);
  await expect(cartel.nth(2)).toContainText("Valentina");
  await expect(cartel.nth(2)).toContainText("Juan");
  for (const orientacion of ["horizontal", "vertical"] as const) {
    await page.getByRole("radio", { name: orientacion === "vertical" ? "Vertical" : "Horizontal", exact: true }).check();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("region", { name: "Nombres por hoja" })).toBeHidden();
    const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath(`distribucion-${orientacion}.pdf`) });
    expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(3);
    await page.emulateMedia({ media: "screen" });
  }
  await page.screenshot({ path: info.outputPath("distribucion.png"), fullPage: true });
  await page.getByRole("button", { name: "Distribución automática", exact: true }).click();
  await expect(cartel).toHaveCount(2);
  await expect(cartel.locator("li")).toHaveCount(8);
});

test("permite imprimir sólo a una persona y recupera las hojas después de excluir a todos", async ({ page }, info) => {
  const cartel = page.locator(".cartel-aeropuerto-hoja");
  for (const select of await page.getByRole("region", { name: "Nombres por hoja" }).getByRole("combobox").all()) {
    await select.selectOption("excluir");
  }
  await expect(cartel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Imprimir o guardar en PDF" })).toHaveCount(0);
  await page.getByLabel("Hoja de Sofía Moreno", { exact: true }).selectOption("nueva");
  await expect(cartel).toHaveCount(1);
  await expect(cartel.locator("li")).toHaveCount(1);
  await expect(cartel).toContainText("Sofía");
  await expect(cartel).not.toContainText(/acompañantes?/i);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath("privado-movil.png"), fullPage: true });
  const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath("privado.pdf") });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});

test("vuelve a juntar los nombres en una sola hoja aunque el tamaño elegido sea grande", async ({ page }) => {
  const hojas = page.locator(".cartel-aeropuerto-hoja");
  await page.getByLabel("Todos los nombres", { exact: true }).fill("80");
  await expect(hojas).not.toHaveCount(1);

  const valentina = page.getByLabel("Hoja de Valentina Ríos", { exact: true });
  await valentina.selectOption("0");
  await expect(valentina).toHaveValue("0");
  await expect(hojas.first()).toContainText("Valentina");

  const luis = page.getByLabel("Hoja de Luis Díaz", { exact: true });
  await luis.selectOption("excluir");
  await page.getByRole("button", { name: "Juntar nombres en una hoja" }).click();
  await expect(hojas).toHaveCount(1);
  await expect(hojas.locator("li")).toHaveCount(7);
  await expect(hojas).not.toContainText(/acompañantes?/i);
  await expect(hojas).not.toContainText("Luis Díaz");
  await expect(page.getByText(/Para que entren completos/)).toBeVisible();

  await page.reload();
  await expect(luis).toHaveValue("excluir");
  await expect(hojas).toHaveCount(1);
  await page.emulateMedia({ media: "print" });
  const margen = (await hojas.locator("footer").boundingBox())!.y;
  for (const nombre of await hojas.locator("li").all()) {
    const rect = (await nombre.boundingBox())!;
    expect(rect.y + rect.height).toBeLessThan(margen);
  }
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});

test("cambia la orientación y los tamaños y los conserva en la impresión", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.getByRole("radio", { name: "Vertical", exact: true }).check();
  await page.getByLabel("Tamaño del logo", { exact: true }).fill("40");
  await page.getByLabel("Tamaño de Bienvenidos", { exact: true }).fill("44");
  await page.getByLabel("Todos los nombres", { exact: true }).fill("32");
  await page.getByText("Ajustar un nombre", { exact: true }).click();
  await page.getByLabel("Nombre a ajustar", { exact: true }).selectOption({ label: "8. Luis Díaz" });
  await page.getByLabel("Tamaño del nombre elegido", { exact: true }).fill("72");
  await page.getByLabel("Tamaño del nombre elegido", { exact: true }).blur();
  const nombres = page.locator(".cartel-aeropuerto-hoja li");
  await expect(nombres).toHaveCount(8);
  for (const [i, nombre] of (await nombres.all()).entries()) {
    expect(await nombre.evaluate(el => Number((el as HTMLElement).style.getPropertyValue("--nombre-pt")))).toBe(i === 7 ? 72 : 32);
  }
  for (const orientacion of ["vertical", "horizontal"] as const) {
    await page.getByRole("radio", { name: orientacion === "vertical" ? "Vertical" : "Horizontal", exact: true }).check();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("complementary", { name: "Ajustes de impresión" })).toBeHidden();
    for (const hoja of await page.locator(".cartel-aeropuerto-hoja").all()) {
      const rect = (await hoja.boundingBox())!;
      const marca = (await hoja.locator("header img").boundingBox())!;
      expect(marca.height / (96 / 25.4)).toBeCloseTo(40, 0);
      const pie = (await hoja.locator("footer").boundingBox())!;
      const cabecera = (await hoja.locator("header").boundingBox())!;
      for (const nombre of await hoja.locator("li").all()) {
        const r = (await nombre.boundingBox())!;
        expect(r.y).toBeGreaterThan(cabecera.y + cabecera.height);
        expect(r.y + r.height).toBeLessThan(pie.y);
        expect(r.x).toBeGreaterThanOrEqual(rect.x);
        expect(r.x + r.width).toBeLessThan(rect.x + rect.width);
      }
    }
    const cantidad = await page.locator(".cartel-aeropuerto-hoja").count();
    const pdf = await page.pdf({ preferCSSPageSize: true, path: info.outputPath(`editable-${orientacion}.pdf`) });
    const paginas = [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
    expect(paginas).toHaveLength(cantidad);
    for (const [, ancho, alto] of paginas) {
      expect(Math.abs(Number(ancho) - (orientacion === "vertical" ? 595 : 842))).toBeLessThan(2);
      expect(Math.abs(Number(alto) - (orientacion === "vertical" ? 842 : 595))).toBeLessThan(2);
    }
    await page.emulateMedia({ media: "screen" });
  }
  await page.screenshot({ path: info.outputPath("controles.png"), fullPage: true });
  await page.evaluate(() => {
    (window as unknown as { impresiones: number }).impresiones = 0;
    window.print = () => { (window as unknown as { impresiones: number }).impresiones++; };
  });
  await page.getByRole("button", { name: "Imprimir o guardar en PDF" }).click();
  expect(await page.evaluate(() => (window as unknown as { impresiones: number }).impresiones)).toBe(1);
  expect(errors).toEqual([]);
});

test("recuerda los ajustes de este vuelo al recargar, cambiar de modo y volver al diseño original", async ({ page }, info) => {
  await page.getByRole("radio", { name: "Vertical", exact: true }).check();
  await page.getByLabel("Tamaño del logo", { exact: true }).fill("48");
  await page.getByLabel("Tamaño de Bienvenidos", { exact: true }).fill("52");
  await page.getByLabel("Todos los nombres", { exact: true }).fill("36");
  await page.getByText("Ajustar un nombre", { exact: true }).click();
  await page.getByLabel("Nombre a ajustar").selectOption({ label: "2. Valentina Ríos" });
  await page.getByLabel("Tamaño del nombre elegido", { exact: true }).fill("24");
  await page.getByLabel("Tamaño del nombre elegido", { exact: true }).blur();
  // Salir de un campo sin modificarlo conserva los tamaños individuales.
  await page.getByLabel("Todos los nombres", { exact: true }).focus();
  await page.getByLabel("Todos los nombres", { exact: true }).blur();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Vertical", exact: true })).toBeChecked();
  await expect(page.getByLabel("Tamaño del logo", { exact: true })).toHaveValue("48");
  await expect(page.getByLabel("Tamaño de Bienvenidos", { exact: true })).toHaveValue("52");
  await expect(page.getByLabel("Todos los nombres", { exact: true })).toHaveValue("36");
  await page.getByRole("link", { name: "Uno por reserva" }).click();
  await expect(page.getByRole("radio", { name: "Vertical", exact: true })).toBeChecked();
  const nombre = page.locator(".cartel-aeropuerto-hoja li").filter({ hasText: "Valentina" });
  await expect(nombre).toHaveCount(1);
  expect(await nombre.evaluate(el => Number((el as HTMLElement).style.getPropertyValue("--nombre-pt")))).toBe(24);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("controles-movil.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("button", { name: "Restaurar diseño original" }).click();
  await expect(page.getByRole("radio", { name: "Horizontal", exact: true })).toBeChecked();
  await expect(page.getByLabel("Tamaño del logo", { exact: true })).toHaveValue("64");
  await expect(page.getByLabel("Tamaño de Bienvenidos", { exact: true })).toHaveValue("76");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Horizontal", exact: true })).toBeChecked();
});

test("edita el texto del cartel sin alterar la reserva y acerca los nombres en vertical", async ({ page }) => {
  await page.getByText("Ajustar un nombre", { exact: true }).click();
  const texto = page.getByLabel("Nombre para imprimir");
  await texto.fill("Bienvenida");
  await page.getByRole("link", { name: "Uno por reserva" }).click();
  await expect(texto).toHaveValue("Bienvenida");
  await page.getByText("Vertical", { exact: true }).click();
  const hoja = page.locator(".cartel-aeropuerto-hoja").first();
  for (const media of ["screen", "print"] as const) {
    await page.emulateMedia({ media });
    await expect(hoja.locator("li").first()).toHaveText("Bienvenida");
    const gap = await hoja.evaluate(el => (el.querySelector("ul")!.getBoundingClientRect().top -
      el.querySelector("header")!.getBoundingClientRect().bottom) * 210 / el.getBoundingClientRect().width);
    expect(gap).toBeCloseTo(8, 0);
  }
  await page.emulateMedia({ media: "screen" });
  await page.getByText("Recuperar nombre original").click();
  await expect(texto).toHaveValue("Sofía Moreno");
  await texto.fill("Familia");
  await page.reload();
  await expect(hoja).toContainText("Sofía");
});
