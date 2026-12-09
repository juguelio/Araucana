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

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Operaciones", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(id, 4) } });
  const vuelo = await db.flight.create({ data: {
    id, number: "AR1654", origin: "AEP", destination: "CPC", direction: "ARRIVAL", scheduledAt: llegada
  } });
  for (const [i, grupo] of grupos.entries()) {
    const passengers = grupo.map(([firstName, lastName]) => ({ firstName, lastName, documentType: "DNI", documentId: "" }));
    await db.reservation.create({ data: {
      code: createReservationCode(), shortCode: createReservationShortCode(), bookingMode: "AIRPORT", status: "CONFIRMED",
      passengerCount: passengers.length + (i === 0 ? 2 : 0), passengers, totalCents: 0, currency: "ARS",
      passenger: { create: { ...passengers[0], email, phone: "+5492944000000" } },
      airportDetails: { create: { flightId: id, flightNumber: vuelo.number, direction: "ARRIVAL", serviceDate: llegada } }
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

test("el cartel A4 horizontal muestra arriba el logo, después la bienvenida y luego todos los nombres", async ({ page }, info) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: id } })).status()).toBe(200);
  await page.goto(`/admin/aeropuerto/${id}/imprimir-nombres`);
  for (const porReserva of [false, true]) {
    if (porReserva) await page.getByRole("link", { name: "Uno por reserva" }).click();
    const hojas = page.locator(".cartel-aeropuerto-hoja");
    const cantidad = porReserva ? grupos.length : 1;
    await expect(hojas).toHaveCount(cantidad);
    await expect(hojas.locator("li")).toHaveCount(grupos.flat().length);
    if (porReserva) await expect(hojas.first()).toContainText("y 2 acompañantes");

    for (const media of ["screen", "print"] as const) {
      await page.emulateMedia({ media });
      for (const hoja of await hojas.all()) {
        const logo = hoja.getByRole("img", { name: "La Araucana Viajes" });
        await logo.evaluate(element => (element as HTMLImageElement).decode());
        const rect = (await hoja.boundingBox())!;
        const marca = (await logo.boundingBox())!;
        const saludo = (await hoja.getByText("Bienvenidos").boundingBox())!;
        const nombres = (await hoja.locator("ul").boundingBox())!;
        const pie = (await hoja.locator("footer").boundingBox())!;
        const debajo = (await hoja.locator("ul + *").boundingBox())!;
        expect(rect.width / rect.height).toBeCloseTo(297 / 210, 2);
        expect(marca.width).toBeGreaterThan(rect.width * 0.4);
        expect(marca.y + marca.height).toBeLessThan(saludo.y);
        expect(saludo.height).toBeGreaterThan(rect.height * 0.11);
        expect(saludo.y + saludo.height).toBeLessThan(nombres.y);
        expect(nombres.width).toBeLessThan(rect.width);
        expect(nombres.y + nombres.height).toBeLessThan(debajo.y);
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
