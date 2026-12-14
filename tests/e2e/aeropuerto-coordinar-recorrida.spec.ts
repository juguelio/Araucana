import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";

/**
 * Coordinar el inicio de recorrida desde cada partida: el botón del vuelo abre un modal con ese vuelo
 * marcado, deja sumar otra partida de la misma camioneta y fija la hora en que los busca.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID().slice(0, 8);
const email = `coordinar-${suffix}@example.com`;
const password = `Test-${suffix}-coord`;
const date = "2031-06-10";
const vuelos = { a: { id: `coord-a-${suffix}`, number: `AR${1000 + Math.floor(Math.random() * 4000)}` }, b: { id: `coord-b-${suffix}`, number: `AR${5000 + Math.floor(Math.random() * 4000)}` } };

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin coordinar", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  await db.flight.createMany({ data: [
    { id: vuelos.a.id, number: vuelos.a.number, airline: "AR", origin: "AEP", destination: "AEP", direction: "DEPARTURE", source: "MANUAL", status: "SCHEDULED", scheduledAt: new Date(`${date}T15:15:00-03:00`) },
    { id: vuelos.b.id, number: vuelos.b.number, airline: "AR", origin: "AEP", destination: "AEP", direction: "DEPARTURE", source: "MANUAL", status: "SCHEDULED", scheduledAt: new Date(`${date}T16:30:00-03:00`) }
  ] });
});
test.afterAll(async () => { await db.$disconnect(); });

test("JA3182 usa la programación publicada y conserva la hora manual hasta que se restaura", async ({ page }) => {
  const dia = "2031-12-10";
  const hora = (hhmm: string) => new Date(`${dia}T${hhmm}:00-03:00`);
  const flight = await db.flight.create({ data: {
    number: "JA3182", airline: "JA", origin: "CPC", destination: "AEP", direction: "DEPARTURE",
    source: "ESTIMADO", scheduledAt: hora("13:58")
  } });
  const where = { id: flight.id };
  try {
    expect(flight.pickupStartInitialAt).toEqual(hora("11:28"));
    const itinerario = await db.flight.update({ where, data: { source: "ITINERARIO", scheduledAt: hora("15:07") } });
    expect(itinerario.pickupStartInitialAt).toEqual(hora("12:37"));
    const adelanto = await db.flight.update({ where, data: { scheduledAt: hora("14:48") } });
    expect(adelanto.pickupStartInitialAt).toEqual(hora("12:18"));
    await db.flight.update({ where, data: { pickupStartOverrideAt: hora("11:30") } });
    const publicado = await db.flight.update({ where, data: { scheduledAt: hora("15:07") } });
    expect(publicado.pickupStartInitialAt).toEqual(hora("12:37"));
    expect(publicado.pickupStartOverrideAt).toEqual(hora("11:30"));
    await db.flight.update({ where, data: { source: "JA_OFICIAL" } });

    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/aeropuerto?date=${dia}`);
    const tarjeta = page.locator(`#vuelo-${flight.id}`);
    await expect(tarjeta.locator(".flight-time")).toContainText("15:07");
    await expect(tarjeta.locator(".flight-info-recorrida")).toContainText("11:30 · Coordinada manualmente");
    const etiquetaManual = tarjeta.getByText("Coordinada manualmente", { exact: true });
    await expect(etiquetaManual).toHaveCSS("background-color", "rgb(162, 40, 27)");
    await expect(etiquetaManual).toHaveCSS("color", "rgb(255, 255, 255)");
    await tarjeta.getByRole("button", { name: "Coordinar recorrida del JA3182" }).click();
    const modal = page.getByRole("dialog", { name: "Coordinar recorrida · JA3182" });
    await expect(modal.getByText("Coordinada manualmente", { exact: true })).toBeVisible();
    await expect(modal.getByLabel("Hora en que los busca")).toHaveValue("10/12/2031 11:30");
    await modal.getByLabel("Hora en que los busca").fill(`${dia}T12:30`);
    await modal.getByRole("button", { name: "Siguiente: naves y choferes" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Listo" }).click();
    await expect(tarjeta.locator(".flight-info-recorrida")).toContainText("12:30 · Coordinada manualmente");

    // La aerolínea demora dos veces la partida después de que la oficina fija la hora.
    for (const estimada of ["16:07", "17:07"]) {
      const demorado = await db.flight.update({ where, data: { status: "DELAYED", estimatedAt: hora(estimada) } });
      expect(demorado.pickupStartOverrideAt).toEqual(hora("12:30"));
      await page.reload();
      await expect(tarjeta.locator(".flight-time strong")).toHaveText(estimada);
      await expect(tarjeta.locator(".flight-info-recorrida")).toContainText("12:30 · Coordinada manualmente");
    }

    await tarjeta.getByRole("button", { name: "Coordinar recorrida del JA3182" }).click();
    await expect(modal.getByLabel("Hora en que los busca")).toHaveValue("10/12/2031 12:30");
    await expect(modal).toContainText(/Al restaurar.*12:30/);
    await modal.getByRole("button", { name: "Restaurar horario inicial" }).click();
    await expect(tarjeta.locator(".flight-info-recorrida")).toContainText("12:30 · Estimada");
    await expect(etiquetaManual).toHaveCount(0);

    // Una demora operativa mantiene la hora que ya se comunicó a los pasajeros.
    await db.flight.update({ where, data: { estimatedAt: hora("17:37") } });
    await page.reload();
    await expect(tarjeta.locator(".flight-time strong")).toHaveText("17:37");
    await expect(tarjeta.locator(".flight-info-recorrida")).toContainText("12:30 · Estimada");
  } finally {
    await db.flight.delete({ where });
  }
});

test("cada partida abre su modal, suma otra partida y fija la hora de la recorrida", async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  // La fuente corrige la hora programada y después informa una demora.
  await db.flight.update({ where: { id: vuelos.a.id }, data: {
    scheduledAt: new Date(`${date}T15:45:00-03:00`),
    estimatedAt: new Date(`${date}T16:00:00-03:00`)
  } });
  await page.goto(`/admin/aeropuerto?date=${date}`);
  // Ya no hay una sección suelta para coordinar: está en cada vuelo.
  await expect(page.getByText("Coordinar inicio de recorrida")).toHaveCount(0);

  await page.locator(`#vuelo-${vuelos.a.id}`).getByRole("button", { name: `Coordinar recorrida del ${vuelos.a.number}` }).click();
  const modal = page.getByRole("dialog", { name: `Coordinar recorrida · ${vuelos.a.number}` });
  // El modal flota sobre el tablero (y no queda suelto al pie de la página sin estilos) y se ve entero.
  await expect(page.locator(".fleet-docs-backdrop")).toHaveCSS("position", "fixed");
  await expect(modal).toBeInViewport({ ratio: 0.9 });
  await expect(modal.getByRole("checkbox", { name: new RegExp(vuelos.a.number) })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: new RegExp(vuelos.b.number) })).not.toBeChecked();
  await modal.getByRole("checkbox", { name: new RegExp(vuelos.b.number) }).check();
  await expect(modal.getByLabel("Hora en que los busca")).toHaveValue("10/06/2031 12:45");
  await modal.getByLabel("Hora en que los busca").fill(`${date}T12:10`);
  await page.screenshot({ path: "/tmp/araucana-coordinar-modal.png" });
  await modal.getByRole("button", { name: "Siguiente: naves y choferes" }).click();

  // Paso 2: se abre solo el modal de las combis de la recorrida, con «Listo» para cerrarlo.
  await expect(page.getByText("Recorrida coordinada. Ahora elegí las naves y los choferes.")).toBeVisible();
  const paso2 = page.getByRole("dialog", { name: `Combis de la recorrida ${vuelos.a.number} + ${vuelos.b.number}` });
  await expect(paso2).toContainText("Paso 2 de 2 · Naves y choferes");
  await page.screenshot({ path: "/tmp/araucana-coordinar-paso2.png" });
  await paso2.getByRole("link", { name: "Listo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const guardados = await db.flight.findMany({ where: { id: { in: [vuelos.a.id, vuelos.b.id] } }, select: { pickupStartOverrideAt: true } });
  for (const vuelo of guardados) expect(vuelo.pickupStartOverrideAt?.toISOString()).toBe(new Date(`${date}T12:10:00-03:00`).toISOString());
  await expect(page.locator(`#vuelo-${vuelos.b.id}`)).toContainText("Inicio de recorrida: 12:10 · Coordinada");
  await expect(page.locator(`#vuelo-${vuelos.b.id}`)).toContainText(`Recorrida con ${vuelos.a.number}`);

  await db.flight.update({ where: { id: vuelos.a.id }, data: { estimatedAt: new Date(`${date}T14:50:00-03:00`) } });
  await page.reload();
  await page.locator(`#vuelo-${vuelos.a.id}`).getByRole("button", { name: `Coordinar recorrida del ${vuelos.a.number}` }).click();
  await expect(modal.getByLabel("Hora en que los busca")).toHaveValue("10/06/2031 12:10");
  await modal.getByRole("button", { name: "Restaurar horario inicial" }).click();
  await expect(page.locator(`#vuelo-${vuelos.a.id} .flight-info-recorrida`)).toContainText("12:15 · Estimada");
});

test("una partida adelantada a las 09:57 corrige el inicio y respeta la coordinación válida", async ({ page }) => {
  const dia = "2031-12-11";
  const hora = (hhmm: string) => new Date(`${dia}T${hhmm}:00-03:00`);
  const flight = await db.flight.create({ data: {
    number: `JA-${suffix}`, origin: "CPC", destination: "AEP", direction: "DEPARTURE", scheduledAt: hora("12:37")
  } });
  const where = { id: flight.id };
  try {
    expect(flight.pickupStartInitialAt).toEqual(hora("10:07"));
    await db.flight.update({ where, data: { scheduledAt: hora("09:57") } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/aeropuerto?date=${dia}`);
    const inicio = page.locator(`#vuelo-${flight.id} .flight-info-recorrida`);
    await expect(inicio).toContainText("07:30 · Estimada");

    await db.flight.update({ where, data: { pickupStartOverrideAt: hora("07:30") } });
    await db.flight.update({ where, data: { estimatedAt: hora("09:45") } });
    await page.reload();
    await expect(inicio).toContainText("07:30 · Coordinada");

    await db.flight.update({ where, data: { estimatedAt: hora("07:30") } });
    await page.reload();
    await expect(inicio).toContainText("05:00 · Estimada");
  } finally {
    await db.flight.delete({ where });
  }
});

test("el horario programado no se superpone con la aerolínea en arribos y partidas", async ({ page }) => {
  const dia = "2031-06-11";
  const ids = ["ARRIVAL", "DEPARTURE"].map(direction => `demora-${direction}-${suffix}`);
  await db.flight.createMany({ data: ["ARRIVAL", "DEPARTURE"].map((direction, i) => ({
    id: ids[i], direction, number: [vuelos.a.number, vuelos.b.number][i], airline: "AR",
    origin: "AEP", destination: "CPC", source: "MANUAL", status: "DELAYED",
    scheduledAt: new Date(`${dia}T12:00:00-03:00`), estimatedAt: new Date(`${dia}T12:21:00-03:00`)
  })) });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/aeropuerto?date=${dia}`);
    for (const width of [1920, 1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const id of ids) {
        const tarjeta = page.locator(`#vuelo-${id}`);
        await expect(tarjeta.locator(".flight-estima")).toContainText("12:00");
        await expect(tarjeta.locator(".flight-time strong")).toHaveText("12:21");
        const aviso = await tarjeta.locator(".flight-estima").boundingBox();
        const aerolinea = await tarjeta.locator(".flight-id").boundingBox();
        expect(aviso!.y).toBeGreaterThanOrEqual(aerolinea!.y + aerolinea!.height);
      }
    }
  } finally {
    await db.flight.deleteMany({ where: { id: { in: ids } } });
  }
});
