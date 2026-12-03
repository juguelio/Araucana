import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { emptyLeg } from "../../src/lib/special-trips/data";

if (process.env.E2E_ISOLATED_DATABASE !== "1" || !process.env.E2E_DATABASE_URL) throw new Error("Se requiere una base aislada.");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const email = `especial-${suffix}@example.com`;
const password = `Prueba-${suffix}`;
let tripId: string;
let vehicleId: string;

test.beforeAll(async () => {
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const vehicle = await db.vehicle.create({ data: { name: "Minibús de prueba", internalNumber: "24", licensePlate: "AA 000 ZZ" } });
  vehicleId = vehicle.id;
  const trip = await db.specialTrip.create({ data: {
    client: "Grupo de prueba", status: "CONFIRMED", passengers: 16, contactName: "Sofía", contactPhone: "+5492944000000",
    serviceDate: new Date("2032-04-21"), endDate: new Date("2032-04-22"),
    destinationSearch: "Villa Traful", notes: "Encuentro en la entrada principal.",
    billingMode: "ACCOUNT", currency: "ARS", payments: [{ kind: "DEPOSIT", date: "2032-04-01", amount: "5000", note: "Seña" }], invoice: "Factura interna de prueba",
    legs: [
      { ...emptyLeg, origin: "San Martín de los Andes", destination: "Villa Traful", departure: "2032-04-21T08:15",
        points: [{ name: "Lago Hermoso", amount: "", date: "2032-04-21" }] },
      { ...emptyLeg, description: "Regreso al punto de encuentro", stops: "Parador del lago\nCentro" }
    ],
    assignments: { create: { vehicleId, startsAt: new Date("2032-04-21T10:00Z"), endsAt: new Date("2032-04-22T22:00Z") } }
  } });
  tripId = trip.id;
});

test.afterAll(async () => {
  if (tripId) await db.specialTrip.delete({ where: { id: tripId } });
  if (vehicleId) await db.vehicle.delete({ where: { id: vehicleId } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("WhatsApp dirige la orden del viaje al chofer y conserva su enlace público", async ({ page, browser }) => {
  const driver = await db.user.create({ data: {
    email: `chofer-especial-${suffix}@example.com`, role: "DRIVER", name: "Chofer de prueba",
    driverProfile: { create: { phone: "+5492972123456", documentNumber: "11111111", licenseCategory: "D3",
      licenseExpiresAt: new Date("2032-01-01"), criminalRecordExpiresAt: new Date("2032-01-01") } }
  } });
  try {
    await db.specialTripAssignment.updateMany({ where: { tripId }, data: { driverId: driver.id } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/viajes-especiales/${tripId}/orden-de-servicio`);
    const send = page.getByRole("link", { name: "Enviar por WhatsApp a Chofer de prueba" });
    const href = new URL((await send.getAttribute("href"))!);
    expect(href.origin + href.pathname).toBe("https://wa.me/5492972123456");
    const publicPage = await browser.newPage();
    try {
      await publicPage.goto(href.searchParams.get("text")!.split("\n").at(-1)!);
      await expect(publicPage.locator("article.orden")).toContainText("Grupo de prueba");
      const contacto = publicPage.getByRole("link", { name: "Avisar llegada por WhatsApp" });
      await expect(contacto).toBeVisible();
      const aviso = new URL((await contacto.getAttribute("href"))!);
      expect(aviso.origin + aviso.pathname).toBe("https://wa.me/5492944000000");
      expect(aviso.searchParams.get("text")).toBe("¡Hola! Somos de Araucana. Ya estamos afuera 😊");
    } finally {
      await publicPage.close();
    }
  } finally {
    await db.specialTripAssignment.updateMany({ where: { tripId }, data: { driverId: null } });
    await db.user.delete({ where: { id: driver.id } });
  }
});

test("secretaría imprime la orden del viaje y el chofer abre la misma hoja en el celular", async ({ page, browser }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto(`/admin/viajes-especiales/${tripId}`);
  await page.getByRole("link", { name: "Orden de servicio" }).click();

  const order = page.locator("article.orden");
  const logo = order.getByRole("img", { name: "La Araucana Viajes S.R.L." });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveJSProperty("naturalWidth", 320);
  await expect(order).toContainText("Grupo de prueba");
  await expect(order).toContainText("San Martín de los Andes → Villa Traful");
  await expect(order).toContainText("08:15 (Argentina)");
  await expect(order).toContainText("Lago Hermoso · 21/04/2032");
  await expect(order).toContainText("Regreso al punto de encuentro");
  await expect(order).toContainText("Parador del lago");
  await expect(order).toContainText("Interno 24");
  await expect(order).toContainText("Chofer sin asignar");
  await expect(order).not.toContainText("Factura interna");
  const content = await order.innerText();
  const link = await page.locator(".orden-link-url").innerText();
  await page.emulateMedia({ media: "print" });
  await expect(logo).toBeVisible();
  await expect(page.getByText("Firma del chofer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimir" })).toBeHidden();
  await expect(page.locator(".orden-link-url")).toBeHidden();
  await expect(page.locator(".admin-sidebar")).toBeHidden();

  const driver = await browser.newPage({ viewport: { width: 375, height: 740 } });
  try {
    await driver.goto(link);
    await expect(driver.locator("article.orden")).toHaveText(await order.textContent() ?? "");
    expect(await driver.locator("article.orden").innerText()).toBe(content);
    expect(await driver.locator("article").evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
    await expect(driver.getByRole("link", { name: "+5492944000000" })).toHaveAttribute("href", "tel:+5492944000000");
    const before = await db.specialTrip.findUniqueOrThrow({ where: { id: tripId }, include: { assignments: true } });
    await page.emulateMedia({ media: "screen" });
    const cancel = page.getByRole("button", { name: "Cancelar viaje · Grupo de prueba", exact: true });
    await page.goto("/admin/salidas-del-dia?date=2032-04-21");
    const boardRow = page.locator(".sd-row").filter({ has: cancel });
    await expect(boardRow.getByRole("button", { name: /Asignar nave y chofer/ })).toBeVisible();
    await boardRow.getByRole("button", { name: /Cancelar viaje/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await page.goto("/admin/viajes-especiales/dia?fecha=2032-04-21");
    const actions = page.getByRole("cell").filter({ has: cancel });
    const assign = actions.getByRole("button", { name: /Asignar nave y chofer/ });
    await expect(assign).toBeVisible();
    await expect(cancel).toBeVisible();
    const [assignBox, cancelBox] = await Promise.all([assign.boundingBox(), cancel.boundingBox()]);
    expect(cancelBox!.x).toBeGreaterThan(assignBox!.x);
    expect(Math.abs(cancelBox!.y - assignBox!.y)).toBeLessThan(2);
    await cancel.click();
    await expect(page.getByRole("dialog", { name: "Grupo de prueba" })).toBeVisible();
    await page.getByLabel("Motivo de cancelación").fill("   ");
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.getByText("Ingresá el motivo de la cancelación.", { exact: true })).toBeVisible();
    await page.getByLabel("Motivo de cancelación").fill("Camino cerrado por nieve");
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.getByText("Cancelado", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Motivo de cancelación.*Camino cerrado por nieve/)).toBeVisible();
    const after = await db.specialTrip.findUniqueOrThrow({ where: { id: tripId }, include: { assignments: true } });
    expect(after).toEqual({ ...before, status: "CANCELLED", cancellationReason: "Camino cerrado por nieve", updatedAt: expect.any(Date) });
    await driver.reload();
    await expect(driver.getByRole("heading", { name: "Viaje cancelado" })).toBeVisible();
    await expect(driver.locator("article.orden")).toHaveCount(0);
  } finally {
    await driver.close();
  }
});

test("conserva los días unidos y permite cancelar el viaje principal desde el editor", async ({ page }) => {
  const client = `Grupo de varios días ${suffix}`;
  const data = {
    client, status: "PENDING", legs: [{ ...emptyLeg, origin: "San Martín", destination: "Traful" }],
    destinationSearch: "Traful", currency: "ARS", billingMode: "UNKNOWN", payments: []
  };
  try {
    const first = await db.specialTrip.create({ data: { ...data, serviceDate: new Date("2032-05-01") } });
    const second = await db.specialTrip.create({ data: { ...data, serviceDate: new Date("2032-05-02") } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/viajes-especiales/${second.id}`);
    await page.getByRole("button", { name: /Unir en un viaje/ }).click();
    await expect(page).toHaveURL(new RegExp(first.id));
    const archived = await db.specialTrip.findUniqueOrThrow({ where: { id: second.id } });
    expect(archived.status).toBe("CANCELLED");
    expect(archived.cancellationReason).toContain(first.id);

    await page.getByRole("link", { name: "Editar viaje" }).click();
    await expect(page).toHaveURL(new RegExp(first.id + "/editar"));
    await page.getByRole("combobox", { name: /^Estado/ }).selectOption("CANCELLED");
    await page.getByLabel("Motivo de cancelación").fill("Lo solicitó el grupo");
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page).toHaveURL(`/admin/viajes-especiales/${first.id}?cancelado=1`);
    await expect(page.getByText(/Motivo de cancelación.*Lo solicitó el grupo/)).toBeVisible();
    expect(await db.specialTrip.count({ where: { client, status: "CANCELLED" } })).toBe(2);
  } finally {
    await db.specialTrip.deleteMany({ where: { client } });
  }
});
