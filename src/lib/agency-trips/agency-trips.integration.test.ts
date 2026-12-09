import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { asignarNavesPendientes } from "@/app/admin/viajes-especiales/asignar-naves";
import { saveTrip } from "@/app/admin/viajes-especiales/actions";
import { addSpecialVehicleAction } from "@/app/admin/salidas-del-dia/actions";
import { assignOtherTrip } from "@/lib/driver/assign-trip-other";
import { createAgencyTripSchema } from "./contract";
import { activateWidget, issueWidgetLink, newAgencyToken, requireAgencyAccess, type AgencyAccess } from "./access";
import { hashToken } from "@/lib/auth/service";
import { changeAgencyPassengers, createAgencyTrip, getAgencyTrip, reviewAgencyChange } from "./repository";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentReservationsUserOrRedirect: vi.fn(), getCurrentAdminOrRedirect: vi.fn() }));

const url = process.env.E2E_DATABASE_URL;
const isolated = process.env.E2E_ISOLATED_DATABASE === "1" && url && url === process.env.DATABASE_URL &&
  ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
const run = randomUUID();
const agencyName = `Prueba de asignación ${run}`;
const email = `flota-${run}@example.test`;
const staff = { id: run, email, name: "Administración de prueba", role: "ADMIN" as const, isActive: true };
let access: AgencyAccess, vehicleId: string, driverId: string;
function form(values: Record<string, string>) {
  const fields = new FormData();
  for (const [key, value] of Object.entries(values)) fields.set(key, value);
  return fields;
}
async function trip(ref: string, day: string) {
  const input = createAgencyTripSchema.parse({ referencia: ref, pasajeros: 12, tramos: [{ descripcion: "Del club al cerro", salida: day + "T08:10" }] });
  return (await createAgencyTrip(access, input)).viaje;
}

describe.skipIf(!isolated)("asignación y correcciones sobre PostgreSQL", () => {
  beforeAll(async () => {
    await prisma.referralAgency.create({ data: { name: agencyName, nameKey: agencyName.toLowerCase() } });
    access = await prisma.agencyIntegration.create({ data: { agencyName }, select: { id: true, agencyName: true } });
    await prisma.user.create({ data: staff });
    vi.mocked(getCurrentReservationsUserOrRedirect).mockResolvedValue(staff);
    driverId = (await prisma.user.create({ data: { email: "chofer-" + email, role: "DRIVER", isActive: true } })).id;
    vehicleId = (await prisma.vehicle.create({ data: { name: agencyName, kind: "CAMIONETA" } })).id;
  });
  afterAll(async () => {
    await prisma.specialTrip.deleteMany({ where: { client: agencyName } });
    await prisma.agencyIntegration.deleteMany({ where: { agencyName } });
    await prisma.referralAgency.deleteMany({ where: { name: agencyName } });
    await prisma.vehicle.deleteMany({ where: { name: agencyName } });
    await prisma.auditLog.deleteMany({ where: { actorId: staff.id } });
    await prisma.user.deleteMany({ where: { email: { in: [email, "chofer-" + email] } } });
    await prisma.$disconnect();
  });

  it.each(["ficha", "modal", "salidas", "choferes"] as const)("conserva la primera nave asignada desde %s", async source => {
    const day = "2035-07-21";
    const { numero: id } = await trip(source, day);
    const record = await prisma.specialTrip.findUniqueOrThrow({ where: { id } });
    const version = record.updatedAt.toISOString();
    const item = { vehicleId, driverId, start: day + "T08:00", end: day + "T18:00" };
    switch (source) {
      case "ficha":
        await expect(saveTrip(id, version, {}, form({
          client: agencyName, passengers: "12", serviceDate: day, status: "PENDING", billingMode: "UNKNOWN", currency: "ARS",
          legs: JSON.stringify(record.legs), payments: "[]", assignments: JSON.stringify([item])
        }))).rejects.toThrow("NEXT_REDIRECT");
        break;
      case "modal":
        expect(await asignarNavesPendientes(id, version, [item], "")).toMatchObject({ ok: true });
        break;
      case "salidas":
        await expect(addSpecialVehicleAction({}, form({ tripId: id, vehicleId, driverId, from: "08:00", to: "18:00" }))).rejects.toThrow("NEXT_REDIRECT");
        break;
      case "choferes":
        expect(await prisma.$transaction(tx => assignOtherTrip(tx, {
          kind: "special", id, day, driverId, vehicleId, actor: staff, confirmation: ""
        }))).toEqual({ saved: true });
    }
    expect(await prisma.specialTripAssignment.deleteMany({ where: { tripId: id } })).toEqual({ count: 1 });
    const change = await changeAgencyPassengers(access, source, { clave: "c1", pasajeros: 16 });
    expect(change.viaje).toMatchObject({ primeraNaveAsignada: true, pasajeros: 12 });
    expect(change.pedido.estado).toBe("pendiente");
  });

  it("serializa asignación y corrección, pedidos simultáneos y resoluciones repetidas", async () => {
    const day = "2035-07-22", ref = "carrera";
    const { numero: id } = await trip(ref, day);
    const assignment = { tripId: id, vehicleId, driverId, startsAt: new Date(day + "T12:00:00Z"), endsAt: new Date(day + "T21:00:00Z") };
    const [, first] = await Promise.all([
      prisma.specialTripAssignment.create({ data: assignment }), changeAgencyPassengers(access, ref, { clave: "inicial", pasajeros: 14 })
    ]);
    const passengers = first.pedido.estado === "aplicado" ? 14 : 12;
    expect(first.viaje.pasajeros).toBe(passengers);
    const submit = (clave: string, pasajeros: number) => changeAgencyPassengers(access, ref, { clave, pasajeros });
    const [a, b, repeated] = await Promise.all([submit("a", 35), submit("b", 34), submit("a", 35)]);
    expect(a.pedido.numero).toBe(repeated.pedido.numero);
    expect(b.pedido.numero).not.toBe(a.pedido.numero);
    const read = await getAgencyTrip(access, ref);
    const pending = read.pedidos.filter(row => row.estado === "pendiente");
    expect(pending).toHaveLength(1);
    expect(read.pasajeros).toBe(passengers);
    const old = read.pedidos.find(row => row.estado === "sustituido")!;
    await expect(reviewAgencyChange(id, old.numero, "APPLIED", email)).rejects.toMatchObject({ code: "PEDIDO_ACTUALIZADO" });
    const current = pending[0];
    await Promise.all([reviewAgencyChange(id, current.numero, "APPLIED", email), reviewAgencyChange(id, current.numero, "APPLIED", email)]);
    expect((await getAgencyTrip(access, ref)).pasajeros).toBe(current.pasajeros);
    expect((await submit(old.clave, old.pasajeros)).pedido.estado).toBe("sustituido");
    expect(await prisma.agencyPassengerChange.findUniqueOrThrow({ where: { id: current.numero } })).toMatchObject({
      requestedBy: agencyName, resolvedBy: email
    });
  });

  const req = (token: string) => new Request("https://araucana.example.test", { headers: { Authorization: `Bearer ${token}` } });
  const setToken = (token: string | null) => prisma.agencyIntegration.update({
    where: { id: access.id }, data: { tokenHash: token && hashToken(token) }
  });

  it("solo el servidor puede emitir un enlace y una única apertura concurrente obtiene la sesión", async () => {
    const apiToken = newAgencyToken();
    await setToken(apiToken);
    const { ticket } = await issueWidgetLink(req(apiToken));
    await expect(requireAgencyAccess(req(ticket))).rejects.toMatchObject({ status: 401 });
    await expect(activateWidget(req(ticket), "otra-agencia")).rejects.toMatchObject({ status: 401 });
    const results = await Promise.allSettled([
      activateWidget(req(ticket), access.id), activateWidget(req(ticket), access.id)
    ]);
    expect(results.filter(row => row.status === "rejected")).toMatchObject([{ reason: { status: 401 } }]);
    const session = results.find(row => row.status === "fulfilled")!;
    const { grant } = session.value;
    expect(await requireAgencyAccess(req(grant))).toEqual(access);
    expect(await requireAgencyAccess(req(apiToken))).toEqual(access);
    await expect(issueWidgetLink(req(grant))).rejects.toMatchObject({ status: 401 });
    await expect(activateWidget(req(ticket), access.id)).rejects.toMatchObject({ status: 401 });
    expect(await prisma.agencyWidgetSession.findUniqueOrThrow({ where: { tokenHash: hashToken(grant) } }))
      .toMatchObject({ apiTokenHash: hashToken(apiToken), integrationId: access.id });
  });

  it.each(["reemplazo", "revocación"])("%s del token invalida enlaces y sesiones de la agencia", async action => {
    const apiToken = newAgencyToken();
    await setToken(apiToken);
    const { ticket } = await issueWidgetLink(req(apiToken));
    const { grant } = await activateWidget(req(ticket), access.id);
    const pending = await issueWidgetLink(req(apiToken));
    await setToken(action === "reemplazo" ? newAgencyToken() : null);
    await expect(requireAgencyAccess(req(apiToken))).rejects.toMatchObject({ status: 401 });
    await expect(requireAgencyAccess(req(grant))).rejects.toMatchObject({ status: 401 });
    await expect(activateWidget(req(pending.ticket), access.id)).rejects.toMatchObject({ status: 401 });
  });

  it("controla el vencimiento al abrir el enlace y al operar con una sesión", async () => {
    const apiToken = newAgencyToken();
    await setToken(apiToken);
    const { ticket } = await issueWidgetLink(req(apiToken));
    const { grant } = await activateWidget(req(ticket), access.id);
    const pending = await issueWidgetLink(req(apiToken));
    await prisma.agencyWidgetSession.updateMany({ where: { integrationId: access.id }, data: { expiresAt: new Date(0) } });
    await expect(activateWidget(req(pending.ticket), access.id)).rejects.toMatchObject({ status: 401 });
    await expect(requireAgencyAccess(req(grant))).rejects.toMatchObject({ status: 401 });
    await issueWidgetLink(req(apiToken));
    expect(await prisma.agencyWidgetSession.count({ where: { integrationId: access.id } })).toBe(1);
  });

  it("respeta el día local de salida en Chile y la hora argentina de la ficha", async () => {
    const input = createAgencyTripSchema.parse({ referencia: "cruce", pasajeros: 24, tramos: [{
      origen: "Pucón", destino: "San Martín", salida: "2025-06-14T23:10", zona: "America/Santiago",
      llegada: "2025-06-15T06:00", zonaLlegada: "America/Argentina/Salta", pais: "AR_CL"
    }] });
    const { viaje } = await createAgencyTrip(access, input);
    const record = await prisma.specialTrip.findUniqueOrThrow({ where: { id: viaje.numero } });
    expect(record).toMatchObject({ serviceDate: new Date("2025-06-14"), startMinutes: 10, endDate: new Date("2025-06-15") });
    expect(viaje.tramos[0]).toMatchObject(input.tramos[0]);
    await expect(createAgencyTrip(access, { ...input, referencia: "fuera-de-rango",
      tramos: [{ ...input.tramos[0], llegada: "2026-06-15T06:00" }] })).rejects.toMatchObject({ status: 400 });
    await expect(getAgencyTrip(access, "fuera-de-rango")).rejects.toMatchObject({ code: "REFERENCIA_LIBRE" });
  });
});
