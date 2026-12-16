import { unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base local aislada para el arqueo.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const email = (rol: string) => rol + "-" + id + "@example.test";
const mes = "2041-12";
const dia = (n: number) => mes + "-" + String(n).padStart(2, "0");
const ruta = "/admin/contabilidad/caja?fecha=" + dia(4);
const fecha = (n: number) => new Date(dia(n) + "T14:00:00-03:00");

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(id, 4);
  await db.user.createMany({ data: ["ADMIN", "ACCOUNTANT", "SECRETARY", "DRIVER", "DRIVER", "SUPERADMIN"].map((role, i) => ({
    role, email: email(String(i)), id: id + i, isActive: true, passwordHash, name: i === 2 ? "Vale" : i === 3 ? "Ana Ríos" : i === 4 ? "Julián Soto" : role
  })) });
  await db.travelRoute.createMany({ data: ["AIRPORT", "SEATED", "CHAPELCO"].map((bookingMode, i) => ({
    id: id + i, slug: id + i, from: i ? "San Martín de los Andes" : "Aeropuerto Chapelco", to: ["San Martín de los Andes", "Villa Traful", "Cerro Chapelco"][i],
    via: "Ruta 40", bookingMode, durationMin: 60, priceCents: 10000, category: "Regular", description: "", stops: []
  })) });
  const vuelos = [
    { id: id + "A", number: "AR1656", direction: "ARRIVAL", origin: "AEP", destination: "CPC", scheduledAt: new Date(dia(4) + "T11:15:00-03:00") },
    { id: id + "B", number: "AR1657", direction: "DEPARTURE", origin: "CPC", destination: "EZE", scheduledAt: fecha(4) },
    { id: id + "C", number: "AR1660", direction: "ARRIVAL", origin: "COR", destination: "CPC", scheduledAt: fecha(9) }
  ];
  await db.flight.createMany({ data: vuelos });
  await db.schedule.createMany({ data: ["08:30", "17:00", "13:40"].map((horario, i) => {
    const departureAt = new Date(dia(i === 2 ? 5 : 4) + "T" + horario + ":00-03:00");
    return { id: `${id}-salida-${i}`, routeId: id + "1", departureAt, arrivalAt: new Date(departureAt.getTime() + 3600000) };
  }) });
  const pagos = [
    [0, "Efectivo", 45000, 3], [0, "Transferencia", 52500, 3], [0, "Tarjeta de crédito", 69500, 0],
    [0, "Efectivo", 30000, 4], [1, "TR", 56000, 0], [1, "EF", 22500, 4], [1, null, 13000, null],
    [2, "Tarjeta", 68000, 0], [0, "pendiente", 12000, null], [0, "USD", 225, 4], [0, "TR", 30000, 3],
    [0, "Efectivo", 9000, 3], [0, "Efectivo", 7000, 3], [0, "TR", 8000, 4]
  ] as const;
  for (const [i, [servicio, metodo, monto, actor]] of pagos.entries()) {
    const currency = metodo === "USD" ? "USD" : "ARS";
    const occurred = i === 0 ? new Date(dia(4) + "T00:00:00-03:00")
      : i === 1 ? new Date(dia(4) + "T23:59:59.999-03:00")
      : i === 11 ? new Date(dia(3) + "T23:59:59.999-03:00")
      : i === 12 ? new Date(dia(5) + "T00:00:00-03:00") : fecha(4);
    const vuelo = i === 2 ? vuelos[1] : i === 8 ? vuelos[2] : vuelos[0];
    await db.reservation.create({ data: {
      id: id + i, code: id + i, shortCode: id.slice(0, 6).toUpperCase() + i, totalCents: monto * 100, currency,
      createdAt: occurred, status: "CONFIRMED", bookingMode: i === 0 ? "SEATED" : ["AIRPORT", "SEATED", "CHAPELCO"][servicio],
      // Reserva histórica con el modo por defecto y ficha de aeropuerto.
      airportDetails: servicio !== 0 ? undefined : { create: i === 3 || i === 13
        ? { direction: "ARRIVAL", serviceDate: fecha(3), flightNumber: "JA3182" }
        : { direction: vuelo.direction, serviceDate: vuelo.scheduledAt, flightNumber: vuelo.number, flight: { connect: { id: vuelo.id } } } },
      route: { connect: { id: id + servicio } },
      schedule: servicio === 1 ? { connect: { id: `${id}-salida-${i - 4}` } } : undefined,
      passenger: { create: { id: id + i, firstName: ["Luisa", "Marcos", "Lucía", "Gabriel"][i % 4], lastName: "Lagos",
        phone: "", documentType: "DNI", documentId: id + i, email: "" } },
      payment: metodo === "pendiente" ? undefined : { create: { method: metodo === "USD" ? "Efectivo" : metodo,
        amountCents: monto * 100, currency, status: "APPROVED", approvedAt: occurred, provider: "MANUAL" } }
    } });
    if (actor !== null) await db.auditLog.create({ data: { actorId: id + actor, actorRole: actor === 0 ? "ADMIN" : "DRIVER",
      entityId: id + i, action: "PAYMENT_REGISTERED", entity: "RESERVATION", summary: "Registro de prueba", createdAt: occurred } });
  }
  await db.specialTrip.createMany({ data: [
    { id, client: "Circuito de los Lagos", currency: "ARS", serviceDate: fecha(3), endDate: fecha(4),
      status: "CONFIRMED", legs: [], billingMode: "FIXED", destinationSearch: "Neuquén", payments: [
      { kind: "PAYMENT", date: dia(4), amount: "85000", method: "Efectivo" },
      { kind: "PAYMENT", date: dia(4), amount: "35000", method: "voucher" }
    ] },
    { id: id + "-futuro", client: "Grupo del 22", currency: "ARS", serviceDate: fecha(22),
      status: "CONFIRMED", legs: [], billingMode: "FIXED", destinationSearch: "Bariloche", payments: [
        { kind: "DEPOSIT", date: dia(4), amount: "110000", method: "Transferencia" }
      ] }
  ] });
  await db.schoolRun.create({ data: { id, kind: "escuela", routeName: "Escuela del Lago", shift: "Mañana", serviceDate: fecha(4), driverId: id + 3 } });
  await db.excursion.create({ data: { id, name: "Ruta de los Siete Lagos", description: "", duration: "4 h" } });
  await db.excursionBooking.createMany({ data: ["CONFIRMED", "CANCELLED", "PENDING_PAYMENT"].map((status, i) => ({
    id: id + i, code: id + i, shortCode: "EXC" + i + id.slice(0, 5), excursionId: id, passengerId: id + i,
    status, departureAt: fecha(4), totalCents: 5400000
  })) });
  await db.accountingEntry.createMany({ data: [3500000, 450000, 9990000].map((amountCents, i) => ({
    id: id + i, amountCents, category: "FUEL", method: i ? "CASH" : "TRANSFER", occurredAt: new Date(dia(4)), voidedAt: i === 2 ? fecha(4) : null
  })) });
});

test.afterAll(async () => {
  await db.cashMovement.deleteMany({ where: { actorId: { startsWith: id } } });
  const where = { id: { startsWith: id } };
  const archivos = await db.accountingAttachment.findMany({ where: { targetId: { startsWith: id } } });
  for (const a of archivos) if (a.storageKey.startsWith(".local-receipts/")) await unlink(a.storageKey).catch(() => {});
  await db.accountingAttachment.deleteMany({ where: { targetId: { startsWith: id } } });
  await db.cashHandover.deleteMany({ where: { senderId: { startsWith: id } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { startsWith: id } }, { actorId: { startsWith: id } }] } });
  await db.accountingEntry.deleteMany({ where });
  await db.schoolRun.deleteMany({ where });
  await db.excursionBooking.deleteMany({ where });
  await db.excursion.deleteMany({ where });
  await db.specialTrip.deleteMany({ where });
  await db.reservation.deleteMany({ where });
  await db.schedule.deleteMany({ where });
  await db.flight.deleteMany({ where });
  await db.passenger.deleteMany({ where });
  await db.travelRoute.deleteMany({ where });
  await db.user.deleteMany({ where });
  await db.$disconnect();
});

const sesiones = new Map<number, Awaited<ReturnType<BrowserContext["cookies"]>>>();
async function entrar(page: Page, usuario = 0) {
  const sesion = sesiones.get(usuario);
  if (sesion) {
    await page.context().addCookies(sesion);
  } else {
    expect((await page.request.post("/api/v1/auth/login", { data: { email: email(String(usuario)), password: id } })).status()).toBe(200);
    sesiones.set(usuario, await page.context().cookies());
  }
  await page.goto(ruta);
}

test("la responsable corrige y anula sólo sus movimientos del turno abierto", async ({ page }) => {
  // Esta pestaña no recibe avisos en vivo: las validaciones deben valer igualmente en el POST.
  await page.route("**/api/admin/caja/avisos**", route => route.abort());
  const uid = id + "2", caja = "/admin/contabilidad/caja";
  const inicio = new Date(), previo = new Date(inicio.getTime() - 1000);
  const periodo = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Salta" }).format(inicio).slice(0, 7);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const apertura = await db.auditLog.create({ data: { actorId: uid, actorName: "Vale", actorRole: "SECRETARY", entity: "CASH_HANDOVER",
    entityId: "oficina-apertura", action: "CREATE", summary: "Toma de prueba", createdAt: inicio } });
  const cierre = randomUUID();
  const relevoRecibido = randomUUID();
  let mesId: string | undefined;
  try {
    await db.cashMovement.createMany({ data: ids.map((mid, i) => ({ id: mid, actorId: i === 1 ? id + "0" : uid, actorName: i === 1 ? "ADMIN" : "Vale",
      reason: ["Propio del turno", "Ajeno del turno", "Propio previo"][i], amountCents: 10000, currency: "ARS", createdAt: i === 2 ? previo : new Date() })) });
    await entrar(page, 2); await page.goto(caja);
    const lista = page.getByRole("region", { name: "Movimientos de efectivo" });
    const abrir = async () => { if (await lista.locator("details").getAttribute("open") === null) await lista.locator("summary").click(); };
    await abrir();
    const fila = lista.getByText("Propio del turno", { exact: true }).locator("..");
    const modal = page.getByRole("dialog");
    await expect(lista.getByRole("button", { name: "Editar" })).toHaveCount(1);
    await fila.getByRole("button", { name: "Editar" }).click();
    await modal.getByLabel("Importe").fill("60"); await modal.getByLabel("Motivo de la corrección").fill("Importe contado");
    await modal.getByRole("button", { name: "Guardar cambios" }).click(); await expect(modal).toBeHidden();
    const efectivo = page.getByRole("region", { name: "Total en efectivo" });
    await expect(efectivo).toContainText("260,00");
    await fila.getByRole("button", { name: "Anular" }).click();
    await modal.getByLabel("Motivo de la corrección").fill("Ingreso duplicado");
    // Un cambio de turno o cierre mientras el diálogo ya está abierto se comprueba en el servidor.
    await db.cashHandover.create({ data: { id: cierre, closingId: cierre, senderId: uid, senderName: "Vale",
      recipientId: id + "0", recipientName: "ADMIN", currency: "ARS", sentCents: 26000 } });
    await modal.getByRole("button", { name: "Confirmar anulación" }).click();
    await expect(modal.getByRole("alert")).toContainText("pendiente");
    await db.cashHandover.update({ where: { id: cierre }, data: { cancelledAt: new Date() } });
    await page.reload(); await abrir(); await fila.getByRole("button", { name: "Anular" }).click();
    await modal.getByLabel("Motivo de la corrección").fill("Ingreso duplicado");
    const mes = await db.accountingPeriodClose.create({ data: { period: periodo, closedAt: new Date() } }); mesId = mes.id;
    await modal.getByRole("button", { name: "Confirmar anulación" }).click();
    await expect(modal.getByRole("alert")).toContainText("estado del mes");
    await page.reload(); await abrir(); await expect(lista.getByRole("button", { name: "Editar" })).toHaveCount(0);
    await db.accountingPeriodClose.delete({ where: { id: mesId } }); mesId = undefined;
    await page.reload(); await abrir(); await fila.getByRole("button", { name: "Anular" }).click();
    await modal.getByLabel("Motivo de la corrección").fill("Ingreso duplicado");
    await modal.getByRole("button", { name: "Confirmar anulación" }).click(); await expect(fila).toHaveCount(0);
    await expect(efectivo).toContainText("200,00");
    expect(await db.cashMovement.findUniqueOrThrow({ where: { id: ids[0] } })).toMatchObject({ revision: 2,
      actorId: uid, voidedAt: expect.any(Date), original: { amountCents: 10000, currency: "ARS", reason: "Propio del turno" } });
    expect(await db.auditLog.findMany({ where: { entity: "CASH_MOVEMENT", entityId: ids[0] }, orderBy: { createdAt: "asc" } })).toMatchObject([
      { actorId: uid, action: "UPDATE", summary: expect.stringContaining("Importe contado"), changes: { amountCents: { before: 10000, after: 6000 } } },
      { actorId: uid, action: "CANCEL", summary: expect.stringContaining("Ingreso duplicado") } ]);
    // Aunque vuelva a recibir la misma caja, la titular no recupera permisos del turno anterior.
    ids.push(randomUUID());
    await db.cashMovement.create({ data: { id: ids[3], actorId: uid, actorName: "Vale", currency: "ARS", amountCents: 1, reason: "Turno entregado" } });
    await page.reload(); await abrir();
    const vieja = lista.getByText("Turno entregado").locator(".."); await vieja.getByRole("button", { name: "Anular" }).click();
    await modal.getByLabel("Motivo de la corrección").fill("Intenta corregir después del relevo");
    await db.cashHandover.create({ data: { id: relevoRecibido, closingId: relevoRecibido, senderId: id + "0", senderName: "ADMIN",
      recipientId: uid, recipientName: "Vale", currency: "ARS", sentCents: 20001, receivedCents: 20001, receivedAt: new Date() } });
    await modal.getByRole("button", { name: "Confirmar anulación" }).click();
    await expect(modal.getByRole("alert")).toContainText("No podés corregir");
    await page.reload(); await abrir(); await expect(vieja.getByRole("button")).toHaveCount(0);
    expect(await db.cashMovement.findUniqueOrThrow({ where: { id: ids[3] } })).toMatchObject({ revision: 0, voidedAt: null });
  } finally {
    if (mesId) await db.accountingPeriodClose.delete({ where: { id: mesId } });
    await db.cashHandover.deleteMany({ where: { id: { in: [cierre, relevoRecibido] } } }); await db.cashMovement.deleteMany({ where: { id: { in: ids } } });
    await db.auditLog.delete({ where: { id: apertura.id } });
  }
});

test("Caja separa lo cobrado de las confirmaciones, las ventas y los recorridos", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 });
  await entrar(page);
  await expect(page.locator('.admin-sidebar a[aria-current="page"]')).toHaveText(["Caja"]);
  const resumen = page.getByRole("region", { name: "Resumen de caja en ARS" });
  const efectivo = page.getByRole("region", { name: "Cambio de turno" });
  await expect(efectivo).toContainText(/Pesos · ARS.*80\.500,00.*Dólares · USD.*0,00/);
  await expect(resumen).toContainText(/585\.000,00.*624\.500,00.*39\.500,00/);
  await expect(page.getByRole("link", { name: "Semana", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mes", exact: true })).toHaveCount(0);
  const tabla = page.getByRole("table", { name: "Cobros por servicio y medio de pago" });
  await expect(tabla.getByRole("row").filter({ hasText: "Aeropuerto" })).toContainText(/75\.000,00.*90\.500,00.*69\.500,00.*235\.000,00/);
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

test("Aeropuerto solo muestra vuelos y cobros del día elegido y abre las reservas por medio", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 });
  await entrar(page);
  const servicios = page.getByRole("table", { name: "Cobros por servicio y medio de pago" });
  const aeropuerto = servicios.getByRole("link", { name: "Ver cobros de Aeropuerto" });
  await aeropuerto.click();
  const tabla = servicios.getByRole("table", { name: "Cobros por vuelo y medio de pago" });
  const total = tabla.locator("tfoot");
  await expect(aeropuerto).toHaveAttribute("aria-expanded", "true");
  await expect(tabla).toBeVisible();
  await expect(page.getByRole("region", { name: "Resumen de caja en ARS" })).toContainText("624.500,00");
  await aeropuerto.click();
  await expect(tabla).toHaveCount(0);
  await expect(aeropuerto).toHaveAttribute("aria-expanded", "false");
  await aeropuerto.click();
  await expect(tabla.locator("tbody tr")).toHaveCount(2);
  await expect(total).toContainText(/45\.000,00.*82\.500,00.*69\.500,00.*197\.000,00/);
  await expect(tabla).not.toContainText("Lagos");
  await expect(tabla.getByRole("row").filter({ hasText: "AR1656" })).toContainText(/Arribo.*11:15.*3 cobros.*45\.000,00.*82\.500,00.*127\.500,00/);
  await expect(tabla.getByRole("row").filter({ hasText: "AR1657" })).toContainText(/Partida.*Ezeiza.*69\.500,00/);
  await expect(tabla).not.toContainText(/JA3182|AR1660|03 dic 2041/);
  await tabla.getByRole("link", { name: /AR1656.*Transferencia/ }).click();
  const reservas = page.getByRole("table", { name: "Reservas del vuelo" });
  await expect(page.getByRole("heading", { name: "AR1656 · Transferencia" })).toBeVisible();
  await expect(tabla).toContainText(/2 reservas.*82\.500,00/);
  await expect(reservas).toContainText(/Marcos Lagos.*Transferencia.*Ana Ríos.*52\.500,00/);
  await expect(reservas).toContainText(/Lucía Lagos.*Transferencia.*Ana Ríos.*30\.000,00/);
  await expect(reservas.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "Cerrar detalle" }).click();
  await expect(tabla.locator("tbody tr")).toHaveCount(2);
  const vueloActual = tabla.locator('tr[aria-current="location"]');
  await expect(vueloActual).toContainText("AR1656");
  await expect(vueloActual).toBeInViewport();
  await page.getByRole("link", { name: "Por servicio", exact: true }).last().click();
  await page.getByRole("link", { name: /Aeropuerto · Efectivo/ }).click();
  await expect(tabla.locator("tbody tr")).toHaveCount(1);
  await expect(total).toContainText("45.000,00");
  await tabla.getByRole("link", { name: /AR1656.*Efectivo/ }).click();
  await expect(reservas).toContainText("Luisa Lagos");
  await expect(reservas).not.toContainText(/Marcos Lagos|Gabriel Lagos/);
  await page.getByRole("link", { name: "Cerrar detalle" }).click();
  await expect(tabla.locator("tbody tr")).toHaveCount(1);
  const filtros = page.getByRole("navigation", { name: "Filtrar vuelos por medio de pago" });
  await filtros.getByRole("link", { name: /^Transferencia/ }).click();
  await expect(total).toContainText("82.500,00");
  await expect(tabla).not.toContainText(/JA3182|8\.000,00/);
  await tabla.getByRole("link", { name: /AR1656.*Transferencia/ }).click();
  await expect(reservas.locator("tbody tr")).toHaveCount(2);
  await expect(reservas).not.toContainText("8.000,00");
  const todos = filtros.getByRole("link", { name: "Todos", exact: true });
  await todos.click();
  await expect(todos).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: "USD", exact: true }).click();
  await expect(total).toContainText("225,00");
  await expect(tabla).not.toContainText("45.000,00");
});

test("Servicio público y Viajes especiales muestran los cobros de servicios que operan el día elegido", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page);
  const servicios = page.getByRole("table", { name: "Cobros por servicio y medio de pago" });
  const publico = servicios.getByRole("link", { name: "Ver cobros de Servicio público" });
  await publico.click();
  const salidas = servicios.getByRole("table", { name: "Cobros por salida y medio de pago" });
  await expect(salidas.getByRole("row").filter({ hasText: "08:30" })).toContainText("56.000,00");
  await expect(salidas.getByRole("row").filter({ hasText: "17:00" })).toContainText("22.500,00");
  await expect(salidas).not.toContainText(/13:40|13\.000,00/);
  await expect(salidas.locator("tfoot")).toContainText("78.500,00");
  await salidas.getByRole("link", { name: /08:30.*Transferencia/ }).click();
  const detalle = servicios.getByRole("table", { name: "Detalle de movimientos" });
  await expect(detalle).toContainText(/Luisa Lagos.*Transferencia.*56\.000,00/);
  await expect(detalle.locator("tbody tr")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const especiales = servicios.getByRole("link", { name: "Ver cobros de Viajes especiales" });
  await especiales.click();
  await expect(publico).toHaveAttribute("aria-expanded", "false");
  await expect(salidas).toHaveCount(0);
  const viajes = servicios.getByRole("table", { name: "Cobros por viaje y medio de pago" });
  await expect(viajes.getByRole("row").filter({ hasText: "Circuito de los Lagos" })).toContainText(/03 dic 2041.*04 dic 2041.*Neuquén.*85\.000,00.*35\.000,00.*120\.000,00/s);
  await expect(viajes).not.toContainText(/Grupo del 22|110\.000,00/);
  await viajes.getByRole("link", { name: /Circuito de los Lagos.*Otro/ }).click();
  await expect(detalle).toContainText(/voucher.*35\.000,00/);
  await expect(detalle.locator("tbody tr")).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe("/admin/contabilidad/caja");
  await expect(page.getByRole("region", { name: "Resumen de caja en ARS" })).toContainText("624.500,00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("el contador consulta vuelos en el celular incluso en días sin ingresos", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, 1);
  await page.getByRole("link", { name: /Detalle de Aeropuerto/ }).click();
  const tabla = page.getByRole("table", { name: "Cobros por vuelo y medio de pago" });
  await expect(tabla).toContainText(/AR1656.*04 dic 2041.*3 cobros.*45\.000,00/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tabla.getByRole("link", { name: /AR1656.*Efectivo/ }).click();
  await expect(page.getByRole("table", { name: "Reservas del vuelo" })).toContainText("Luisa Lagos");
  await expect(page.locator('a[href^="/admin/reservas/"]')).toHaveCount(0);
  await page.goto("/admin/contabilidad/caja?fecha=" + dia(9));
  await page.getByRole("link", { name: "Ver cobros de Aeropuerto" }).click();
  await expect(tabla).toContainText(/AR1660.*Sin cobros/);
  await page.getByRole("link", { name: "Día siguiente" }).click();
  await expect(page.getByRole("heading", { name: "Aeropuerto · Cobros por vuelo" })).toBeVisible();
  await expect(page.getByText("No hay vuelos para este día.")).toBeVisible();
});

test("el desglose por chofer separa los cobros de la oficina y los que no se pueden atribuir", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1020 });
  await entrar(page);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await expect(page.getByText(/2 choferes registraron.*188\.000,00/)).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Ana Ríos" })).toContainText(/3 cobros.*45\.000,00.*82\.500,00.*127\.500,00/);
  await page.getByRole("link", { name: "Ver cobros de Ana Ríos" }).click();
  await expect(page.getByRole("table")).toContainText(/Marcos Lagos.*Transferencia.*Luisa Lagos.*Efectivo/);
  await expect(page.getByRole("table")).not.toContainText("Julián Soto");
  await page.getByRole("link", { name: "Por medio de pago" }).click();
  await expect(page.getByRole("table")).toContainText("Sin medio registrado");
  await page.getByRole("link", { name: /Efectivo/, exact: true }).click();
  await expect(page.getByRole("table")).toContainText("Combustible");
  await expect(page.getByRole("table")).not.toContainText("99.900");
  await page.getByRole("link", { name: "Día anterior" }).click();
  await expect(page).toHaveURL(/fecha=2041-12-03&vista=medios/);
  await expect(page.getByRole("table")).toContainText(/Efectivo.*9\.000,00/);
  await expect(page.getByRole("table")).not.toContainText("45.000,00");
});

test("el contador consulta desde el celular sin enlaces de gestión y secretaría accede a su caja operativa", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "Cobros registrados" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Resumen de caja" })).toContainText("624.500,00");
  await expect(page.getByRole("link", { name: /Descargar Excel/ })).toHaveCount(0);
  await page.goto("/admin/contabilidad");
  await expect(page).not.toHaveURL(/admin\/contabilidad/);
});

test("la fecha y las flechas consultan un día argentino y los enlaces viejos tampoco amplían el período", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page);
  const choferes = page.getByRole("link", { name: "Por chofer", exact: true });
  await choferes.click();
  await expect(choferes).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Día siguiente" }).click();
  await expect(page).toHaveURL(/fecha=2041-12-05&vista=choferes/);
  await expect(page.getByRole("table")).toContainText(/Ana Ríos.*7\.000,00/);
  await page.locator('[data-temporal-kind="date"]').getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: /, 4 de diciembre de 2041/ }).click();
  await expect(page).toHaveURL(/fecha=2041-12-04&vista=choferes/);
  await expect(page.getByRole("table")).toContainText(/Ana Ríos.*127\.500,00/);
  await page.goto(ruta + "&month=" + mes + "&periodo=semana");
  await expect(page.getByRole("region", { name: "Resumen de caja en ARS" })).toContainText(/585\.000,00.*624\.500,00.*39\.500,00/);
  await page.getByRole("link", { name: "Hoy", exact: true }).click();
  await expect(page.getByRole("link", { name: "Hoy", exact: true })).toHaveCount(0);
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(new Date());
  await expect(page).toHaveURL(new RegExp("[?&]fecha=" + hoy));
  await page.goto("/admin/contabilidad/caja?month=" + mes + "&periodo=mes");
  await expect(page.getByRole("navigation", { name: "Día de caja" }).getByRole("link", { name: "Día siguiente" }))
    .toHaveAttribute("href", "/admin/contabilidad/caja?fecha=" + new Date(new Date(hoy + "T12:00:00Z").getTime() + 86400000).toISOString().slice(0, 10) + "&moneda=ARS");
  await expect(page.getByRole("link", { name: "Mes", exact: true })).toHaveCount(0);
});

test("el efectivo pasa de un usuario a otro con recuento y constancia de la diferencia", async ({ page }) => {
  await entrar(page, 2);
  await page.goto("/admin/contabilidad/caja");
  const turno = page.getByRole("region", { name: "Cambio de turno" });
  await turno.getByRole("button", { name: "Tomar caja" }).click();
  await expect(turno.getByText("Responsable de caja · Vale", { exact: true })).toBeVisible();
  expect(await db.auditLog.count({ where: { entity: "CASH_HANDOVER", actorId: id + "2", entityId: "oficina-apertura" } })).toBe(1);
  await turno.getByRole("button", { name: "Cerrar caja" }).click();
  const dialog = page.getByRole("dialog", { name: "Cerrar caja" });
  await dialog.getByLabel("Quién recibe la caja").selectOption(id + "0");
  await dialog.getByLabel("Pesos contados (ARS)").fill("12.500");
  await dialog.getByLabel("Dólares contados (USD)").fill("50");
  await expect(dialog.getByText(/Sobran/).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Confirmar cierre y salir" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // Restaurar la cookie anterior tampoco debe reabrir la sesión saliente.
  await page.context().addCookies(sesiones.get(2)!);
  await page.goto("/admin/contabilidad/caja");
  await expect(page).toHaveURL(/\/login$/);
  sesiones.delete(2);

  await page.context().clearCookies();
  await entrar(page);
  await page.goto("/admin/contabilidad/caja");
  const resumen = page.getByRole("region", { name: "Resumen de caja en ARS" });
  // El recuento de recepción incluye el efectivo ingresado mientras la entrega estaba pendiente.
  const intermedio = await db.cashMovement.create({ data: { id: randomUUID(), actorId: id + "0", actorName: "Oficina",
    currency: "ARS", amountCents: 100000, reason: "Ingreso entre entrega y recepción" } });
  await page.reload();
  await expect(turno.getByRole("region", { name: "Total en efectivo" }).locator("strong").first()).toContainText("13.500,00");
  const antes = await resumen.innerText();
  const entrega = turno.locator("article").filter({ hasText: "Vale" });
  await expect(turno.getByRole("heading", { name: "Total en efectivo" })).toBeVisible();
  await expect(turno.getByText("Responsable de caja · ADMIN · Recepción pendiente")).toBeVisible();
  await expect(entrega.getByText(/Pendiente de recepción/)).toBeVisible();
  await entrega.getByLabel("Pesos contados (ARS)").fill("12.400");
  await entrega.getByLabel("Dólares contados (USD)").fill("50");
  await entrega.getByRole("button", { name: "Confirmar recepción" }).click();
  await expect(entrega.getByRole("alert")).toContainText("Explicá la diferencia");
  await entrega.getByLabel("Observación").fill("Faltan cien pesos en el recuento.");
  await entrega.getByRole("button", { name: "Confirmar recepción" }).click();
  const indicador = turno.getByRole("button", { name: "Responsable de caja · ADMIN", exact: true });
  await expect(indicador).toBeVisible();
  await expect(turno.getByRole("tooltip")).toBeHidden();
  await indicador.hover();
  await expect(turno.getByRole("tooltip")).toBeVisible();
  await expect(entrega.getByText(/Diferencia/)).toContainText("100,00");
  await expect(entrega.getByRole("button")).toHaveCount(0);
  expect(await resumen.innerText()).toBe(antes);
  const fila = await db.cashHandover.findFirstOrThrow({ where: { senderId: id + "2", currency: "ARS" } });
  await expect(turno.getByText("Responsable de caja · ADMIN", { exact: true })).toBeVisible();
  const eventos = await db.auditLog.findMany({ where: { entity: "CASH_HANDOVER", entityId: fila.closingId! }, orderBy: { createdAt: "asc" } });
  expect(eventos).toMatchObject([
    { action: "CREATE", actorName: "Vale", entityLabel: "Vale → ADMIN" },
    { action: "CONFIRM", actorId: id + "0", changes: { cashARSCents: { before: 1250000, after: 1240000 }, cashUSDCents: { currency: "USD" } } }
  ]);
  await expect(turno.getByRole("region", { name: "Total en efectivo" }).locator("strong").first()).toContainText("12.400,00");
  expect(await db.cashHandover.findUniqueOrThrow({ where: { closingId_currency: { closingId: fila.closingId!, currency: "USD" } } }))
    .toMatchObject({ recipientId: id + "0", sentCents: 5000, receivedCents: 5000 });
  expect(fila).toMatchObject({ recipientId: id + "0", sentCents: 1250000, receivedCents: 1240000 });
  const manana = new Date();
  manana.setUTCDate(manana.getUTCDate() + 1);
  const fechaSiguiente = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(manana);
  await db.accountingEntry.createMany({ data: [
    { id: id + "-efectivo", amountCents: 20000, currency: "ARS", category: "OTHER", method: "CASH", occurredAt: new Date(fechaSiguiente + "T12:00:00-03:00") },
    { id: id + "-banco", amountCents: 50000, currency: "USD", category: "OTHER", method: "TRANSFER", occurredAt: new Date(fechaSiguiente + "T12:00:00-03:00") }
  ] });
  await page.goto("/admin/contabilidad/caja?fecha=" + fechaSiguiente);
  await expect(turno).toContainText(/Pesos · ARS.*12\.200,00.*Dólares · USD.*50,00/);
  await db.cashMovement.delete({ where: { id: intermedio.id } }); // Sólo fixture de este recuento.
});

test("una entrega anterior en una sola moneda se puede recibir antes del próximo cierre", async ({ page }) => {
  const anterior = await db.cashHandover.create({ data: {
    id: randomUUID(), senderId: id + "2", senderName: "Turno anterior", recipientId: id + "0", recipientName: "ADMIN",
    currency: "USD", sentCents: 0
  } });
  await entrar(page);
  await page.goto("/admin/contabilidad/caja");
  const caja = page.getByRole("region", { name: "Cambio de turno" });
  const entrega = caja.locator("article").filter({ hasText: "Turno anterior" });
  await expect(caja.getByRole("button", { name: "Cerrar caja" })).toHaveCount(0);
  await expect(entrega.getByLabel("Pesos contados (ARS)")).toHaveCount(0);
  await entrega.getByLabel("Dólares contados (USD)").fill("0");
  await entrega.getByRole("button", { name: "Confirmar recepción" }).click();
  const tomar = caja.getByRole("button", { name: "Tomar caja" });
  await expect(entrega.getByRole("button")).toHaveCount(0);
  if (await tomar.isVisible()) await tomar.click();
  await expect(caja.getByRole("button", { name: "Cerrar caja" })).toBeVisible();
  expect((await db.cashHandover.findUniqueOrThrow({ where: { id: anterior.id } })).receivedCents).toBe(0);
});

test("cancelar la entrega restituye el responsable y deja un solo evento de auditoría", async ({ page }) => {
  const cierre = randomUUID();
  await db.cashHandover.createMany({ data: ["ARS", "USD"].map(currency => ({
    id: currency === "ARS" ? cierre : randomUUID(), closingId: cierre, currency, sentCents: 0,
    senderId: id + "0", senderName: "ADMIN", recipientId: id + "2", recipientName: "Vale"
  })) });
  await entrar(page);
  await page.goto("/admin/contabilidad/caja");
  const turno = page.getByRole("region", { name: "Cambio de turno" });
  await expect(turno.getByText("Responsable de caja · Vale · Recepción pendiente")).toBeVisible();
  await turno.getByRole("button", { name: "Cancelar entrega" }).click();
  await expect(turno.getByText("Responsable de caja · ADMIN", { exact: true })).toBeVisible();
  expect(await db.auditLog.findMany({ where: { entity: "CASH_HANDOVER", entityId: cierre } })).toMatchObject([
    { action: "CANCEL", actorId: id + "0", changes: { cashResponsible: { before: "Vale", after: "ADMIN" } } }
  ]);
  await page.context().clearCookies();
  await entrar(page, 5);
  await page.getByRole("link", { name: "Ver auditoría de caja" }).click();
  await expect(page.getByLabel("Sección")).toHaveValue("CASH_HANDOVER");
  await expect(page.getByRole("row").filter({ hasText: "ADMIN canceló la entrega a Vale." })).toContainText("Responsable de caja");
});

test("secretaría adjunta el PDF al registrar una transferencia y puede sumar otro al mismo cobro", async ({ page }) => {
  const viaje = id + "-comprobante";
  await db.specialTrip.create({ data: { id: viaje, client: "Prueba oficina", destinationSearch: "Neuquén", currency: "ARS", serviceDate: fecha(4),
    billingMode: "FIXED", totalCents: 500000, legs: [], payments: [], status: "CONFIRMED" } });
  await entrar(page, 2);
  await page.goto("/admin/viajes-especiales/" + viaje);
  await page.getByText("Registrar seña o pago", { exact: true }).click();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Registrar cobro" }) });
  await form.getByLabel("Forma de pago").selectOption("Transferencia");
  const pdf = { name: "transferencia.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF") };
  await form.locator('input[type="file"]').setInputFiles(pdf);
  await form.getByLabel(/Importe recibido/).fill("6.000");
  await form.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(form.getByRole("alert")).toContainText("supera el saldo");
  expect(await db.accountingAttachment.count({ where: { targetId: { startsWith: viaje + ":" } } })).toBe(0);
  await form.getByLabel(/Importe recibido/).fill("1.200");
  await form.getByRole("button", { name: "Registrar cobro" }).click();
  const link = page.getByRole("link", { name: /transferencia.pdf/ });
  await expect(link).toBeVisible();
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  expect(await response.body()).toEqual(pdf.buffer);
  const pago = await db.specialTrip.findUniqueOrThrow({ where: { id: viaje } });
  expect(pago.payments).toEqual([expect.objectContaining({ amount: "1200.00", method: "Transferencia" })]);
  const adjuntos = page.locator(".cont-comprobante-subir").first();
  await adjuntos.locator("summary").click();
  await adjuntos.locator('input[type="file"]').setInputFiles({ ...pdf, name: "segunda-hoja.pdf" });
  await adjuntos.getByRole("button", { name: "Subir" }).click();
  await expect(page.getByRole("link", { name: /segunda-hoja.pdf/ })).toBeVisible();
  const archivos = await db.accountingAttachment.findMany({ where: { targetId: { startsWith: viaje + ":" } } });
  expect(archivos).toHaveLength(2);
  expect(new Set(archivos.map(a => a.targetId)).size).toBe(1);
  // Aun con el identificador, una cuenta de oficina no puede abrir un egreso contable.
  const egreso = await db.accountingAttachment.create({ data: {
    target: "ENTRY", targetId: id, storageKey: archivos[0].storageKey, fileName: "egreso.pdf",
    contentType: pdf.mimeType, size: pdf.buffer.length
  } });
  expect((await page.request.get("/admin/contabilidad/comprobante/" + egreso.id)).status()).toBe(404);
  await page.goto("/admin/contabilidad/caja");
  await expect(page.getByRole("region", { name: "Cobros registrados" })).toContainText(/1.200,00/);
});

test("movimientos manuales aparecen en Caja sin modificar las ventas", async ({ page }) => {
  await entrar(page);
  await page.goto("/admin/contabilidad/caja");
  const resumen = page.getByRole("region", { name: "Resumen de caja en ARS" });
  const importes = resumen.locator("strong");
  const [neto, cobrado] = await importes.allInnerTexts();
  const verificarResumen = async (importe: string, cantidad: string) => {
    await expect(importes.nth(0)).toHaveText(neto);
    await expect(importes.nth(1)).toHaveText(cobrado);
    await expect(importes.nth(2)).toContainText(importe);
    await expect(resumen.getByText(cantidad, { exact: true })).toBeVisible();
  };
  for (const tipo of ["Ingreso", "Egreso"]) {
    await page.getByRole("button", { name: tipo, exact: true }).click();
    const modal = page.getByRole("dialog");
    const moneda = modal.getByRole("radiogroup", { name: "Moneda" });
    const pesos = moneda.getByRole("radio", { name: /Pesos/ });
    const dolares = moneda.getByRole("radio", { name: /Dólares/ });
    await expect(pesos).toBeChecked();
    await dolares.check();
    await expect(dolares).toBeChecked();
    await pesos.check();
    const ancho = await moneda.evaluate(el => el.clientWidth);
    expect(await modal.getByLabel("Motivo").evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(ancho - 2);
    await modal.getByLabel("Importe").fill("500");
    await modal.getByLabel("Motivo").fill(tipo + " de prueba");
    await modal.getByRole("button", { name: "Confirmar " + tipo.toLowerCase() }).click();
    await expect(modal).toBeHidden();
    const fila = page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Caja/ }) });
    await expect(fila.getByRole("cell").first()).toContainText(tipo === "Ingreso" ? "500,00" : "$ 0,00");
    await expect(fila.getByRole("cell").last()).toHaveText("—");
  }
  const tabla = page.getByRole("table", { name: "Cobros por servicio y medio de pago" });
  await tabla.getByRole("button", { name: /^Caja/ }).click();
  await expect(tabla.getByText("Ingreso de prueba")).toBeVisible();
  await expect(tabla.getByText("Egreso de prueba")).toBeVisible();
  await expect(tabla).toContainText(/ADMIN.*Egreso de prueba/);
  await page.getByRole("link", { name: "Por medio de pago" }).click();
  const arqueo = page.getByRole("table", { name: "Arqueo por medio de pago" });
  await expect(arqueo.getByRole("row", { name: /Efectivo/ })).toContainText(/Efectivo2.*500,00.*500,00.*0,00/);
  const totales = arqueo.getByRole("row", { name: /Total/ }).getByRole("cell");
  await expect(totales.nth(2)).toHaveText("$ 500,00");
  await expect(totales.last()).toHaveText(neto);
  await arqueo.getByRole("link", { name: "Efectivo" }).click();
  const detalle = page.getByRole("table", { name: "Detalle de movimientos" });
  await expect(detalle.getByRole("row", { name: /Ingreso de prueba/ })).toContainText(/Ingreso de caja.*ADMIN.*500,00/);
  await expect(detalle.getByRole("row", { name: /Egreso de prueba/ })).toContainText(/Egreso de caja.*ADMIN.*-.*500,00/);
  await page.getByRole("link", { name: "Por servicio", exact: true }).click();
  await tabla.getByRole("button", { name: /^Caja/ }).click();
  await verificarResumen("500,00", "1 egreso");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tabla.getByText("Ingreso de prueba")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const egreso = await db.cashMovement.findFirstOrThrow({ where: { actorId: id + "0", reason: "Egreso de prueba" } });
  const fila = tabla.getByText("Egreso de prueba", { exact: true }).locator("..");
  await fila.getByRole("button", { name: "Editar" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByRole("radio", { name: /Pesos/ })).toBeChecked();
  expect(await dialogo.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(dialogo.getByLabel("Importe")).toHaveValue("500,00");
  await dialogo.getByLabel("Importe").fill("320,25");
  await dialogo.getByLabel("Motivo", { exact: true }).fill("Cambio corregido");
  await dialogo.getByLabel("Motivo de la corrección").fill("Importe mal cargado");
  await dialogo.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(dialogo).toBeHidden();
  await verificarResumen("320,25", "1 egreso");
  const corregida = tabla.getByText("Cambio corregido", { exact: true }).locator("..");
  await expect(corregida).toContainText("320,25");
  await corregida.getByRole("button", { name: "Anular" }).click();
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await corregida.getByRole("button", { name: "Anular" }).click();
  await dialogo.getByLabel("Motivo de la corrección").fill("No correspondía retirar");
  await dialogo.getByRole("button", { name: "Confirmar anulación" }).click();
  await expect(dialogo).toBeHidden();
  await expect(corregida).toHaveCount(0);
  expect(await db.cashMovement.findUnique({ where: { id: egreso.id } })).toMatchObject({ revision: 2, voidedAt: expect.any(Date), original: { amountCents: -50000, reason: "Egreso de prueba", currency: "ARS" } });
  expect(await db.auditLog.findMany({ where: { entity: "CASH_MOVEMENT", entityId: egreso.id }, orderBy: { createdAt: "asc" } })).toMatchObject([
    { action: "CREATE" },
    { action: "UPDATE", actorId: id + "0", changes: { amountCents: { before: -50000, after: -32025 } } },
    { action: "CANCEL", actorId: id + "0", summary: expect.stringContaining("No correspondía retirar") }
  ]);
  await verificarResumen("0,00", "0 egresos");
});

test("secretaría registra efectivo durante el turno de otra persona sin poder cerrarlo", async ({ page }) => {
  const cierre = randomUUID();
  await db.cashHandover.createMany({ data: ["ARS", "USD"].map(currency => ({
    id: randomUUID(), closingId: cierre, currency, sentCents: 0, receivedCents: 0, receivedAt: new Date(),
    senderId: id + "2", senderName: "Vale", recipientId: id + "0", recipientName: "ADMIN"
  })) });
  await entrar(page, 2);
  await page.goto("/admin/contabilidad/caja");
  await expect(page.getByText("Responsable de caja · ADMIN", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar caja" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ingreso", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Importe").fill("750");
  await modal.getByLabel("Motivo").fill("Cambio de oficina");
  await modal.getByRole("button", { name: "Confirmar ingreso" }).click();
  await expect(modal).toBeHidden();
  const movimiento = await db.cashMovement.findFirstOrThrow({ where: { actorId: id + "2", reason: "Cambio de oficina" } });
  expect(movimiento).toMatchObject({ actorName: "Vale", amountCents: 75000 });
  expect(await db.auditLog.count({ where: { entity: "CASH_MOVEMENT", actorId: id + "2", entityId: movimiento.id } })).toBe(1);
  await page.context().clearCookies();
  await entrar(page);
  await page.goto("/admin/contabilidad/caja");
  await page.getByRole("button", { name: "Cerrar caja" }).click();
  const pesos = modal.getByLabel("Pesos contados (ARS)");
  await pesos.fill("700");
  await expect(modal.getByText(/Faltan/)).toContainText("50,00");
  await pesos.fill("750");
  await expect(modal.getByText("Coincide")).toBeVisible();
  await modal.getByLabel("Dólares contados (USD)").fill("0");
  await modal.getByLabel("Quién recibe la caja").selectOption(id + "2");
  await db.cashMovement.create({ data: { id: randomUUID(), actorId: id + "2", actorName: "Vale", currency: "ARS", amountCents: -100, reason: "Retiro" } });
  await modal.getByRole("button", { name: "Confirmar cierre y salir" }).click();
  await expect(modal.getByRole("alert")).toContainText("El saldo cambió");
});

test("Caja en vivo avisa a ambos operadores y conserva la carga al cambiar el efectivo", async ({ page, browser }) => {
  const otra = await browser.newPage();
  const caja = "/admin/contabilidad/caja";
  const motivo = "Prueba simultánea " + id;
  try {
    await Promise.all([entrar(page), entrar(otra, 2)]);
    await Promise.all([page.goto(caja), otra.goto(caja)]);
    const efectivo = otra.locator('section[aria-label="Total en efectivo"]');
    const antes = await efectivo.innerText();
    await page.getByRole("button", { name: "Ingreso", exact: true }).click();
    await otra.getByRole("button", { name: "Egreso", exact: true }).click();
    const ingreso = page.getByRole("dialog");
    const egreso = otra.getByRole("dialog");
    await expect(ingreso).toContainText("Vale está cargando un egreso");
    await expect(egreso).toContainText("ADMIN está cargando un ingreso");
    await egreso.getByLabel("Motivo").fill("Mi borrador");
    await ingreso.getByLabel("Importe").fill("372");
    await ingreso.getByLabel("Motivo").fill(motivo);
    await ingreso.getByRole("button", { name: "Confirmar ingreso" }).click();
    await expect(ingreso).toBeHidden();
    await expect(egreso).toContainText("Se modificó la caja");
    await expect(egreso).not.toContainText("ADMIN está cargando");
    await expect.poll(() => efectivo.innerText(), { timeout: 5000 }).not.toBe(antes);
    await expect(egreso.getByLabel("Motivo")).toHaveValue("Mi borrador");
    await egreso.getByRole("button", { name: "Cancelar" }).click();
    await expect.poll(() => db.cashEditor.count({ where: { userId: { startsWith: id } } })).toBe(0);
  } finally {
    await otra.close();
    await db.cashMovement.deleteMany({ where: { actorId: id + "0", reason: motivo } });
  }
});

test("administración cierra el turno de otra persona y al cancelar devuelve la caja a su responsable", async ({ page }) => {
  const previo = randomUUID();
  await db.cashHandover.createMany({ data: ["ARS", "USD"].map(currency => ({
    id: randomUUID(), closingId: previo, currency, sentCents: 0, receivedCents: 0, receivedAt: new Date(),
    senderId: id + "5", senderName: "SUPERADMIN", recipientId: id + "2", recipientName: "Vale"
  })) });
  const caja = "/admin/contabilidad/caja";
  await entrar(page, 5);
  await page.goto(caja);
  const cerrar = page.getByRole("button", { name: "Cerrar caja" });
  await expect(cerrar).toBeVisible();
  await page.context().clearCookies();
  await entrar(page);
  await page.goto(caja);
  await cerrar.click();
  const dialogo = page.getByRole("dialog", { name: "Cerrar caja" });
  await expect(dialogo).toContainText("Vas a cerrar el turno de Vale");
  await dialogo.getByLabel("Quién recibe la caja").selectOption(id + "5");
  await dialogo.getByLabel("Pesos contados (ARS)").fill("0");
  await dialogo.getByLabel("Dólares contados (USD)").fill("0");
  await dialogo.getByRole("button", { name: "Confirmar cierre y salir" }).click();
  await expect(page).toHaveURL(/\/login$/);
  sesiones.delete(0);
  const entrega = await db.cashHandover.findFirstOrThrow({ where: {
    senderId: id + "0", recipientId: id + "5", currency: "ARS", receivedAt: null, cancelledAt: null
  } });
  const where = { entity: "CASH_HANDOVER", entityId: entrega.closingId! };
  expect(await db.auditLog.findFirstOrThrow({ where: { ...where, action: "CREATE" } })).toMatchObject({
    actorId: id + "0", actorRole: "ADMIN", changes: { cashResponsible: { before: "Vale", after: "SUPERADMIN" } }
  });
  await entrar(page);
  await page.goto(caja);
  await expect(cerrar).toHaveCount(0);
  await page.getByRole("button", { name: "Cancelar entrega" }).click();
  await expect(page.getByText("Responsable de caja · Vale", { exact: true })).toBeVisible();
  expect(await db.auditLog.findFirstOrThrow({ where: { ...where, action: "CANCEL" } })).toMatchObject({
    actorId: id + "0", changes: { cashResponsible: { before: "SUPERADMIN", after: "Vale" } }
  });
});
test("el resumen mensual abre los cobros de aeropuerto y mantiene el filtro al volver de la reserva", async ({ page }) => {
  const codigoReserva = "ARC-" + id.toUpperCase();
  await db.reservation.update({ where: { id: id + "0" }, data: { code: codigoReserva } });
  await entrar(page);
  await page.goto("/admin/contabilidad?month=" + mes);
  const servicio = page.getByRole("region", { name: "Cobros por servicio" }).getByRole("link", { name: /Aeropuerto/ });
  await expect(servicio).toContainText("251.000,00");
  await expect(servicio).toContainText("225,00");
  await servicio.click();
  await expect(page.locator("select[name=servicioIngreso]")).toHaveValue("aeropuerto");
  await expect(page.locator("select[name=estadoIngreso]")).toHaveValue("cobrado");
  await expect(page.locator(".cont-ingresos-total")).toContainText("9 movimientos");
  const reserva = page.locator(`.cont-tabla-ingresos a[href*="/admin/reservas/${codigoReserva}"]`);
  await reserva.click();
  await page.getByRole("link", { name: /Volver a (Ingresos|Contabilidad|cobros)/i }).first().click();
  await expect(page.locator("select[name=servicioIngreso]")).toHaveValue("aeropuerto");
  await page.locator("select[name=estadoIngreso]").selectOption("confirmado");
  await page.locator("form").filter({ has: page.locator("[name=qIngresos]") }).getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(page.locator(".cont-ingresos-total")).toContainText("1 movimiento");
  await expect(page.locator(".cont-ingresos-total")).toContainText("12.000,00");
});
