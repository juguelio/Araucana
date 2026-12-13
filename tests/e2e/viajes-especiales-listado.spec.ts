import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base de prueba local.");
}
const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID();
const email = `listado-${token}@example.test`;
const base = "/admin/viajes-especiales";
const date = "2041-03-11";
const clients = ["Colegio del Sur", "Club Andino", "Escuela de Montaña", "Grupo del Lago", "Cooperativa del Valle"];
const ids = clients.map(() => randomUUID());

test.beforeAll(async () => {
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(token, 4), isActive: true, role: "ADMIN" } });
  await db.specialTrip.createMany({ data: clients.map((client, i) => ({
    id: ids[i], client, serviceDate: new Date(date), endDate: i === 4 ? new Date("2041-03-13") : null,
    status: i === 3 ? "CONFIRMED" : "PENDING", startMinutes: 435 + 70 * i, passengers: 18 - i,
    destinationSearch: ["Villa La Angostura", "Junín de los Andes", "Neuquén", "Lago Hermoso", "Villa Pehuenia"][i],
    contactName: "Ana Torres", contact: token, billingMode: "UNKNOWN", currency: "ARS", legs: [], payments: []
  })) });
});

test.afterAll(async () => {
  await db.specialTrip.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: token } })).status()).toBe(200);
});

test("el listado por defecto muestra todos los viajes por día y permite cambiar el estado", async ({ page }) => {
  await page.goto(`${base}?q=${token}`);
  const tabs = page.getByRole("navigation", { name: "Vista", exact: true });
  await expect(tabs.getByRole("link")).toHaveText(["Listado", "Mes"]);
  await expect(tabs.getByText("Listado")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Por día", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Todos", exact: true })).toBeVisible();
  const day = page.locator(`article[data-date="${date}"]`);
  await expect(day.locator("[data-trip]")).toHaveCount(5);
  const trip = page.locator(`[data-trip="${ids[0]}"]`);
  const dialog = page.getByRole("dialog", { name: clients[0] });
  await trip.getByRole("button", { name: /^Pendiente/ }).click();
  await expect(dialog.getByRole("link", { name: /Editar viaje/ })).toHaveAttribute("href", `${base}/${ids[0]}/editar`);
  await dialog.getByLabel("Estado del viaje").selectOption("CANCELLED");
  await dialog.getByLabel("Motivo de cancelación").fill("   ");
  await dialog.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Ingresá el motivo");
  await expect(dialog.getByLabel("Estado del viaje")).toHaveValue("CANCELLED");
  await dialog.getByRole("button", { name: "Cerrar" }).click();
  await trip.getByRole("button", { name: /^Pendiente/ }).click();
  await dialog.getByLabel("Estado del viaje").selectOption("CONFIRMED");
  await dialog.getByRole("button", { name: "Guardar estado" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trip.getByRole("button", { name: /^Confirmado/ })).toBeVisible();
  await expect(page).toHaveURL(`${base}?q=${token}`);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await expect(page.getByRole("group", { name: "Sin chofer" }).locator("[data-trip]")).toHaveCount(5);
  await expect(page.locator(`[data-trip="${ids[4]}"]`)).toHaveCount(1);
  await expect(trip.getByRole("button", { name: /^Confirmado/ })).toBeVisible();
  await expect(page.getByLabel("Cliente, destino o contacto")).toHaveValue(token);
  await page.getByRole("navigation", { name: "Ordenar viajes" }).getByText("Cliente").click();
  await expect(day.locator("[data-trip]").first()).toHaveAttribute("data-trip", ids[1]);
  await expect(page).toHaveURL(/orden=cliente/);
  await trip.getByRole("button", { name: /^Confirmado/ }).click();
  await dialog.getByLabel("Estado del viaje").selectOption("COMPLETED");
  await dialog.getByRole("button", { name: "Guardar estado" }).click();
  await expect(trip.getByRole("button", { name: /^Realizado/ })).toBeVisible();
  await expect(page).toHaveURL(/orden=cliente/);
  await expect(trip.getByRole("button", { name: /Sin nave asignada/ })).toHaveCount(0);
  expect(await db.specialTrip.findUnique({ where: { id: ids[0] } })).toMatchObject({ status: "COMPLETED", contact: token, passengers: 18 });
});

test("el menú del listado abre la flota y exige motivo antes de cancelar desde el celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}?modo=listado&vista=todos&q=${token}`);
  const list = page.getByRole("region", { name: "Listado de viajes especiales" });
  expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const trip = list.locator(`[data-trip="${ids[1]}"]`);
  const menu = trip.getByLabel(`Más opciones de ${clients[1]}`);
  await menu.click();
  await expect(trip.getByRole("link", { name: "Editar viaje" })).toHaveAttribute("href", `${base}/${ids[1]}/editar`);
  await expect(trip.getByRole("link", { name: "Ver cobros" })).toHaveAttribute("href", `${base}/${ids[1]}#facturacion`);
  await expect(trip.getByRole("link", { name: "Orden de servicio" })).toHaveAttribute("href", `${base}/${ids[1]}/orden-de-servicio`);
  await trip.getByRole("button", { name: /Naves y choferes/ }).click();
  const dialog = page.getByRole("dialog", { name: clients[1] });
  await expect(dialog.getByRole("searchbox", { name: /^Nave para/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await menu.click();
  await trip.getByRole("button", { name: "Cancelar viaje" }).click();
  await dialog.getByLabel("Motivo de cancelación").fill("  ");
  await dialog.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Ingresá el motivo");
  await dialog.getByLabel("Motivo de cancelación").fill("Cambio de fecha");
  await dialog.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(dialog).toHaveCount(0);
  await trip.getByRole("button", { name: /^Cancelado/ }).click();
  await expect(dialog).toContainText("Cambio de fecha");
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Editar viaje" })).toBeVisible();
});

test("al confirmar desde Pendientes se quita esa fila y el nuevo estado aparece en la vista por chofer", async ({ page }) => {
  const path = `${base}?modo=listado&vista=pendientes&q=${token}`;
  await page.goto(path);
  const row = page.locator(`[data-trip="${ids[2]}"]`);
  await row.getByRole("button", { name: /^Pendiente/ }).click();
  const dialog = page.getByRole("dialog", { name: clients[2] });
  await dialog.getByLabel("Estado del viaje").selectOption("CONFIRMED");
  await dialog.getByRole("button", { name: "Guardar estado" }).click();
  await expect(row).toHaveCount(0);
  await expect(page).toHaveURL(path);
  await page.getByRole("link", { name: "Por chofer", exact: true }).click();
  await expect(page).toHaveURL(/vista=pendientes&agrupar=chofer/);
  await expect(row).toHaveCount(0);
  await page.getByRole("link", { name: /^Todos / }).click();
  await expect(page.getByRole("link", { name: "Por chofer", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: `Confirmado · Cambiar estado de ${clients[2]}` }).first().click();
  await expect(dialog.getByLabel("Estado del viaje")).toHaveValue("CONFIRMED");
  await expect(dialog.getByRole("link", { name: "Ver ficha" })).toHaveAttribute("href", `${base}/${ids[2]}`);
});

test("Todos cruza de próximos a pasados sin saltar ni repetir viajes al paginar", async ({ page }) => {
  const filtro = randomUUID();
  const viajes = Array.from({ length: 104 }, (_, i) => ({
    id: randomUUID(), client: "Orden " + String(i).padStart(3, "0"),
    serviceDate: new Date(i < 48 ? "2040-12-01" : i < 51 ? "2041-03-11" : i < 53 ? "2020-01-02" : "2020-01-01"),
    status: "PENDING", contact: filtro, destinationSearch: "Centro", billingMode: "UNKNOWN", currency: "ARS", legs: [], payments: []
  }));
  await db.specialTrip.createMany({ data: viajes });
  try {
    for (const pagina of [1, 2, 3]) {
      await page.goto(`${base}?q=${filtro}&pagina=${pagina}`);
      const visible = await page.locator("[data-trip]").evaluateAll(rows => rows.map(row => row.getAttribute("data-trip")));
      expect(visible).toEqual(viajes.slice((pagina - 1) * 50, pagina * 50).map(v => v.id));
    }
  } finally {
    await db.specialTrip.deleteMany({ where: { contact: filtro } });
  }
});

test("el listado conserva la página de viajes históricos al alternar día y chofer", async ({ page }) => {
  const filtro = randomUUID();
  const viajes = Array.from({ length: 52 }, (_, i) => ({
    id: randomUUID(), client: `Viaje ${String(i + 1).padStart(2, "0")}`, serviceDate: new Date("2020-01-12"),
    status: "COMPLETED", contact: filtro, destinationSearch: "Neuquén", billingMode: "UNKNOWN", currency: "ARS", legs: [], payments: []
  }));
  await db.specialTrip.createMany({ data: viajes });
  try {
    await page.goto(`${base}?q=${filtro}&orden=cliente&dir=asc`);
    await page.getByRole("link", { name: "Pasados", exact: true }).click();
    await expect(page).toHaveURL(/vista=pasados/);
    await expect(page.locator("[data-trip]")).toHaveCount(50);
    const paginador = page.getByRole("navigation", { name: "Paginación de viajes" });
    await paginador.scrollIntoViewIfNeeded();
    await expect(page.locator("[data-trip]")).toHaveCount(52);
    await expect(page.locator("[data-trip]").first()).toContainText("Viaje 01");
    await expect(page.locator("[data-trip]").last()).toContainText("Viaje 52");
    await paginador.getByRole("link", { name: "Primera página" }).click();
    await expect(page.locator("[data-trip]")).toHaveCount(50);
    await paginador.getByRole("link", { name: /Siguiente/ }).click();
    await expect(page.locator("[data-trip]")).toHaveCount(2);
    for (const agrupacion of ["Por chofer", "Por día"]) {
      await page.getByRole("link", { name: agrupacion, exact: true }).click();
      await expect(page.getByRole("link", { name: agrupacion, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page).toHaveURL(/pagina=2/);
      await expect(page.getByRole("link", { name: "Pasados", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page).toHaveURL(/orden=cliente&dir=asc/);
      await expect(page.getByLabel("Cliente, destino o contacto")).toHaveValue(filtro);
      await expect(page.locator("[data-trip]")).toHaveText([/Viaje 51/, /Viaje 52/]);
    }
  } finally {
    await db.specialTrip.deleteMany({ where: { contact: filtro } });
  }
});
