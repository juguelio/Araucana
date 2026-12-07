import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createDepartureSheetToken } from "../../src/lib/departure-sheets/codes";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Esta prueba requiere una base aislada.");
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID();
const email = `selector-${token}@example.test`;

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Prueba de calendario", role: "SUPERADMIN", isActive: true, passwordHash: await bcrypt.hash(token, 4) } });
});
test.afterAll(async () => {
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});
async function login(page: Page) {
  const keys = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].flatMap(ip => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
  await db.rateLimitHit.deleteMany({ where: { key: { in: keys } } });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
}

test("salida y fin opcional en móvil conservan minutos y aplican al elegir y permiten borrar", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/reservas/nueva?servicio=especial&date=2032-05-07");
  const field = page.getByRole("textbox", { name: "Salida", exact: true });
  await field.fill("07/05/2032 0810");
  await field.press("Tab");
  await expect(field).toHaveValue("07/05/2032 08:10");
  await expect(page.locator('input[name="serviceDate"]')).toHaveValue("2032-05-07");
  await page.getByRole("button", { name: "Abrir selector · Salida" }).click();
  const dialog = page.getByRole("dialog", { name: "Salida", exact: true });
  await expect(dialog.getByRole("grid")).toBeVisible();
  const hours = dialog.getByRole("combobox", { name: "Hora", exact: true });
  const minutes = dialog.getByRole("combobox", { name: "Minutos", exact: true });
  await expect(hours.locator("option:enabled")).toHaveCount(24);
  await expect(minutes.locator("option:enabled")).toHaveCount(60);
  await expect(minutes).toHaveValue("10");
  await dialog.getByRole("gridcell").getByText("8", { exact: true }).click();
  await expect(field).toHaveValue("08/05/2032 08:10");
  await dialog.getByRole("gridcell").getByText("7", { exact: true }).click();
  await hours.selectOption("23");
  await expect(field).toHaveValue("07/05/2032 23:10");
  await minutes.selectOption("59");
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("07/05/2032 23:59");
  for (const width of [390, 800, 1100, 1400]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await field.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await page.getByRole("button", { name: "Abrir selector · Salida" }).click();
  await expect(hours).toHaveValue("23");
  await expect(minutes).toHaveValue("59");
  await minutes.selectOption("08");
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("07/05/2032 23:08");
  await page.setViewportSize({ width: 390, height: 844 });

  const addEnd = page.getByRole("button", { name: "+ Agregar fecha de fin", exact: true });
  await addEnd.click();
  const end = page.getByRole("dialog", { name: "Fecha de fin" });
  await expect(end.getByRole("button", { name: "Hoy", exact: true })).toBeDisabled();
  await end.getByRole("button", { name: "Cerrar" }).click();
  await expect(addEnd).toBeVisible();
  await addEnd.click();
  await end.getByRole("gridcell").getByText("7", { exact: true }).click();
  await expect(end).toBeHidden();
  await expect(page.locator('input[name="endDate"]')).toHaveValue("2032-05-07");
  await page.getByRole("button", { name: "Abrir selector · Fecha de fin" }).click();
  await end.getByRole("button", { name: "Borrar" }).click();
  await expect(addEnd).toBeVisible();
  await expect(page.locator('input[name="endDate"]')).toHaveValue("");
});

test("calendario mensual y filtro GET envían el período civil seleccionado", async ({ page }) => {
  await login(page);
  await page.goto("/admin/viajes-especiales/mes?mes=2032-05");
  const field = page.locator('[data-temporal-kind="month"]').first();
  await field.getByRole("button").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "jun", exact: false }).click();
  await expect(dialog).toBeHidden();
  await expect(field.locator('input[name="mes"]')).toHaveValue("2032-06");
  const form = page.locator("form").filter({ has: field.getByRole("textbox") });
  await form.getByRole("button", { name: "Ver", exact: true }).click();
  await expect(page).toHaveURL(/mes=2032-06/);
  await expect(page.getByRole("textbox", { name: "Mes", exact: true })).toHaveValue("06/2032");
});

test("la planilla pública valida el nacimiento, envía el día civil y restablece el campo", async ({ page }) => {
  const sheetToken = createDepartureSheetToken();
  const trip = await db.specialTrip.create({ data: {
    client: "Prueba de fecha de nacimiento", serviceDate: new Date("2032-05-07T00:00:00Z"),
    status: "CONFIRMED", legs: [], payments: [], destinationSearch: "Temuco", billingMode: "ACCOUNT", currency: "ARS",
    departureSheets: { create: { token: sheetToken, kind: "DUT" } }
  } });
  try {
    await page.goto("/pt/planilla/" + sheetToken);
    const birth = page.getByRole("textbox", { name: "Fecha de nacimiento" });
    const submitted = () => birth.evaluate(element => new FormData((element as HTMLInputElement).form!).get("birthDate"));
    await birth.fill("31/12/1899");
    await birth.press("Tab");
    await expect(birth).toHaveAttribute("aria-invalid", "true");
    expect(await submitted()).toBe("");
    await birth.fill("29022000");
    await birth.press("Tab");
    await expect(birth).toHaveValue("29/02/2000");
    expect(await submitted()).toBe("2000-02-29");
    await page.getByRole("button", { name: "Abrir seletor · Data", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Fecha de nacimiento" });
    await expect(picker.getByRole("button", { name: "Amanhã" })).toBeVisible();
    await picker.getByRole("button", { name: "Fechar" }).click();
    await birth.evaluate(element => (element as HTMLInputElement).form!.reset());
    await expect(birth).toHaveValue("");
    expect(await submitted()).toBe("");
  } finally {
    await db.specialTrip.delete({ where: { id: trip.id } });
  }
});

test("un horario vacío permite elegir medianoche y conserva el valor enviado", async ({ page }) => {
  await login(page);
  await page.goto("/admin/reservas/nueva?servicio=especial");
  const field = page.getByRole("textbox", { name: "Hora de inicio del recorrido" });
  await field.press("Alt+ArrowDown");
  const dialog = page.getByRole("dialog", { name: "Hora de inicio del recorrido" });
  await dialog.getByRole("combobox", { name: "Minutos" }).selectOption("00");
  await expect(field).toHaveValue("HH:00");
  await page.mouse.click(3, 3);
  await expect(dialog).toBeHidden();
  await field.press("Alt+ArrowDown");
  await expect(dialog.getByRole("combobox", { name: "Minutos" })).toHaveValue("00");
  await dialog.getByRole("combobox", { name: "Hora", exact: true }).selectOption("00");
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("00:00");
  expect(await field.evaluate(el => new FormData((el as HTMLInputElement).form!).get("startTime"))).toBe("00:00");
});

test("Salida conserva cada parte elegida al hacer clic fuera del calendario", async ({ page }) => {
  await login(page);
  await page.goto("/admin/reservas/nueva?servicio=especial&date=2026-12-07");
  const field = page.getByRole("textbox", { name: "Salida", exact: true });
  const open = page.getByRole("button", { name: "Abrir selector · Salida" });
  const dialog = page.getByRole("dialog", { name: "Salida" });
  const hour = dialog.getByRole("combobox", { name: "Hora", exact: true });
  const minute = dialog.getByRole("combobox", { name: "Minutos" });

  await open.click();
  await dialog.getByRole("gridcell").getByText("11", { exact: true }).click();
  await page.mouse.click(3, 3);
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("11/12/2026 HH:MM");
  await expect(page.locator('input[name="serviceDate"]')).toHaveValue("2026-12-11");

  await open.click();
  await expect(dialog.locator(".react-aria-CalendarCell[data-selected]")).toHaveText("11");
  await expect(hour).toHaveValue("");
  await hour.selectOption("08");
  await page.mouse.click(3, 3);
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("11/12/2026 08:MM");
  expect(await field.evaluate(el => (el as HTMLInputElement).validity.valid)).toBe(false);

  await open.click();
  await expect(hour).toHaveValue("08");
  await minute.selectOption("17");
  await expect(dialog).toBeHidden();
  await expect(field).toHaveValue("11/12/2026 08:17");
  expect(await field.evaluate(el => (el as HTMLInputElement).validity.valid)).toBe(true);
});
