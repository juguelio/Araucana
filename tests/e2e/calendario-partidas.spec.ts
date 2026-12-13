import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: url });
const prefix = randomUUID();
const email = `calendario-${prefix}@example.com`;
const base = "/admin/aeropuerto/rutas";
test.afterAll(async () => {
  await db.flight.deleteMany({ where: { id: { startsWith: prefix } } });
  await db.auditLog.deleteMany({ where: { actorEmail: email } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("distingue las llegadas y salidas del mes argentino y vuelve a la fecha editada", async ({ page }) => {
  await db.user.create({ data: { email, name: "Operaciones", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(prefix, 4) } });
  const flight = { origin: "CPC", destination: "AEP", direction: "DEPARTURE", source: "ITINERARIO" };
  const times = ["09:57", "13:00", "23:59"];
  await db.flight.createMany({ data: [
    ...times.map((time, i) => ({ ...flight, airline: "JA", id: prefix + i, number: `JA${i}-${prefix.slice(0, 4)}`, scheduledAt: new Date(`2032-01-31T${time}:00-03:00`) })),
    { ...flight, airline: "AR", id: prefix + "next", number: "AR-next-" + prefix, scheduledAt: new Date("2032-02-01T00:00:00-03:00") },
    { ...flight, id: prefix + "ja-in", number: "WJ3181", direction: "ARRIVAL", origin: "AEP", destination: "CPC", scheduledAt: new Date("2032-01-31T17:59:00-03:00") },
    { ...flight, id: prefix + "ja-out", number: "JA3182", scheduledAt: new Date("2032-01-31T18:30:00-03:00") },
    { ...flight, id: prefix + "ar-out", number: "AR1655", scheduledAt: new Date("2032-01-31T18:31:00-03:00") },
    { ...flight, id: prefix + "arrival", number: "AR1654", direction: "ARRIVAL", origin: "COR", destination: "CPC", scheduledAt: new Date("2032-01-31T18:00:00-03:00") }
  ] });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: prefix } })).status()).toBe(200);
  await page.goto(base + "?mes=2032-01");
  const views = page.getByRole("navigation", { name: "Vista", exact: true });
  await expect(views.getByRole("link", { name: "Mes" })).toHaveAttribute("aria-current", "page");
  await expect(views.getByRole("link", { name: "Día" })).toHaveAttribute("href", "/admin/aeropuerto");
  const day = page.getByRole("region", { name: "2032-01-31", exact: true });
  await expect(day.getByRole("link", { name: "Ver día 2032-01-31" })).toHaveAttribute("href", "/admin/aeropuerto?date=2032-01-31");
  const flights = day.getByRole("link", { name: /^Editar / });
  await expect(flights).toHaveCount(7);
  const incoming = day.getByRole("link", { name: /Editar AR1654/ });
  await expect(incoming).toHaveAccessibleName(/Conexión sugerida con AR1655/);
  await expect(day.getByRole("link", { name: /Editar JA3182/ })).toHaveAccessibleName(/Conexión sugerida con WJ3181/);
  const arrows = day.locator(".airport-connection");
  await expect(arrows).toHaveCount(2);
  await expect(incoming).toContainText("(COR)");
  await expect(incoming.getByText("IN", { exact: true })).toBeVisible();
  await expect(incoming).toHaveAccessibleName(/IN · Llegada.*Córdoba/);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const start = await incoming.boundingBox();
    const end = await day.getByRole("link", { name: /Editar AR1655/ }).boundingBox();
    const arrow = await arrows.nth(1).boundingBox();
    expect(Math.abs(arrow!.y - (start!.y + start!.height / 2))).toBeLessThan(2);
    expect(Math.abs(arrow!.y + arrow!.height - (end!.y + end!.height / 2))).toBeLessThan(2);
    expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(start!.x);
    expect(arrow!.x).toBeGreaterThan((await arrows.first().boundingBox())!.x);
    const fits = await incoming.evaluate(row => {
      const parts = Array.from(row.children, child => child.getBoundingClientRect());
      return parts.every((part, i) => part.top < parts[0].bottom && part.bottom > parts[0].top &&
        (i === 0 || part.left >= parts[i - 1].right)) &&
        Array.from(row.children).every(child => child.scrollWidth <= child.clientWidth);
    });
    expect(fits).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(day.getByRole("link", { name: /OUT · Salida/ })).toHaveCount(5);
  await expect(flights.first()).toContainText("(AEP)");
  await incoming.click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByText(/Conexión sugerida con AR1655/)).toBeVisible();
  await expect(editor.getByText("IN · Llegada", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await expect(incoming).toBeFocused();
  await expect(page.locator(`#partida-${prefix}next`)).toHaveCount(0);
  await expect(flights.first().locator("img")).toHaveAttribute("src", "/airlines/JA.png");
  await flights.first().click();
  const modal = page.getByRole("dialog", { name: /Editar vuelo/ });
  await expect(modal.getByText("OUT · Salida", { exact: true })).toBeVisible();
  await expect(modal.getByText("JetSMART", { exact: true })).toBeVisible();
  await expect.poll(() => modal.locator("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/aeropuerto\/rutas\?mes=2032-01&editar=/);
  await modal.getByRole("button", { name: "Abrir selector · Fecha y hora" }).click();
  const picker = modal.getByRole("dialog", { name: /Fecha y hora estimada/ });
  await expect(picker.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(modal).toBeVisible();
  await modal.getByLabel("Fecha y hora estimada").fill("2032-01-31T11:00");
  await modal.getByRole("button", { name: "Cancelar" }).click();
  await expect(modal).toHaveCount(0);
  await expect(flights.first()).toBeFocused();
  await flights.first().press("Enter");
  await expect(modal.getByLabel("Fecha y hora estimada")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await flights.first().click();
  await modal.getByRole("combobox", { name: /Estado/ }).selectOption("DELAYED");
  await modal.getByLabel("Fecha y hora estimada").fill("2032-01-31T10:40");
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/aeropuerto\/rutas\?mes=2032-01.*#partida-/);
  await expect(flights.first().locator("b")).toHaveText("10:40");
  await expect(flights.first()).toHaveAccessibleName(/Est\. 10:40/);
  await expect(flights.first()).toHaveAccessibleName(/Demorado/);
  await flights.first().click();
  await expect(modal.getByLabel("Fecha y hora estimada")).toHaveValue("31/01/2032 10:40");
  await db.flight.update({ where: { id: prefix + "0" }, data: { status: "CANCELLED" } });
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(modal.getByText(/El vuelo cambió mientras lo editabas/)).toBeVisible();
  await expect(modal.getByRole("combobox", { name: /Estado/ })).toHaveValue("CANCELLED");
  await modal.getByLabel("Fecha y hora estimada").fill("");
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(flights.first()).toHaveAccessibleName(/Cancelado/);
  await expect(flights.first().locator("b")).toHaveText("09:57");
  await expect(flights.first()).not.toHaveAccessibleName(/Est\. 10:40/);
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  await expect(page.locator(`#partida-${prefix}next`)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(`#partida-${prefix}next`)).toBeVisible();
  await expect(page.locator(`#partida-${prefix}next img`)).toHaveAttribute("src", "/airlines/AR.png");
  await page.locator(`#partida-${prefix}next`).click();
  await expect(modal).toBeInViewport({ ratio: 0.98 });
  await modal.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(modal).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
