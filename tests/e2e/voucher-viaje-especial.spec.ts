import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { emptyLeg } from "../../src/lib/special-trips/data";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base aislada.");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("La base debe ser local.");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const tripId = randomUUID();
const email = `voucher-${tripId}@example.com`;
const client = "Grupo de prueba del voucher";

test.beforeAll(async () => {
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(tripId, 4) } });
  await db.specialTrip.create({ data: {
    id: tripId, client, serviceDate: new Date("2032-04-21"), endDate: new Date("2032-04-23"), startMinutes: 490,
    passengers: 10, contactName: "Sofía", contactPhone: "(2944) 123456", status: "CONFIRMED",
    destinationSearch: "Aeropuerto Bariloche", notes: "Encontrarnos en la entrada principal.",
    totalCents: 75000000, currency: "ARS", billingMode: "FIXED", invoice: "Factura interna de prueba",
    payments: [
      { note: "Seña de planilla", date: "2032-04-05", amount: "150000", method: "Transferencia" },
      { kind: "PAYMENT", note: "Referencia interna de prueba", date: "2032-04-11", amount: "100", currency: "USD", appliedAmount: "100000" }
    ],
    legs: [
      { ...emptyLeg, origin: "San Martín de los Andes", destination: "Aeropuerto Bariloche", departure: "2032-04-21T08:10",
        points: [{ name: "Villa La Angostura", date: "2032-04-21", amount: "" }], description: "Traslado privado" },
      { ...emptyLeg, origin: "Aeropuerto Bariloche", destination: "San Martín de los Andes",
        departure: "2032-04-23T20:15", arrival: "2032-04-24T00:10" }
    ]
  } });
});

test.afterAll(async () => {
  await db.specialTrip.deleteMany({ where: { id: tripId } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("el voucher del listado se puede compartir e imprimir y el cliente lo abre sin sesión", async ({ page, browser }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: tripId } })).status()).toBe(200);
  await page.goto(`/admin/viajes-especiales?q=${encodeURIComponent(client)}`);
  const row = page.locator(`[data-trip="${tripId}"]`);
  await row.locator("summary").click();
  await expect(row.getByRole("button", { name: "Copiar voucher" })).toHaveCount(0);
  await expect(row.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  await row.getByRole("link", { name: "Voucher", exact: true }).click();
  await expect(page).toHaveURL(/\/voucher\/viaje-especial\//);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copiar voucher" }).click();
  await expect(page.getByRole("button", { name: "¡Voucher copiado!" })).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toBe(page.url());
  const share = new URL((await page.getByRole("link", { name: "Enviar por WhatsApp" }).getAttribute("href"))!);
  expect(share.origin + share.pathname).toBe("https://wa.me/5492944123456");
  expect(share.searchParams.get("text")).toContain(url);
  await expect(page.getByRole("button", { name: "Imprimir", exact: true })).toBeVisible();

  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const response = (await visitor.goto(url))!;
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["referrer-policy"]).toBe("no-referrer");
    const voucher = visitor.locator("article.voucher");
    await expect(voucher).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(voucher).toContainText(client);
    await expect(voucher).toContainText("Sofía");
    await expect(voucher).toContainText("21/04/2032 al 23/04/2032");
    const rows = voucher.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Salida 08:10");
    await expect(rows.first()).toContainText("Villa La Angostura");
    await expect(rows.last()).toContainText("Llegada 24/04/2032 · 00:10");
    await expect(voucher).toContainText("Encontrarnos en la entrada principal.");
    await expect(voucher).toContainText("Políticas de cancelación");
    await expect(voucher.locator("dl")).toContainText("750.000 ARS");
    await expect(voucher.locator("dl")).toContainText("150.000 ARS");
    await expect(voucher.locator("dl")).toContainText("Transferencia · 05/04/2032");
    await expect(voucher.locator("dl")).toContainText("100 USD");
    await expect(voucher.locator(".voucher-saldo")).toContainText("500.000 ARS");
    await expect(voucher).not.toContainText(/Factura interna|Referencia interna/);
    expect(await voucher.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);

    await visitor.emulateMedia({ media: "print" });
    await expect(visitor.getByRole("button", { name: "Imprimir", exact: true })).toBeHidden();
    await expect(voucher.getByRole("heading", { name: "VOUCHER" })).toBeVisible();
    await visitor.emulateMedia({ media: "screen" });
    await db.specialTrip.update({ where: { id: tripId }, data: { status: "CANCELLED", cancellationReason: "Motivo interno de prueba" } });
    await visitor.reload();
    await expect(voucher.getByRole("status")).toContainText("Este viaje fue cancelado");
    await expect(voucher).not.toContainText("Motivo interno");

    const invalid = url.slice(0, -1) + (url.endsWith("A") ? "B" : "A");
    expect((await visitor.goto(invalid))?.status()).toBe(404);
    await expect(voucher).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});
