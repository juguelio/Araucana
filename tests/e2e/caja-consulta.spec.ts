import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base local aislada para el arqueo.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const email = (rol: string) => rol + "-" + id + "@example.test";
const mes = "2041-12";
const ruta = "/admin/contabilidad/caja?month=" + mes;
const dia = (n: number) => mes + "-" + String(n).padStart(2, "0");
const fecha = (n: number) => new Date(dia(n) + "T14:00:00-03:00");

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(id, 4);
  await db.user.createMany({ data: ["ADMIN", "ACCOUNTANT", "SECRETARY", "DRIVER", "DRIVER"].map((role, i) => ({
    role, email: email(String(i)), id: id + i, isActive: true, passwordHash, name: i === 3 ? "Ana Ríos" : i === 4 ? "Julián Soto" : role
  })) });
  await db.travelRoute.createMany({ data: ["AIRPORT", "SEATED", "CHAPELCO"].map((bookingMode, i) => ({
    id: id + i, slug: id + i, from: i ? "San Martín de los Andes" : "Aeropuerto Chapelco", to: ["San Martín de los Andes", "Villa Traful", "Cerro Chapelco"][i],
    via: "Ruta 40", bookingMode, durationMin: 60, priceCents: 10000, category: "Regular", description: "", stops: []
  })) });
  const pagos = [
    [0, "Efectivo", 45000, 3], [0, "Transferencia", 82500, 3], [0, "Tarjeta de crédito", 69500, 0],
    [0, "Efectivo", 38000, 4], [1, "TR", 56000, 0], [1, "EF", 22500, 4], [1, null, 13000, null],
    [2, "Tarjeta", 68000, 0], [0, "pendiente", 12000, null], [0, "USD", 225, 4]
  ] as const;
  for (const [i, [servicio, metodo, monto, actor]] of pagos.entries()) {
    const currency = metodo === "USD" ? "USD" : "ARS";
    const occurred = fecha(i + 1);
    await db.reservation.create({ data: {
      id: id + i, code: id + i, shortCode: id.slice(0, 6).toUpperCase() + i, totalCents: monto * 100, currency,
      createdAt: occurred, status: "CONFIRMED", bookingMode: i === 0 ? "SEATED" : ["AIRPORT", "SEATED", "CHAPELCO"][servicio],
      // Reserva histórica con el modo por defecto y ficha de aeropuerto.
      airportDetails: i === 0 ? { create: { direction: "ARRIVAL", serviceDate: occurred, flightNumber: "AR1234" } } : undefined,
      route: { connect: { id: id + servicio } },
      passenger: { create: { id: id + i, firstName: ["Luisa", "Marcos", "Lucía", "Gabriel"][i % 4], lastName: "Lagos",
        phone: "", documentType: "DNI", documentId: id + i, email: "" } },
      payment: metodo === "pendiente" ? undefined : { create: { method: metodo === "USD" ? "Efectivo" : metodo,
        amountCents: monto * 100, currency, status: "APPROVED", approvedAt: occurred, provider: "MANUAL" } }
    } });
    if (actor !== null) await db.auditLog.create({ data: { actorId: id + actor, actorRole: actor === 0 ? "ADMIN" : "DRIVER",
      entityId: id + i, action: "PAYMENT_REGISTERED", entity: "RESERVATION", summary: "Registro de prueba", createdAt: occurred } });
  }
  await db.specialTrip.create({ data: { id, client: "Circuito de los Lagos", currency: "ARS", serviceDate: fecha(22),
    status: "CONFIRMED", legs: [], billingMode: "FIXED", destinationSearch: "Neuquén", payments: [
      { kind: "DEPOSIT", date: dia(2), amount: "110000", method: "Transferencia" },
      { kind: "PAYMENT", date: dia(4), amount: "85000", method: "Efectivo" },
      { kind: "PAYMENT", date: dia(6), amount: "35000", method: "voucher" }
    ] } });
  await db.schoolRun.create({ data: { id, kind: "escuela", routeName: "Escuela del Lago", shift: "Mañana", serviceDate: fecha(3), driverId: id + 3 } });
  await db.excursion.create({ data: { id, name: "Ruta de los Siete Lagos", description: "", duration: "4 h" } });
  await db.excursionBooking.createMany({ data: ["CONFIRMED", "CANCELLED", "PENDING_PAYMENT"].map((status, i) => ({
    id: id + i, code: id + i, shortCode: "EXC" + i + id.slice(0, 5), excursionId: id, passengerId: id + i,
    status, departureAt: fecha(5), totalCents: 5400000
  })) });
  await db.accountingEntry.createMany({ data: [3500000, 450000, 9990000].map((amountCents, i) => ({
    id: id + i, amountCents, category: "FUEL", method: i ? "CASH" : "TRANSFER", occurredAt: new Date(dia(3)), voidedAt: i === 2 ? fecha(4) : null
  })) });
});

test.afterAll(async () => {
  const where = { id: { startsWith: id } };
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { startsWith: id } }, { actorId: { startsWith: id } }] } });
  await db.accountingEntry.deleteMany({ where });
  await db.schoolRun.deleteMany({ where });
  await db.excursionBooking.deleteMany({ where });
  await db.excursion.deleteMany({ where });
  await db.specialTrip.deleteMany({ where });
  await db.reservation.deleteMany({ where });
  await db.passenger.deleteMany({ where });
  await db.travelRoute.deleteMany({ where });
  await db.user.deleteMany({ where });
  await db.$disconnect();
});

async function entrar(page: Page, usuario = 0) {
  expect((await page.request.post("/api/v1/auth/login", { data: { email: email(String(usuario)), password: id } })).status()).toBe(200);
  await page.goto(ruta);
}

test("Caja separa lo cobrado de las confirmaciones, las ventas y los recorridos", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 });
  await entrar(page);
  await expect(page.locator('.admin-sidebar a[aria-current="page"]')).toHaveText(["Caja"]);
  const resumen = page.getByRole("region", { name: "Resumen de caja en ARS" });
  await expect(resumen).toContainText(/585\.000,00.*624\.500,00.*39\.500,00/);
  const tabla = page.getByRole("table", { name: "Cobros por servicio y medio de pago" });
  await expect(tabla.getByRole("row").filter({ hasText: "Aeropuerto" })).toContainText(/83\.000,00.*82\.500,00.*69\.500,00.*235\.000,00/);
  await tabla.getByRole("link", { name: /Aeropuerto · Efectivo/ }).click();
  await expect(page.getByRole("table", { name: "Detalle de movimientos" })).toContainText(/Gabriel Lagos.*Julián Soto.*Luisa Lagos.*Ana Ríos/);
  await page.getByRole("link", { name: "Todos", exact: true }).click();
  await expect(page.getByText("Marcos Lagos", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Desglose de caja" }).getByText("Por servicio").click();
  await page.getByRole("link", { name: /Concesiones.*1 servicio/ }).click();
  await expect(page.getByText("Escuela del Lago")).toBeVisible();
  await page.getByRole("link", { name: "Por servicio", exact: true }).last().click();
  await page.getByRole("link", { name: /Excursiones.*2 ventas/ }).click();
  await expect(page.getByRole("table")).toContainText(/Confirmada.*Pago pendiente/);
  await expect(page.getByRole("table")).not.toContainText("EXC1");
  await page.getByRole("link", { name: /reserva confirmada sin cobro/ }).click();
  await expect(page.getByRole("heading", { name: "Confirmadas sin pago aprobado" })).toBeVisible();
  await page.getByRole("link", { name: "USD", exact: true }).click();
  await expect(page.getByRole("region", { name: "Resumen de caja en USD" })).toContainText(/225,00.*1 movimiento/);
});

test("el desglose por chofer separa los cobros de la oficina y los que no se pueden atribuir", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 });
  await entrar(page);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await expect(page.getByText(/2 choferes registraron.*188\.000,00/)).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Ana Ríos" })).toContainText(/2 cobros.*45\.000,00.*82\.500,00.*127\.500,00/);
  await page.getByRole("link", { name: "Ver cobros de Ana Ríos" }).click();
  await expect(page.getByRole("table")).toContainText(/Marcos Lagos.*Transferencia.*Luisa Lagos.*Efectivo/);
  await expect(page.getByRole("table")).not.toContainText("Julián Soto");
  await page.getByRole("link", { name: "Por medio de pago" }).click();
  await expect(page.getByRole("table")).toContainText("Sin medio registrado");
  await page.getByRole("link", { name: /Efectivo/, exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Combustible");
  await expect(page.getByRole("table")).not.toContainText("99.900");
  await page.getByRole("link", { name: "Semana", exact: true }).click();
  await expect(page).toHaveURL(/periodo=semana/);
  await page.getByRole("link", { name: "Período anterior" }).click();
  await expect(page).toHaveURL(/fecha=2041-11/);
  await page.getByRole("link", { name: "Día", exact: true }).click();
  await expect(page).toHaveURL(/periodo=dia/);
  await expect(page.getByText("No hay movimientos para arquear en este período.")).toBeVisible();
  await page.getByRole("link", { name: "Mes", exact: true }).click();
  await expect(page).toHaveURL(/month=2041-11/);
  await page.getByRole("link", { name: "Período siguiente" }).click();
  await expect(page).toHaveURL(/month=2041-12/);
  await page.getByRole("link", { name: "Día", exact: true }).click();
  await expect(page).toHaveURL(/fecha=2041-12-01/);
  await expect(page.getByRole("table")).toContainText(/Efectivo.*45\.000,00/);
});

test("el contador consulta desde el celular sin enlaces de gestión y secretaría no entra", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 1);
  await expect(page.getByRole("heading", { name: "Cobros por servicio" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await page.getByRole("link", { name: "Ver cobros de Ana Ríos" }).click();
  await expect(page.getByText("Luisa Lagos")).toBeVisible();
  await expect(page.locator('a[href^="/admin/reservas/"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.context().clearCookies();
  await entrar(page, 2);
  await expect(page).not.toHaveURL(/contabilidad\/caja/);
});

test("los selectores de mes y día mantienen la vista y actualizan los importes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await page.getByRole("button", { name: "Diciembre 2041" }).click();
  await page.getByRole("dialog", { name: "Elegir mes" }).getByRole("button", { name: /^nov/i }).click();
  await expect(page).toHaveURL(/month=2041-11&vista=choferes/);
  await expect(page.getByText("No hay cobros registrados por choferes en este período.")).toBeVisible();
  await page.getByRole("link", { name: "Período siguiente" }).click();
  await expect(page.getByRole("button", { name: "Diciembre 2041" })).toBeVisible();
  await page.getByRole("link", { name: "Día", exact: true }).click();
  await page.locator('[data-temporal-kind="date"]').getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: /, 2 de diciembre de 2041/ }).click();
  await expect(page).toHaveURL(/fecha=2041-12-02&vista=choferes/);
  await expect(page.getByRole("table")).toContainText(/Ana Ríos.*82\.500,00/);
  await expect(page.getByRole("table")).not.toContainText("Julián Soto");
});
