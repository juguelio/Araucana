import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
test.afterAll(() => db.$disconnect());

for (const role of ["ADMIN", "SECRETARY"] as const) {
  test(`Agencias se abre desde el CRM con las pestañas de ${role}`, async ({ page }) => {
    const password = randomUUID();
    const email = `crm-${password}@example.test`;
    const user = await db.user.create({ data: { role, email, isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    try {
      expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
      await page.goto("/admin/clientes");
      const menu = page.getByRole("navigation", { name: "Administración", exact: true });
      const crm = menu.getByRole("link", { name: "CRM", exact: true });
      const tabs = page.getByRole("navigation", { name: "Secciones del CRM" });
      await expect(menu.getByRole("link", { name: "Agencias" })).toHaveCount(0);
      await expect(crm).toHaveAttribute("aria-current", "page");
      await crm.click();
      if (role === "ADMIN") {
        await expect(tabs.getByRole("link", { name: "Empleados" })).toHaveAttribute("aria-current", "page");
        await tabs.getByRole("link", { name: "Pasajeros" }).click();
        await expect(tabs.getByRole("link", { name: "Pasajeros" })).toHaveAttribute("aria-current", "page");
        await expect(crm).toHaveAttribute("aria-current", "page");
        await tabs.getByRole("link", { name: "Agencias" }).click();
      } else {
        await expect(tabs.getByRole("link")).toHaveCount(1);
      }
      await expect(tabs.getByRole("link", { name: "Agencias" })).toHaveAttribute("aria-current", "page");
      await page.getByRole("link", { name: "Nueva agencia" }).click();
      await expect(page.getByLabel("Nombre en el panel")).toBeVisible();
    } finally {
      await db.user.delete({ where: { id: user.id } });
    }
  });
}

test("sólo muestra agencias y permite dar de alta a un cliente desde Nueva agencia", async ({ page }) => {
  const token = randomUUID();
  const email = `directorio-${token}@example.test`;
  const agencia = `Agencia ${token}`;
  const cliente = `Grupo ${token}`;
  const user = await db.user.create({ data: { role: "SECRETARY", email, isActive: true, passwordHash: await bcrypt.hash(token, 4) } });
  try {
    await db.referralAgency.create({ data: { name: agencia, nameKey: agencia.toLowerCase() } });
    const viaje = { contactName: "Contacto del viaje", contactPhone: "2995550101", serviceDate: new Date("2026-12-01"), status: "CONFIRMED", legs: [], payments: [], currency: "ARS", billingMode: "ACCOUNT", destinationSearch: "Traful" };
    await db.specialTrip.createMany({ data: [agencia.toUpperCase(), cliente, ` ${cliente.toUpperCase()} `].map(client => ({ ...viaje, client })) });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.goto(`/admin/clientes?q=${token}`);
    const tabla = page.getByRole("table", { name: "Directorio de agencias" });
    await expect(tabla.getByRole("row")).toHaveCount(2);
    await expect(tabla.getByRole("rowheader")).toHaveText(agencia);
    await page.goto(`/admin/clientes?viajes=1&q=${token}`);
    await expect(tabla.getByRole("row")).toHaveCount(2);
    await expect(page.getByRole("checkbox", { name: /Incluir clientes/ })).toHaveCount(0);
    await page.getByRole("link", { name: "Nueva agencia" }).click();
    await page.getByLabel("Nombre del cliente de viajes especiales").fill(token);
    await page.getByRole("button", { name: "Buscar cliente" }).click();
    const candidatos = page.getByRole("region", { name: "Usar un cliente existente" });
    await expect(candidatos.getByRole("link")).toHaveCount(1);
    await candidatos.getByRole("link").click();
    const nombre = await page.getByLabel("Nombre en el panel").inputValue();
    expect(nombre.toLowerCase()).toBe(cliente.toLowerCase());
    await expect(page.getByLabel("Contacto", { exact: true })).toHaveValue("Contacto del viaje");
    await expect(page.getByLabel("Teléfono", { exact: true })).toHaveValue("2995550101");
    expect(await db.referralAgency.count({ where: { nameKey: cliente.toLowerCase() } })).toBe(0);
    await page.getByRole("button", { name: "Guardar agencia" }).click();
    await expect(page.getByRole("region", { name: "Datos de la agencia" })).toContainText("Contacto del viaje");
    await page.goto(`/admin/clientes?q=${token}`);
    await expect(tabla.getByRole("row")).toHaveCount(3);
    await page.goto(`/admin/clientes?nuevo=1&buscar=${token}`);
    await expect(candidatos).toContainText("No hay clientes pendientes de alta");
    await page.getByLabel("Nombre en el panel").fill(`Manual ${token}`);
    await page.getByRole("button", { name: "Guardar agencia" }).click();
    await expect(page.getByRole("heading", { name: `Manual ${token}`, exact: true })).toBeVisible();
  } finally {
    await db.specialTrip.deleteMany({ where: { client: { contains: token, mode: "insensitive" } } });
    await db.referralAgency.deleteMany({ where: { nameKey: { in: [agencia.toLowerCase(), cliente.toLowerCase(), `manual ${token}`] } } });
    await db.user.delete({ where: { id: user.id } });
  }
});

test("liquida traslados netos, excursiones con comisión y pagos de la agencia", async ({ page }) => {
  page.setDefaultTimeout(12000);
  const token = randomUUID();
  const agency = `7 Lagos ${token.slice(0, 8)}`;
  const email = `agencias-${token}@example.test`;
  const actor = await db.user.create({ data: { email, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(token, 4) } });
  try {
    await db.referralAgency.create({ data: { name: agency, nameKey: agency.toLowerCase() } });
    const passenger = await db.passenger.create({ data: {
      id: token, firstName: "Pasajero", lastName: "Prueba", email, phone: "", documentType: "DNI", documentId: token
    } });
    const route = await db.travelRoute.create({ data: {
      slug: token, from: "CPC", to: "SMA", via: "Directo", durationMin: 60, priceCents: 1200000,
      category: "Aeropuerto", description: "Prueba", stops: [], bookingMode: "AIRPORT"
    } });
    await db.reservation.create({ data: {
      routeId: route.id, code: token.toUpperCase(), shortCode: token.slice(0, 8), bookingMode: "AIRPORT", passengerCount: 2,
      totalCents: 3600000, referredBy: agency,
      passengerId: passenger.id
    } });
    await db.reservation.create({ data: {
      routeId: route.id, code: token.toUpperCase() + "-C", shortCode: token.slice(0, 8) + "-C", status: "CANCELLED",
      totalCents: 0, referredBy: agency, passengerId: passenger.id
    } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.goto("/admin/clientes");
    const directory = page.getByRole("table", { name: "Directorio de agencias" });
    await expect(directory.getByRole("button", { name: "Copiar datos fiscales" })).toHaveCount(0);
    await directory.getByRole("link", { name: agency, exact: true }).click();
    const account = page.getByRole("region", { name: "Cuenta corriente", exact: true });
    await expect(account).toBeVisible();
    await expect(page.getByRole("table", { name: "Reservas derivadas" })).toHaveCount(0);
    const tabs = page.getByRole("navigation", { name: "Ficha de agencia" });
    await tabs.getByRole("link", { name: "Reservas (2)" }).click();
    const referrals = page.getByRole("table", { name: "Reservas derivadas" });
    const bookingLink = referrals.getByRole("link", { name: token.slice(0, 8), exact: true });
    await expect(bookingLink).toHaveAttribute("href", `/admin/reservas/${token.toUpperCase()}`);
    await expect(referrals.getByRole("row").filter({ hasText: "Cancelada" })).toContainText(token.slice(0, 8) + "-C");
    await bookingLink.click();
    await expect(page.getByRole("heading", { name: "Pasajero Prueba", exact: true })).toBeVisible();
    await page.goBack();
    await tabs.getByRole("link", { name: "Servicios y tarifas" }).click();
    const moves = page.getByRole("region", { name: "Movimientos de la agencia" });
    await page.getByText("Agregar servicio al catálogo", { exact: true }).click();
    await page.getByLabel("Nombre del servicio").fill("Excursión de prueba");
    await page.getByRole("button", { name: "Agregar servicio", exact: true }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Excursión de prueba" })).toBeVisible();
    await tabs.getByRole("link", { name: "Cuenta corriente" }).click();
    await moves.getByRole("button", { name: "Registrar servicio" }).click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Reserva derivada").selectOption({ index: 1 });
    await expect(modal.getByLabel("Pasajeros", { exact: true })).toHaveValue("2");
    await modal.getByLabel("Adicional total de la agencia").fill("6000");
    await modal.getByLabel("Cobrado por Araucana").fill("31000");
    await modal.getByRole("button", { name: "Registrar movimiento" }).click();
    await expect(modal.getByRole("alert")).toContainText("supera el precio");
    await expect(modal.getByLabel("Adicional total de la agencia")).toHaveValue("6000");
    await modal.getByLabel("Cobrado por Araucana").fill("5000");
    await modal.getByRole("button", { name: "Registrar movimiento" }).click();
    await expect(account).toContainText(/Nos deben.*19.000/);
    await expect(tabs.getByRole("link", { name: "Reservas (2)" })).toBeVisible();
    await expect(moves).toContainText(/Adicional de la agencia.*6.000/);
    await moves.getByRole("button", { name: "Registrar servicio" }).click();
    await modal.getByLabel("Movimiento", { exact: true }).selectOption("AGENCY_SERVICE");
    await modal.getByLabel("Servicio de la agencia").selectOption({ label: "Excursión de prueba" });
    await modal.getByLabel("Precio total del servicio").fill("10000");
    await modal.getByLabel("Cobrado por Araucana", { exact: true }).first().fill("10000");
    await modal.getByRole("button", { name: "Registrar movimiento" }).click();
    await expect(account).toContainText(/Nos deben.*11.000/);
    await account.getByRole("button", { name: "Registrar cobro" }).click();
    await modal.getByLabel("Concepto", { exact: true }).fill("Liquidación");
    await modal.getByLabel("Importe", { exact: true }).fill("11000");
    await expect(modal.getByRole("status")).toContainText("Cuenta al día");
    await modal.getByRole("button", { name: "Guardar cobro" }).click();
    await expect(account).toContainText("Cuenta al día");
    const transferRow = moves.getByRole("row").filter({ hasText: "Traslado al aeropuerto" });
    await transferRow.getByText("Actualizar cobros").click();
    await modal.getByLabel("Cobrado por Araucana").fill("7000");
    await modal.getByRole("button", { name: "Guardar cobros acumulados" }).click();
    await expect(account).toContainText(/Les debemos.*2.000/);
    await page.goto("/admin/clientes");
    await expect(page.getByRole("row").filter({ hasText: agency })).toContainText(/Les debemos.*2.000/);
    await page.getByRole("link", { name: `Ver reservas derivadas de ${agency}` }).click();
    await expect(bookingLink).toBeVisible();
  } finally {
    await db.$transaction([
      db.agencyMovement.deleteMany({ where: { agencyName: agency } }),
      db.agencyService.deleteMany({ where: { agencyName: agency } }),
      db.reservation.deleteMany({ where: { referredBy: agency } }),
      db.travelRoute.deleteMany({ where: { slug: token } }),
      db.passenger.deleteMany({ where: { id: token } }),
      db.referralAgency.deleteMany({ where: { name: agency } }),
      db.user.delete({ where: { id: actor.id } })
    ]);
  }
});

test("ordena todas las columnas del directorio y conserva la búsqueda", async ({ page }) => {
  const token = randomUUID();
  const email = `orden-${token}@example.test`;
  const [a, b, c] = ["Agencia 2", "Agencia 10", "Agencia 20"].map(n => `${n} ${token}`);
  const names = [a, b, c];
  const actor = await db.user.create({ data: { role: "ADMIN", email, isActive: true, passwordHash: await bcrypt.hash(token, 4) } });
  try {
    await db.referralAgency.createMany({ data: [
      { name: a, nameKey: a.toLowerCase(), cuit: "30-00000000-7", contactName: "Zulu", taxCondition: "Exento" },
      { name: b, nameKey: b.toLowerCase(), cuit: "20-00000000-1", email: "alfa@example.test", taxCondition: "Monotributo" },
      { name: c, nameKey: c.toLowerCase() }
    ] });
    await db.passenger.create({ data: { id: token, firstName: "Prueba", lastName: "Orden", documentId: token, phone: "", email, documentType: "DNI" } });
    await db.reservation.createMany({ data: Array.from({ length: 12 }, (_, i) => ({
      referredBy: i < 10 ? a : b, code: `${token}-${i}`, shortCode: `${token.slice(0, 8)}-${i}`, passengerId: token, totalCents: 0
    })) });
    const movimiento = { date: new Date("2026-12-01"), description: "Prueba", totalCents: 100, commissionBps: 0, collectedHereCents: 0, collectedThereCents: 0 };
    for (const currency of ["ARS", "USD"]) {
      await db.agencyMovement.createMany({ data: [a, b].map((agencyName, i) => ({
        ...movimiento, id: randomUUID(), currency, agencyName,
        kind: (currency === "ARS") === (i === 0) ? "PAID_TO_AGENCY" : "RECEIVED_FROM_AGENCY"
      })) });
    }
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.goto(`/admin/clientes?q=${token}`);
    const table = page.getByRole("table", { name: "Directorio de agencias" });
    const rows = table.getByRole("rowheader");
    const cases: [string, string[], string[]][] = [
      ["Nombre", [a, b, c], [c, b, a]], ["CUIT", [b, a, c], [a, b, c]],
      ["Condición fiscal", [a, b, c], [b, a, c]], ["Contacto", [b, a, c], [a, b, c]],
      ["Reservas", [c, b, a], [a, b, c]], ["Cuenta corriente (ARS)", [b, a, c], [a, b, c]],
      ["Cuenta corriente (USD)", [a, b, c], [b, a, c]]
    ];
    await expect(table.getByRole("columnheader")).toHaveCount(cases.length);
    for (const [label, asc, desc] of cases) {
      const header = table.getByRole("columnheader", { name: label, exact: true });
      if (label !== "Nombre") await header.getByRole("link").click();
      await expect(header).toHaveAttribute("aria-sort", "ascending");
      await expect(rows).toHaveText(asc);
      await header.getByRole("link").click();
      await expect(header).toHaveAttribute("aria-sort", "descending");
      await expect(rows).toHaveText(desc);
    }
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(rows).toHaveText([b, a, c]);
    await table.getByRole("link", { name: a, exact: true }).click();
    const tabs = page.getByRole("navigation", { name: "Ficha de agencia" });
    const account = page.getByRole("region", { name: "Cuenta corriente", exact: true });
    await expect(account).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await account.getByRole("button", { name: "Registrar pago" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: /Moneda/ }).selectOption("USD");
    await dialog.getByLabel("Importe", { exact: true }).fill("1");
    await expect(dialog.getByRole("status")).toContainText("Cuenta al día");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await tabs.getByRole("link", { name: "Datos de agencia" }).click();
    const details = page.getByRole("region", { name: "Datos de la agencia" });
    await details.getByRole("button", { name: "Editar datos de la agencia" }).click();
    await dialog.getByLabel("Contacto", { exact: true }).fill("Oficina de reservas");
    await dialog.getByRole("button", { name: "Guardar agencia" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(details).toContainText("Oficina de reservas");
  } finally {
    await db.$transaction([
      db.agencyMovement.deleteMany({ where: { agencyName: { in: names } } }),
      db.reservation.deleteMany({ where: { passengerId: token } }),
      db.passenger.deleteMany({ where: { id: token } }),
      db.referralAgency.deleteMany({ where: { name: { in: names } } }),
      db.user.delete({ where: { id: actor.id } })
    ]);
  }
});

test("scroll continuo en pasajeros conserva el orden y reinicia la tabla al ordenar", async ({ page }) => {
  const token = randomUUID();
  const email = `scroll-${token}@example.test`;
  const names = Array.from({ length: 57 }, (_, i) => `Persona ${String(i).padStart(2, "0")}`);
  const user = await db.user.create({ data: { role: "ADMIN", email, isActive: true, passwordHash: await bcrypt.hash(token, 4) } });
  try {
    await db.passenger.createMany({ data: names.map((firstName, i) => ({
      firstName, lastName: token, documentType: "", documentId: "", email: `${i}-${email}`, phone: ""
    })) });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
    await page.setViewportSize({ width: 390, height: 760 });
    await page.goto(`/admin/pasajeros?q=${token}&orden=pasajero&dir=asc`);
    const rows = page.locator(".data-table tbody tr");
    const nav = page.getByRole("navigation", { name: "Paginación de pasajeros" });
    await expect(rows).toHaveCount(25);
    for (const count of [50, 57]) {
      await nav.scrollIntoViewIfNeeded();
      await expect(rows).toHaveCount(count);
      await expect(nav).toContainText(`Mostrando 1–${count} de 57`);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
      await expect(rows.locator("th")).toHaveText(names.slice(0, count).map(name => name + " " + token));
    }
    await expect(nav.getByRole("link", { name: /Siguiente/ })).toHaveCount(0);
    await page.getByRole("columnheader", { name: /Pasajero/ }).getByRole("link").click();
    await expect(rows).toHaveCount(25);
    await expect(rows.first()).toContainText("Persona 56");
    await expect(nav).toContainText("Mostrando 1–25 de 57");
  } finally {
    await db.passenger.deleteMany({ where: { lastName: token } });
    await db.user.delete({ where: { id: user.id } });
  }
});
