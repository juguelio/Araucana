"use server";

import type { Prisma } from "@prisma/client";
import { readCrew } from "@/lib/fleet/crew-input";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentOfficeUserOrRedirect, getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { recordEntityAudit } from "@/lib/audit/entity";
import { prisma } from "@/lib/db/prisma";
import { absenceDay, driverAbsenceProblem } from "@/lib/driver/absences";
import { dayInterval } from "@/lib/special-trips/conflicts";
import { dateOnly } from "@/lib/special-trips/data";
import { normalizarTipoDeConcesion } from "@/lib/school-runs/kinds";

type Pair = { vehicleId: string; driverId: string };
async function validateCrew(tx: Prisma.TransactionClient, crew: Pair[], previous: { vehicleId: string | null; driverId: string | null; extraUnits: { vehicleId: string; driverId: string | null }[] } | null) {
  const old = previous ? [previous, ...previous.extraUnits] : [];
  const vehicles = crew.map(p => p.vehicleId).filter(id => id && !old.some(p => p.vehicleId === id));
  const drivers = crew.map(p => p.driverId).filter(id => id && !old.some(p => p.driverId === id));
  if (vehicles.length && await tx.vehicle.count({ where: { id: { in: vehicles }, isActive: true } }) !== vehicles.length) return "Elegí naves activas.";
  if (drivers.length && await tx.user.count({ where: { id: { in: drivers }, isActive: true, role: "DRIVER" } }) !== drivers.length) return "Elegí choferes activos.";
}

async function checkAbsences(tx: Prisma.TransactionClient, serviceDate: Date, drivers: (string | null)[]) {
  for (const driverId of [...new Set(drivers.filter(Boolean))].sort()) {
    if (!driverId) continue;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${driverId} FOR NO KEY UPDATE`;
    const absence = await driverAbsenceProblem(tx, { driverId, ...dayInterval(absenceDay(serviceDate)) });
    if (absence) return absence;
  }
}

async function writeExtras(tx: Prisma.TransactionClient, runId: string, crew: Pair[]) {
  await tx.schoolRunUnit.deleteMany({ where: { runId } });
  if (crew.length > 1) await tx.schoolRunUnit.createMany({ data: crew.slice(1).map(p => ({ runId, vehicleId: p.vehicleId, driverId: p.driverId || null })) });
}

export async function assignSchoolRunResources(form: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const id = field("id");
  const vehicleId = field("vehicleId");
  const driverId = field("driverId") || null;
  const revision = field("revision");
  const fecha = field("fecha");
  const returnTo = field("returnTo");
  const back = (notice: string): never => {
    // Choferes y el Panel vuelven a su pantalla con el aviso.
    if (/^\/admin(?:\/choferes(?:\/calendario|\/[\w-]+\/actividad)?)?(?:\?|$)/.test(returnTo)) {
      const url = new URL(returnTo, "https://araucana.local");
      url.searchParams.set("notice", notice);
      url.searchParams.set("guardado", Date.now().toString(36));
      return redirect(url.pathname + url.search);
    }
    const safe = /^\/admin\/escolares(?:\/mes)?(?:\?|$)/.test(returnTo) ? returnTo : `/admin/escolares?fecha=${fecha}`;
    const url = new URL(safe, "https://araucana.local");
    if (url.searchParams.get("aviso") === notice) url.searchParams.set("guardado", Date.now().toString(36));
    url.searchParams.set("aviso", notice);
    return redirect(url.pathname + url.search);
  };
  const input = readCrew(form);
  if (input?.error) return back(input.error);
  if (input?.crew) {
    const crew = input.crew;
    const message = await prisma.$transaction(async tx => {
      const previous = await tx.schoolRun.findUnique({ where: { id }, include: { extraUnits: true } });
      if (!previous || String(previous.revision) !== revision) return "El servicio cambió. Volvé a abrirlo antes de asignar.";
      const invalid = await validateCrew(tx, crew, previous);
      if (invalid) return invalid;
      const current = [previous, ...previous.extraUnits];
      const absence = await checkAbsences(tx, previous.serviceDate, crew.filter(p => !current.some(c => c.driverId === p.driverId && c.vehicleId === p.vehicleId)).map(p => p.driverId));
      if (absence) return absence;
      const updated = await tx.schoolRun.updateMany({ where: { id, revision: previous.revision },
        data: { vehicleId: crew[0]?.vehicleId || null, driverId: crew[0]?.driverId || null, revision: { increment: 1 } } });
      if (!updated.count) return "Otra persona editó el servicio. Revisá las asignaciones.";
      await writeExtras(tx, id, crew);
      await recordEntityAudit(tx, { actor, entity: "SCHOOL_RUN", entityId: id, entityLabel: previous.routeName,
        summary: "Asignaciones del servicio actualizadas.", before: { unidades: [previous, ...previous.extraUnits].map(p => ({ vehicleId: p.vehicleId, driverId: p.driverId })) }, after: { unidades: crew } });
      return "Asignaciones guardadas.";
    });
    revalidatePath("/admin/choferes/calendario");
    revalidatePath("/admin/escolares");
    revalidatePath("/admin/escolares/mes");
    revalidatePath(`/admin/escolares/${id}`);
    return back(message);
  }
  if (!id || !vehicleId) back("Elegí una nave para asignar.");
  const [nave, chofer] = await Promise.all([
    prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { isActive: true, name: true } }),
    driverId
      ? prisma.user.findUnique({ where: { id: driverId }, select: { isActive: true, role: true, name: true, email: true } })
      : Promise.resolve(null)
  ]);
  if (!nave?.isActive) back("Esa nave no está disponible: elegí una unidad activa.");
  if (driverId && !(chofer?.isActive && chofer.role === "DRIVER")) back("Ese chofer no está disponible: elegí un chofer activo.");
  const message = await prisma.$transaction(async (tx) => {
    const previous = await tx.schoolRun.findUnique({ where: { id } });
    if (!previous) return "El servicio ya no existe.";
    if (revision && String(previous.revision) !== revision) return "El servicio cambió. Volvé a abrirlo antes de asignar.";
    if (driverId !== previous.driverId || vehicleId !== previous.vehicleId) {
      const absence = await checkAbsences(tx, previous.serviceDate, [driverId]);
      if (absence) return absence;
    }
    const after = await tx.schoolRun.update({
      where: { id },
      data: { vehicleId, driverId, revision: { increment: 1 } }
    });
    await recordEntityAudit(tx, {
      actor, entity: "SCHOOL_RUN", entityId: id, entityLabel: previous.routeName,
      summary: "Nave y chofer asignados desde Concesiones.",
      before: { vehicleId: previous.vehicleId, driverId: previous.driverId },
      after: { vehicleId: after.vehicleId, driverId: after.driverId }
    });
    return null;
  });
  if (message) back(message);
  revalidatePath("/admin/choferes/calendario");
  revalidatePath("/admin/escolares");
  revalidatePath("/admin/escolares/mes");
  revalidatePath(`/admin/escolares/${id}`);
  return back(`Nave ${nave?.name ?? "asignada"}${chofer ? ` y chofer ${chofer.name ?? chofer.email}` : ""} guardados.`);
}

export async function saveSchoolRun(_previousError: string, form: FormData): Promise<string> {
  const actor = await getCurrentAdminOrRedirect();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const id = field("id");
  const revision = field("revision");
  const date = field("date");
  const serviceDate = dateOnly(date);
  const kind = normalizarTipoDeConcesion(field("kind"));
  const routeName = field("routeName");
  const shift = field("shift");
  const input = readCrew(form);
  const crew = input?.crew;
  const driverId = (crew ? crew[0]?.driverId : field("driverId")) || null;
  const vehicleId = (crew ? crew[0]?.vehicleId : field("vehicleId")) || null;
  const companion = field("companion") || null;
  const notes = field("notes") || null;
  const review = field("review") || null;
  const detail = "/admin/escolares/" + encodeURIComponent(id);
  if (input?.error) return input.error;
  if (!serviceDate || !routeName || !shift || !id || routeName.length > 400 || shift.length > 100 ||
      (companion?.length ?? 0) > 200 || (notes?.length ?? 0) > 2000 || (review?.length ?? 0) > 2000) {
    return "Revisá la fecha, el recorrido, el turno y la extensión de los campos.";
  }
  const data = { kind, routeName, serviceDate, shift, driverId, vehicleId, companion, notes, review };
  const message = await prisma.$transaction(async (tx) => {
    const previous = await tx.schoolRun.findUnique({ where: { id }, include: { extraUnits: true } });
    if (!revision && previous) return "Servicio de concesión guardado.";
    if (revision && (!previous || String(previous.revision) !== revision)) {
      return "El registro cambió. Revisá la versión guardada.";
    }
    if (crew) {
      const invalid = await validateCrew(tx, crew, previous);
      if (invalid) return invalid;
    }
    if (!crew && driverId && driverId !== previous?.driverId && !await tx.user.findFirst({ where: { id: driverId, role: "DRIVER", isActive: true } })) {
      return "Elegí un chofer activo.";
    }
    if (!crew && vehicleId && vehicleId !== previous?.vehicleId && !await tx.vehicle.findFirst({ where: { id: vehicleId, isActive: true } })) {
      return "Elegí una nave activa.";
    }
    const current = previous && +previous.serviceDate === +serviceDate ? [previous, ...previous.extraUnits] : [];
    const next = crew ?? [{ vehicleId, driverId }, ...(previous?.extraUnits ?? [])];
    const absence = await checkAbsences(tx, serviceDate, next.filter(p => !current.some(c => c.driverId === p.driverId && c.vehicleId === p.vehicleId)).map(p => p.driverId));
    if (absence) return absence;
    if (previous) {
      const update = await tx.schoolRun.updateMany({ where: { id, revision: previous.revision }, data: { ...data, revision: { increment: 1 } } });
      if (!update.count) return "Otra persona editó el recorrido. Revisá la versión guardada.";
    } else {
      if (!/^[\da-f-]{36}$/i.test(id)) return "Volvé a abrir el formulario de alta.";
      const created = await tx.schoolRun.createMany({ data: [{ id, ...data }], skipDuplicates: true });
      if (!created.count) return "Servicio de concesión guardado.";
    }
    if (crew) await writeExtras(tx, id, crew);
    await recordEntityAudit(tx, {
      actor, entity: "SCHOOL_RUN", entityId: id, entityLabel: routeName,
      summary: "Servicio de concesión guardado para el " + date,
      before: previous ? Object.fromEntries(Object.keys(data).map(key => [key, previous[key as keyof typeof data]])) : null,
      after: crew ? { ...data, unidades: crew } : data
    });
    return "Servicio de concesión guardado.";
  });
  revalidatePath("/admin/choferes/calendario");
  revalidatePath("/admin/escolares");
  revalidatePath("/admin/escolares/mes");
  revalidatePath(detail);
  if (message !== "Servicio de concesión guardado.") return message;
  if (!revision) revalidatePath("/admin/reservas/nueva");
  redirect(detail + "?" + new URLSearchParams({ aviso: message }));
}
