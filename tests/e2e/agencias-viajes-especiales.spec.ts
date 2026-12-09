import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PrismaClient } from "@prisma/client";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";
import type { AgencyTripReceipt, ReceivedChange } from "../../src/lib/agency-trips/contract";

test.use({ actionTimeout: 12_000 });

const database = process.env.E2E_DATABASE_URL;
if (!database || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(database).hostname)) {
  throw new Error("El piloto requiere una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: database });
const run = randomUUID();
const password = `Prueba-${run}`;
const adminEmail = `admin-${run}@example.test`;
const agencyEmail = `club-${run}@example.test`;
const agencyNames = ["API", "Club", "Segunda"].map(name => `Hualas ${name} ${run}`);
const [apiAgency, clubAgency, otherAgency] = agencyNames;
const path = "/api/v1/agencias/viajes-especiales";
const sessions = "/api/v1/agencias/widget/sesiones";
const day = "2032-05-08";
const createData = (referencia: string, pasajeros: number, time = "09:00") => ({
  referencia, pasajeros, tramos: [{ origen: "Club Hualas", destino: "Cerro", salida: `${day}T${time}` }]
});
const vehicleName = `Nave club ${run}`;
const driverName = `Chofer club ${run}`;
const driverEmail = `chofer-${run}@example.test`;
let vehicleId: string, driverId: string, clubId: string;
const serverToken = () => "ara_ag_" + randomBytes(32).toString("base64url");
const clubToken = serverToken(), otherToken = serverToken();
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
type Receipt = { viaje: AgencyTripReceipt; pedido: ReceivedChange; error: { code: string } };

async function api(request: APIRequestContext, token: string, tail = "", data?: unknown) {
  const response = await request.fetch(path + tail, {
    method: data === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}` }, data
  });
  expect(response.headers()["cache-control"]).toContain("no-store");
  return { status: response.status(), body: await response.json() as Receipt };
}
async function tripPage(page: Page, tripId: string) {
  await page.goto(`/admin/viajes-especiales/${tripId}`);
  return page.getByRole("region", { name: "Pasajeros de la agencia" });
}
async function staff(page: Page, agency: string) {
  if (!(await page.context().cookies()).some(cookie => cookie.name === "araucana_session")) {
    expect((await page.request.post("/api/v1/auth/login", { data: { email: adminEmail, password } })).status()).toBe(200);
  }
  await page.goto(`/admin/clientes?cliente=${encodeURIComponent(agency)}&vista=integracion`);
  await expect(page.getByRole("heading", { name: "Token privado de la API" })).toBeVisible();
}
async function assign(tripId: string) {
  return db.specialTripAssignment.create({ data: {
    tripId, vehicleId, driverId, startsAt: new Date(day + "T12:00:00Z"), endsAt: new Date(day + "T21:00:00Z")
  } });
}

test.beforeAll(async () => {
  const passwordHash = await bcrypt.hash(password, 4);
  await db.user.createMany({ data: [
    { email: adminEmail, role: "ADMIN", isActive: true, passwordHash },
    { email: driverEmail, name: driverName, role: "DRIVER", isActive: true }
  ] });
  driverId = (await db.user.findUniqueOrThrow({ where: { email: driverEmail } })).id;
  vehicleId = (await db.vehicle.create({ data: { name: vehicleName, kind: "COLECTIVO",
    seats: { create: Array.from({ length: 40 }, (_, i) => ({ number: String(i + 1), row: Math.floor(i / 4) + 1, column: i % 4 + 1 })) }
  } })).id;
  await db.referralAgency.createMany({ data: agencyNames.map(name => ({
    name, nameKey: name.toLowerCase(), email: name === clubAgency ? agencyEmail : null
  })) });
  clubId = (await db.agencyIntegration.create({ data: { agencyName: clubAgency, tokenHash: digest(clubToken), tokenIssuedAt: new Date() } })).id;
  await db.agencyIntegration.create({ data: { agencyName: otherAgency, tokenHash: digest(otherToken), tokenIssuedAt: new Date() } });
});
test.afterAll(async () => {
  await db.specialTrip.deleteMany({ where: { agencyLink: { integration: { agencyName: { in: agencyNames } } } } });
  await db.agencyIntegration.deleteMany({ where: { agencyName: { in: agencyNames } } });
  await db.referralAgency.deleteMany({ where: { name: { in: agencyNames } } });
  await db.vehicle.deleteMany({ where: { name: vehicleName } });
  await db.auditLog.deleteMany({ where: { actorEmail: { in: [adminEmail, driverEmail] } } });
  await db.user.deleteMany({ where: { email: { in: [adminEmail, driverEmail] } } });
  await db.$disconnect();
});

test("HUA-129 funciona sólo con token, desde el CRM hasta el cobro", async ({ page, request }) => {
  test.setTimeout(90_000);
  await staff(page, apiAgency);
  expect((await page.request.get(path + "/HUA-129")).status()).toBe(401);
  const docs = await request.get("/integraciones/agencias");
  expect(docs.ok()).toBe(true);
  expect(await docs.text()).toContain("HUA-129-cambio-1");
  const spec = await (await request.get("/api/v1/openapi")).json();
  expect(spec.paths[path].post.security).toEqual([{ agencyToken: [] }]);
  expect(spec.paths[sessions].post.security).toEqual([{ agencyToken: [] }]);
  expect((await page.request.post(sessions)).status()).toBe(401);
  await page.getByRole("button", { name: "Emitir token" }).click();
  const tokenField = page.getByLabel("Token emitido");
  await expect(tokenField).toBeVisible();
  const oldToken = await tokenField.inputValue();
  expect((await api(request, oldToken, "/HUA-129")).body.error.code).toBe("REFERENCIA_LIBRE");
  await page.getByRole("button", { name: "Reemplazar token" }).click();
  await expect(tokenField).not.toHaveValue(oldToken);
  const token = await tokenField.inputValue();
  expect((await api(request, oldToken, "/HUA-129")).status).toBe(401);
  const post = createData("HUA-129", 20);
  expect((await api(request, token, "", { ...post, pasajeros: 0 })).status).toBe(400);
  expect((await api(request, token, "", { ...post, tramos: [{ salida: day + "T09:00" }] })).status).toBe(400);
  expect((await api(request, token, "", { ...post, agencia: otherAgency })).status).toBe(400);
  const creates = await Promise.all([api(request, token, "", post), api(request, token, "", post)]);
  expect(creates.map(item => item.status).sort()).toEqual([200, 201]);
  const id = creates[0].body.viaje.numero;
  expect(creates[1].body.viaje.numero).toBe(id);
  expect((await api(request, token, "/HUA-129")).body.viaje).toMatchObject({ numero: id, pasajeros: 20 });
  expect((await api(request, otherToken, "/HUA-129")).status).toBe(404);
  const other = await api(request, otherToken, "", createData("HUA-129", 5));
  expect(other.body.viaje.numero).not.toBe(id);
  const change = (clave: string, pasajeros: number) => api(request, token, "/HUA-129/cambios-de-pasajeros", { clave, pasajeros });
  const first = await change("c1", 21);
  expect(first.body.pedido.estado).toBe("aplicado");
  expect((await change("c1", 21)).body.pedido.numero).toBe(first.body.pedido.numero);
  expect((await change("c1", 13)).status).toBe(409);
  expect((await api(request, token, "", post)).body.viaje.pasajeros).toBe(21);
  const initial = await db.specialTrip.findUniqueOrThrow({ where: { id }, include: { assignments: true } });
  expect(initial).toMatchObject({ client: apiAgency, status: "PENDING", billingMode: "UNKNOWN", totalCents: null, payments: [], assignments: [] });
  await page.goto(`/admin/viajes-especiales/dia?fecha=${day}`);
  await page.getByRole("row").filter({ hasText: apiAgency }).getByRole("button", { name: /Asignar nave y chofer/ }).click();
  const dialog = page.getByRole("dialog", { name: apiAgency });
  await dialog.getByRole("searchbox", { name: /^Nave para/ }).fill(vehicleName);
  await dialog.getByRole("radio", { name: new RegExp(vehicleName) }).check();
  await dialog.getByRole("radio", { name: new RegExp(driverName) }).check();
  await dialog.getByRole("button", { name: "Guardar asignaciones" }).click();
  await expect(dialog).toHaveCount(0);
  const second = await change("c2", 22);
  expect(second.body.viaje).toMatchObject({ pasajeros: 21, primeraNaveAsignada: true });
  expect(second.body.pedido.estado).toBe("pendiente");
  const review = await tripPage(page, id);
  await review.getByRole("button", { name: "Aplicar 22 pasajeros" }).click();
  await expect(review).toContainText("Pasajeros vigentes 22");
  expect((await change("c2", 22)).body.pedido).toMatchObject({ numero: second.body.pedido.numero, estado: "aplicado" });
  expect((await api(request, otherToken, "/HUA-129")).body.viaje.pasajeros).toBe(5);
  await page.getByRole("link", { name: "Editar viaje", exact: true }).click();
  await page.getByLabel("Importe acordado", { exact: true }).fill("15000");
  await page.getByRole("button", { name: "Guardar viaje" }).click();
  await expect(page.getByRole("button", { name: /Marcar todo el saldo como pagado/ })).toBeVisible();
  await page.getByRole("button", { name: /Marcar todo el saldo como pagado/ }).click();
  await expect.poll(async () => (await db.specialTrip.findUniqueOrThrow({ where: { id } })).payments).toEqual([expect.objectContaining({ amount: "15000.00" })]);
  await staff(page, apiAgency);
  await page.getByRole("button", { name: "Revocar token" }).click();
  await expect(page.getByText("Token revocado.", { exact: true })).toBeVisible();
  expect((await api(request, token, "/HUA-129")).status).toBe(401);
  expect(await db.agencyWidgetSession.count({ where: { integration: { agencyName: apiAgency } } })).toBe(0);
});

test("HUA-127 y HUA-128 se recuperan entre la web del club y Administración", async ({ page, browser, request, baseURL }) => {
  test.setTimeout(110_000);
  await staff(page, clubAgency);
  await expect(page.getByText(agencyEmail, { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel("Email del responsable")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Habilitar responsable" })).toHaveCount(0);
  expect(await page.getByLabel("Código de instalación").inputValue()).not.toContain(clubToken);
  const original = createData("HUA-127", 32, "08:00");
  const first = (await api(request, clubToken, "", original)).body.viaje;
  const club = await browser.newContext();
  const headers = { Authorization: `Bearer ${clubToken}` };
  expect((await request.post(sessions + "?referencia=inv%C3%A1lida", { headers })).status()).toBe(400);
  const link = await request.post(sessions + "?referencia=HUA-127", { headers });
  expect(link.status()).toBe(201);
  expect(link.headers()["cache-control"]).toContain("no-store");
  const { url: embedded, vence } = await link.json();
  expect(Date.parse(vence)).toBeGreaterThan(Date.now());
  expect(embedded).not.toContain(clubToken);
  const url = new URL(embedded);
  expect(url.origin).toBe(new URL(baseURL!).origin);
  expect(url.pathname).toBe(`/agencias/widget/${clubId}`);
  const ticket = new URLSearchParams(url.hash.slice(1)).get("inicio");
  expect(ticket).toBeTruthy();
  expect((await api(request, ticket!, "/HUA-127")).status).toBe(401);
  const site = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(`<iframe title="Viajes" width="100%" height="750" src="${embedded}"></iframe>`);
  });
  await new Promise<void>(resolve => site.listen(0, "127.0.0.1", resolve));
  try {
    const partner = await club.newPage();
    const cdp = await club.newCDPSession(partner);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookieControls", { enableThirdPartyCookieRestriction: true, disableThirdPartyCookieHeuristics: true, disableThirdPartyCookieMetadata: true });
    const host = new URL(baseURL!).hostname === "localhost" ? "127.0.0.1" : "localhost";
    await partner.goto(`http://${host}:${(site.address() as AddressInfo).port}/piloto`);
    const widget = partner.frameLocator("iframe");
    await expect(widget.getByRole("button", { name: "Consultar salida" })).toBeEnabled();
    await expect(widget.getByLabel("Referencia de la salida")).toHaveValue("HUA-127");
    expect(club.pages()).toHaveLength(1);
    const frame = partner.frames().find(item => new URL(item.url()).pathname === url.pathname);
    expect(new URL(frame!.url()).hash).toBe("");
    const reuse = await request.post(`${url.pathname}/sesion`, { headers: { Authorization: `Bearer ${ticket}` } });
    expect(reuse.status()).toBe(401);
    await widget.getByRole("button", { name: "Consultar salida" }).click();
    const receipt = widget.getByRole("region", { name: "Viaje de la agencia" });
    await expect(receipt).toContainText(first.numero);
    await expect(receipt).toContainText("Pasajeros vigentes 32");
    const assignment = await assign(first.numero);
    await db.specialTripAssignment.delete({ where: { id: assignment.id } });
    const changes = "/HUA-127/cambios-de-pasajeros";
    const old = (await api(request, clubToken, changes, { clave: "35", pasajeros: 35 })).body.pedido;
    const review = await tripPage(page, first.numero);
    const stale = review.getByRole("button", { name: "Aplicar 35 pasajeros" });
    await expect(stale).toBeVisible();
    await widget.getByRole("button", { name: "Consultar salida" }).click();
    await receipt.getByLabel("Nuevo total de pasajeros").fill("34");
    await receipt.getByRole("button", { name: "Solicitar cambio a Administración" }).click();
    await expect(receipt).toContainText("34 pasajeros · pendiente");
    const replay = (await api(request, clubToken, changes, { clave: "35", pasajeros: 35 })).body;
    expect(replay.pedido).toMatchObject({ numero: old.numero, estado: "sustituido" });
    expect(replay.viaje.pasajeros).toBe(32);
    await stale.click();
    const current = review.getByRole("button", { name: "Aplicar 34 pasajeros" });
    await expect(current).toBeVisible();
    await expect(review).toContainText("Pasajeros vigentes 32");
    await current.click();
    await expect(review).toContainText("Pasajeros vigentes 34");
    expect((await api(request, clubToken, "", original)).body.viaje.pasajeros).toBe(34);

    await widget.getByLabel("Referencia de la salida").fill("HUA-128");
    await widget.getByRole("button", { name: "Consultar salida" }).click();
    const form = widget.getByRole("form", { name: "Alta del viaje" });
    await form.getByLabel("Origen", { exact: true }).fill("Club Hualas");
    await form.getByLabel("Destino", { exact: true }).fill("Cerro");
    await form.getByLabel("Fecha y hora de salida").fill("08/05/2032 0810");
    await form.getByLabel("Total de pasajeros").fill("12");
    const submission = partner.waitForRequest(r => new URL(r.url()).pathname === path && r.method() === "POST")
      .then(() => api(request, clubToken, "", createData("HUA-128", 12, "08:10")));
    const confirmation = partner.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "POST");
    await form.getByRole("button", { name: "Confirmar viaje" }).click();
    const [retry, widgetResponse] = await Promise.all([submission, confirmation]);
    expect([retry.status, widgetResponse.status()].sort()).toEqual([200, 201]);
    await expect(receipt).toContainText(retry.body.viaje.numero);
    expect(retry.body.viaje.tramos[0].salida).toBe(day + "T08:10");
    await receipt.getByLabel("Nuevo total de pasajeros").fill("14");
    await receipt.getByRole("button", { name: "Actualizar pasajeros" }).click();
    await expect(receipt).toContainText("Pasajeros vigentes 14");
    const id = retry.body.viaje.numero;
    await assign(id);
    await api(request, clubToken, "/HUA-128/cambios-de-pasajeros", { clave: "16", pasajeros: 16 });
    const secondReview = await tripPage(page, id);
    await secondReview.getByRole("button", { name: "Rechazar pedido" }).click();
    await expect(secondReview).toContainText("Sin pedidos pendientes");
    await widget.getByRole("button", { name: "Consultar salida" }).click();
    await expect(receipt).toContainText("16 pasajeros · rechazado");
    await expect(receipt).toContainText("Pasajeros vigentes 14");

    await staff(page, clubAgency);
    await page.getByRole("button", { name: "Reemplazar token" }).click();
    const replacement = await page.getByLabel("Token emitido").inputValue();
    await widget.getByRole("button", { name: "Consultar salida" }).click();
    await expect(widget.getByText(/La sesión terminó.*HUA-128/)).toBeVisible();
    await expect(widget.getByRole("button", { name: "Consultar salida" })).toHaveCount(0);
    expect((await api(request, clubToken, "/HUA-128")).status).toBe(401);
    expect((await api(request, replacement, "/HUA-128")).body.viaje.pasajeros).toBe(14);
    const fresh = await request.post(sessions, { headers: { Authorization: `Bearer ${replacement}` } });
    expect(fresh.status()).toBe(201);
    await partner.goto((await fresh.json()).url);
    await expect(partner.getByRole("button", { name: "Nueva salida" })).toBeEnabled();
    await partner.getByLabel("Referencia de la salida").fill("HUA-128");
    await page.getByRole("button", { name: "Revocar token" }).click();
    await expect(page.getByText("Token revocado.", { exact: true })).toBeVisible();
    await partner.getByRole("button", { name: "Consultar salida" }).click();
    await expect(partner.getByText(/La sesión terminó.*HUA-128/)).toBeVisible();
    await expect(partner.getByRole("button", { name: "Nueva salida" })).toHaveCount(0);
  } finally {
    await club.close();
    await new Promise<void>(resolve => site.close(() => resolve()));
  }
});
