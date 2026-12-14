"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { plata } from "../clientes/corporativos/formato";
import { centavosDePago } from "@/lib/accounting/sueldos";
import { saldoSalarial } from "@/lib/accounting/saldo-salarial";
import { consultaDeOrigen, SECCIONES, type Seccion } from "@/lib/accounting/secciones";
import { assertMesAbierto, cerrarMes, fechaYHora, reabrirMes } from "@/lib/accounting/cierre";
import { createAccountingEntry, createDriverAdvance, parseAccountingEntryInput, registrarPagoDeSueldo, updateAccountingEntry, updateDriverAdvance, updateUserSalary, voidAccountingEntry, voidDriverAdvance } from "@/lib/accounting/service";
import { mesDelReporteYpf } from "@/lib/accounting/fuel";
import { setIvaInformativo } from "@/lib/accounting/iva";
import { setConfigHorasExtras } from "@/lib/accounting/horas-extras-config";
import { adjuntarComprobante, borrarComprobante, type AttachmentTarget } from "@/lib/accounting/attachments";
import { getCurrentAdminOrRedirect, getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { claveDeConcesion } from "@/lib/accounting/concesiones";
import { recordAudit } from "@/lib/audit/record";
import { importarConsumos } from "@/lib/fleet/importar-consumos";
import { ReporteInvalido, leerReporteYpf } from "@/lib/fleet/reporte-ypf";
import { parsearDatosFiscales } from "@/lib/clients/fiscal-bulk";
import { errorState, type AdminFormState } from "../form-state";

function value(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

function revalidateAccountingPaths() {
  revalidatePath("/admin");
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
}

/** Vuelve al mes y a la sección que se estaban mirando (si vinieron en el formulario), con el aviso. */
function noticeRedirect(path: string, notice: string, mes?: string, seccion?: string, origen?: string): never {
  // `n` es sólo para que el cliente sepa que volvió de un guardado y cierre el modal, aunque
  // el aviso sea el mismo en dos pagos seguidos.
  const query = new URLSearchParams();
  if (mes && /^\d{4}-\d{2}$/.test(mes)) query.set("month", mes);
  if (seccion && (SECCIONES as readonly string[]).includes(seccion)) {
    if (seccion !== "resumen") query.set("seccion", seccion);
    if (mes && origen && origen.length <= 4096) {
      const filtros = new URLSearchParams(consultaDeOrigen(seccion as Seccion, new URLSearchParams(origen), mes));
      for (const [clave, valor] of filtros) if (clave !== "month" && clave !== "seccion") query.append(clave, valor);
    }
  }
  query.set("notice", notice);
  query.set("n", Date.now().toString(36));
  redirect(`${path}?${query}`);
}

export async function createExpenseAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const actor = await getCurrentAdminOrRedirect();

  try {
    const input = parseAccountingEntryInput({
      category: value(formData, "category"),
      amount: value(formData, "amount"),
      occurredAt: value(formData, "occurredAt"),
      vehicleId: value(formData, "vehicleId"),
      vendor: value(formData, "vendor"),
      method: value(formData, "method"),
      notes: value(formData, "notes"),
      ivaRate: value(formData, "ivaRate")
    });

    await createAccountingEntry(input, actor);
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "No pudimos guardar el egreso.");
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", "Egreso guardado.", value(formData, "volverA"), value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/** Corregir un egreso ya cargado: importe, fecha, taller, medio o nave. */
export async function updateExpenseAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const actor = await getCurrentAdminOrRedirect();

  try {
    const id = value(formData, "id");
    if (!id) throw new Error("No sabemos qué egreso corregir: recargá la página.");

    const input = parseAccountingEntryInput({
      category: value(formData, "category"),
      amount: value(formData, "amount"),
      occurredAt: value(formData, "occurredAt"),
      vehicleId: value(formData, "vehicleId"),
      vendor: value(formData, "vendor"),
      method: value(formData, "method"),
      notes: value(formData, "notes"),
      ivaRate: value(formData, "ivaRate")
    });

    await updateAccountingEntry(id, input, actor);
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "No pudimos corregir el egreso.");
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", "Egreso corregido.", value(formData, "volverA"), value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/**
 * Anular: el gasto deja de sumar pero la fila queda con su motivo. No se borra porque el contador
 * tiene que poder explicar por qué no está.
 */
export async function voidExpenseAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  let notice = "Egreso anulado: dejó de sumar en los totales.";

  try {
    await voidAccountingEntry(value(formData, "id"), value(formData, "motivo"), actor);
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos anular el egreso.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, value(formData, "volverA"), value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/**
 * Cerrar el mes (7-dic): desde ahí no se carga, corrige ni anula nada con fecha de ese mes. Es lo que
 * hace que el Excel que bajó el contador siga siendo el número que mandó.
 */
export async function cerrarMesAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  let notice = "Mes cerrado.";

  try {
    await cerrarMes(value(formData, "period"), value(formData, "note"), actor);
    notice = "Mes cerrado: lo que sigue entra como ajuste del mes siguiente.";
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos cerrar el mes.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/** Reabrir es una decisión con motivo, y queda en la auditoría. No borra el cierre. */
export async function reabrirMesAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  let notice = "Mes reabierto.";

  try {
    const horas = Number(value(formData, "horas") || 24);
    if (!Number.isFinite(horas) || horas <= 0) throw new Error("Elegí cuánto tiempo queda reabierto.");
    const hasta = new Date(Date.now() + horas * 3600_000);
    await reabrirMes(value(formData, "period"), value(formData, "motivo"), hasta, actor);
    notice = `Mes reabierto hasta el ${fechaYHora(hasta)}: después vuelve a cerrarse solo.`;
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos reabrir el mes.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/**
 * Adelanto a un chofer: sale plata hoy y se descuenta del sueldo del mes. El egreso se crea solo; el
 * operador no tiene que cargarlo dos veces.
 */
export async function createAdvanceAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  let notice = "Adelanto registrado.";
  const mes = value(formData, "volverA");

  try {
    const driverId = value(formData, "driverId");
    const driver = await prisma.user.findFirst({ where: { id: driverId, role: "DRIVER", isActive: true }, select: { id: true } });
    if (!driver) throw new Error("Elegí un chofer activo.");

    const input = parseAccountingEntryInput({
      category: "DRIVER_ADVANCE",
      amount: value(formData, "amount"),
      occurredAt: value(formData, "occurredAt"),
      userId: driver.id,
      method: value(formData, "method"),
      notes: value(formData, "notes")
    }, "adelanto");

    await createDriverAdvance(
      {
        driverId: driver.id,
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        method: input.method ?? null,
        notes: input.notes ?? null
      },
      actor
    );
    notice = `Adelanto registrado: se descuenta del sueldo${mes ? ` de ${mes}` : ""}.`;
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos registrar el adelanto.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/** Corregir un adelanto: mueve el egreso y el descuento del sueldo juntos, y queda en la auditoría. */
export async function updateAdvanceAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  let notice = "Adelanto corregido.";

  try {
    const input = parseAccountingEntryInput({
      category: "DRIVER_ADVANCE",
      amount: value(formData, "amount"),
      occurredAt: value(formData, "occurredAt"),
      method: value(formData, "method"),
      notes: value(formData, "notes")
    }, "adelanto");

    await updateDriverAdvance(
      value(formData, "id"),
      {
        driverId: value(formData, "driverId"),
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        method: input.method ?? null,
        notes: input.notes ?? null
      },
      actor
    );
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos corregir el adelanto.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/** Anular un adelanto: deja de descontarse del sueldo y su egreso sale de los totales, con motivo. */
export async function voidAdvanceAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  let notice = "Adelanto anulado: dejó de descontarse del sueldo.";

  try {
    await voidDriverAdvance(value(formData, "id"), value(formData, "motivo"), actor);
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos anular el adelanto.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

/** El sueldo pactado se carga y se corrige acá, en la fila de Sueldos, sin abrir Usuarios. */
export async function updateSalaryAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  let notice = "Sueldo actualizado.";

  try {
    await updateUserSalary(value(formData, "userId"), value(formData, "amount"), value(formData, "currency"), actor);
  } catch (error) {
    notice = error instanceof Error ? error.message : "No pudimos guardar el sueldo.";
  }

  revalidateAccountingPaths();
  noticeRedirect("/admin/contabilidad", notice, mes, value(formData, "volverSeccion"), value(formData, "consultaOrigen"));
}

export async function consultarSaldoParaPago(userId: string, mes: string) {
  await getCurrentAdminOrRedirect();
  return saldoSalarial(userId, mes);
}

export async function createSalaryPaymentAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const actor = await getCurrentAdminOrRedirect();
  let aviso = "Pago de sueldo registrado.";

  try {
    const userId = value(formData, "userId");
    const user = await prisma.user.findFirst({
      where: {
        id: userId,
        role: {
          in: ["DRIVER", "SECRETARY"]
        },
        isActive: true
      },
      select: {
        id: true,
        role: true
      }
    });

    if (!user) {
      throw new Error("Elegí una secretaria o chofer activo.");
    }

    const input = parseAccountingEntryInput({
      category: user.role === "DRIVER" ? "DRIVER_SALARY" : "SECRETARY_SALARY",
      amount: value(formData, "amount"),
      occurredAt: value(formData, "occurredAt"),
      userId: user.id,
      salaryPeriod: value(formData, "salaryPeriod"),
      method: value(formData, "method"),
      notes: value(formData, "notes")
    }, "sueldo");

    // Pago y adelantos en una sola transacción (#607): si falla la aplicación, no queda el pago
    // registrado sin descontar —que es cómo se termina pagando dos veces.
    if (centavosDePago(value(formData, "amount")) !== input.amountCents) throw new Error("Revisá el importe. Usá coma para los centavos.");
    if (!input.method) throw new Error("Elegí el medio de pago para el arqueo.");
    const { entry, aplicadoCents } = await registrarPagoDeSueldo(input, actor, {
      version: value(formData, "version"), aceptaExcedente: value(formData, "excedente") === "si"
    });
    if (aplicadoCents) aviso += ` Se aplicaron ${plata(aplicadoCents, entry.currency)} de adelantos.`;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2034") {
      return errorState("Hubo otro movimiento mientras guardabas. Actualizá el saldo y revisá el importe.");
    }
    return errorState(error instanceof Error ? error.message : "No pudimos registrar el pago.");
  }

  revalidateAccountingPaths();
  noticeRedirect(
    "/admin/contabilidad",
    aviso,
    value(formData, "salaryPeriod"),
    value(formData, "volverSeccion"),
    value(formData, "consultaOrigen")
  );
}

/**
 * El reporte de YPF Ruta también se sube desde Contabilidad → Egresos (pedido del operador: «que se
 * pueda cargar desde ambos lados»). Es el mismo importador idempotente y la misma tabla `FuelLoad`
 * que usa Naves → Consumos: subirlo dos veces no duplica plata, y el gasoil sigue entrando como
 * egreso derivado en lectura, con la fecha de cada carga.
 */
export async function importarReporteYpfAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const archivo = formData.get("archivo");

  if (!(archivo instanceof File) || archivo.size === 0) {
    noticeRedirect("/admin/contabilidad", "Elegí el archivo del reporte de YPF.", undefined, "egresos");
  }

  // El redirect final NO va dentro del try: `redirect()` tira NEXT_REDIRECT y el catch lo convierte
  // en «no se pudo leer el archivo» aunque las cargas ya estén importadas (pasó en la verificación).
  let filas: Awaited<ReturnType<typeof leerReporteYpf>>;
  let resumen: Awaited<ReturnType<typeof importarConsumos>>;

  try {
    filas = await leerReporteYpf(Buffer.from(await archivo.arrayBuffer()));
    resumen = await importarConsumos(filas);
  } catch (error) {
    const motivo = error instanceof ReporteInvalido ? error.message : "No se pudo leer el archivo.";
    noticeRedirect("/admin/contabilidad", motivo, undefined, "egresos");
  }

  await recordAudit(prisma, {
    actor: { id: actor.id, name: actor.name ?? actor.email ?? "Admin", role: actor.role },
    action: "IMPORT",
    entity: "VEHICLE",
    summary: `Reporte de YPF Ruta importado desde Contabilidad: ${archivo.name}`,
    changes: {
      cargas: { before: null, after: String(resumen.creadas) },
      repetidas: { before: null, after: String(resumen.yaEstaban) },
      sinUnidad: { before: null, after: String(resumen.sinUnidad) }
    }
  });

  // La tarjeta de combustible y los consumos por nave viven en Naves: se refrescan también.
  revalidatePath("/admin/naves");
  revalidatePath("/admin/naves/consumos");
  revalidateAccountingPaths();

  const aviso =
    `Reporte de YPF importado: ${resumen.creadas} ${resumen.creadas === 1 ? "carga nueva" : "cargas nuevas"}` +
    `${resumen.yaEstaban ? ` · ${resumen.yaEstaban} ya estaban` : ""}` +
    `${resumen.sinUnidad ? ` · ${resumen.sinUnidad} sin unidad` : ""}.`;
  // Se abre el mes del reporte, no el que se estaba mirando: el archivo suele ser del mes anterior.
  noticeRedirect("/admin/contabilidad", aviso, mesDelReporteYpf(filas) ?? undefined, "egresos");
}

/**
 * Volver a la pantalla exacta desde donde se subió el comprobante (Contabilidad, la cuenta de un
 * cliente o la ficha de un viaje), con el aviso. `volver` ya viene con su `?cliente=…&month=…`.
 */
function volverCon(aviso: string, volver: string): never {
  let url: URL;
  try {
    url = new URL(volver, "http://araucana.local");
  } catch {
    url = new URL("/admin/contabilidad", "http://araucana.local");
  }
  url.searchParams.set(url.pathname.startsWith("/admin/viajes-especiales/") ? "aviso" : "notice", aviso);
  url.searchParams.set("n", Date.now().toString(36));
  redirect(`${url.pathname}?${url.searchParams.toString()}`);
}

/**
 * Adjuntar la factura de un egreso o el comprobante de un cobro de viaje especial. Se puede aunque el
 * mes esté cerrado: adjuntar evidencia no cambia ningún número (borrarla sí está bloqueado).
 */
export async function attachReceiptAction(formData: FormData): Promise<void> {
  const volver = value(formData, "volver") || "/admin/contabilidad";
  const target = value(formData, "target") as AttachmentTarget;
  const actor = target === "TRIP_PAYMENT" ? await getCurrentReservationsUserOrRedirect() : await getCurrentAdminOrRedirect();

  try {
    const archivo = formData.get("file");
    if (!(archivo instanceof File) || archivo.size === 0) {
      throw new Error("No llegó el archivo. Elegí de nuevo el comprobante (PDF, JPG o la foto del celular).");
    }
    if (target !== "ENTRY" && target !== "TRIP_PAYMENT") throw new Error("¿A qué movimiento se lo adjuntamos?");

    await adjuntarComprobante({ target, targetId: value(formData, "targetId"), file: archivo, actor });
  } catch (error) {
    volverCon(error instanceof Error ? error.message : "No pudimos adjuntar el comprobante.", volver);
  }

  revalidateAccountingPaths();
  volverCon("Comprobante adjuntado.", volver);
}

export async function deleteReceiptAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const volver = value(formData, "volver") || "/admin/contabilidad";

  try {
    await borrarComprobante(value(formData, "id"), actor);
  } catch (error) {
    volverCon(error instanceof Error ? error.message : "No pudimos borrar el comprobante.", volver);
  }

  revalidateAccountingPaths();
  volverCon("Comprobante eliminado.", volver);
}

/**
 * Prende o apaga el IVA informativo. No toca ningún egreso cargado: apagarlo sólo esconde el campo.
 */
export async function setIvaInformativoAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const volver = value(formData, "volver") || "/admin/contabilidad";

  try {
    await setIvaInformativo(value(formData, "on") === "on", actor);
  } catch (error) {
    volverCon(error instanceof Error ? error.message : "No pudimos cambiar el modo IVA.", volver);
  }

  revalidateAccountingPaths();
  volverCon(value(formData, "on") === "on" ? "IVA informativo prendido." : "IVA informativo apagado.", volver);
}

/**
 * Datos fiscales de las agencias, pegados desde la planilla del contador.
 *
 * La pantalla de Viajes especiales mostraba «sin ficha» en 33 de 34 agencias y no había forma de
 * cargarlas desde ahí: había que ir a Clientes, buscar la agencia y abrir el modal, una por una. Acá
 * se pega el bloque tal cual sale de Excel.
 */
export async function importarDatosFiscalesAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "volverA");
  const { filas, errores } = parsearDatosFiscales(String(formData.get("datos") ?? ""));

  if (!filas.length) {
    noticeRedirect(
      "/admin/contabilidad",
      errores.length
        ? `No se cargó nada: ${errores[0].motivo}`
        : "Pegá las líneas de la planilla: agencia, CUIT, razón social y condición, separadas por tabulación o punto y coma.",
      mes,
      "viajes"
    );
  }

  const agencias = await prisma.referralAgency.findMany({ select: { name: true } });
  const porNombre = new Map(agencias.map((agencia) => [agencia.name.trim().toLowerCase(), agencia.name]));
  const actualizadas: string[] = [];
  const creadas: string[] = [];
  const noEncontradas: string[] = [];

  for (const fila of filas) {
    const fiscal = {
      ...(fila.cuit ? { cuit: fila.cuit } : {}),
      ...(fila.legalName ? { legalName: fila.legalName } : {}),
      ...(fila.taxCondition ? { taxCondition: fila.taxCondition } : {})
    };
    const nombre = porNombre.get(fila.agencia.trim().toLowerCase());

    if (!nombre) {
      // Un cliente que aparece en los viajes pero no tiene ficha: si la planilla trae CUIT, se crea.
      // Sin CUIT no se inventa una agencia nueva — sería un nombre suelto en el directorio.
      if (!fila.cuit) {
        noEncontradas.push(fila.agencia);
        continue;
      }
      await prisma.referralAgency.create({
        data: { name: fila.agencia.trim(), nameKey: fila.agencia.trim().toLowerCase(), ...fiscal }
      });
      creadas.push(fila.agencia.trim());
      continue;
    }

    await prisma.referralAgency.update({ where: { name: nombre }, data: fiscal });
    actualizadas.push(nombre);
  }

  // La auditoría también se escribe cuando sólo hubo fichas nuevas: antes dependía de
  // `actualizadas` y crear agencias con CUIT desde la planilla no dejaba rastro (#645).
  if (actualizadas.length || creadas.length) {
    await recordAudit(prisma, {
      actor: { id: actor.id, name: actor.name ?? actor.email ?? "Admin", role: actor.role },
      action: "UPDATE",
      entity: "REFERRAL_AGENCY",
      summary: [
        `Datos fiscales cargados desde planilla: ${actualizadas.length} ${actualizadas.length === 1 ? "actualizada" : "actualizadas"}`,
        creadas.length ? `${creadas.length} ${creadas.length === 1 ? "nueva" : "nuevas"}` : ""
      ].filter(Boolean).join(", "),
      changes: {
        agencias: { before: null, after: actualizadas.join(", ") },
        ...(creadas.length ? { creadas: { before: null, after: creadas.join(", ") } } : {}),
        ...(noEncontradas.length ? { sinFicha: { before: null, after: noEncontradas.join(", ") } } : {})
      }
    });
  }

  revalidateAccountingPaths();
  revalidatePath("/admin/clientes");

  const partes = [
    actualizadas.length ? `${actualizadas.length} ${actualizadas.length === 1 ? "agencia actualizada" : "agencias actualizadas"}` : "",
    creadas.length ? `${creadas.length} ${creadas.length === 1 ? "ficha nueva" : "fichas nuevas"}` : "",
    noEncontradas.length ? `${noEncontradas.length} sin ficha: ${noEncontradas.slice(0, 4).join(", ")}${noEncontradas.length > 4 ? "…" : ""}` : "",
    errores.length ? `${errores.length} ${errores.length === 1 ? "línea con error" : "líneas con error"}: ${errores[0].motivo}` : ""
  ].filter(Boolean);

  // El motivo del error ya viene con punto final: no se le agrega otro.
  noticeRedirect("/admin/contabilidad", `${partes.join(" · ").replace(/\.+$/, "")}.`, mes, "viajes");
}

/**
 * Horas extras (8-dic): cómo se cuentan los viajes largos, desde cuántas horas por día son extras y,
 * si se cargan, el divisor del sueldo y el recargo para ver la plata. Queda auditado.
 */
export async function saveHorasExtrasAction(formData: FormData): Promise<void> {
  const actor = await getCurrentAdminOrRedirect();
  const volver = value(formData, "volver") || "/admin/contabilidad?seccion=sueldos";
  const numero = (clave: string) => {
    const crudo = value(formData, clave).replace(",", ".");
    if (!crudo) return null;
    const n = Number(crudo);
    return Number.isFinite(n) ? n : Number.NaN;
  };
  try {
    const modo = value(formData, "criterio");
    const tope = numero("tope");
    const umbral = numero("umbral");
    const divisor = numero("divisor");
    const recargo = numero("recargo");
    if (modo === "tope-diario" && (tope == null || Number.isNaN(tope) || tope < 1 || tope > 24)) {
      throw new Error("Con tope diario, cargá cuántas horas por día suma el viaje largo (de 1 a 24).");
    }
    if (umbral == null || Number.isNaN(umbral) || umbral < 1 || umbral > 24) throw new Error("Las extras empiezan entre 1 y 24 horas por día.");
    if (divisor != null && (Number.isNaN(divisor) || divisor < 1 || divisor > 744)) throw new Error("El divisor son las horas del mes: entre 1 y 744.");
    if (recargo != null && (Number.isNaN(recargo) || recargo < 0 || recargo > 300)) throw new Error("El recargo va de 0 a 300 %.");
    if ((divisor == null) !== (recargo == null)) throw new Error("Para ver la plata hacen falta los dos: el divisor y el recargo. Dejá los dos vacíos para ver sólo horas.");
    await setConfigHorasExtras({
      criterio: modo === "punta-a-punta" ? { modo: "punta-a-punta" } : modo === "tope-diario" ? { modo: "tope-diario", topeHoras: tope! } : null,
      umbralDiario: umbral,
      divisorMensual: divisor,
      recargoPct: recargo
    }, actor);
  } catch (error) {
    volverCon(error instanceof Error ? error.message : "No pudimos guardar las horas extras.", volver);
  }
  revalidateAccountingPaths();
  volverCon("Horas extras guardadas.", volver);
}

export async function guardarAcuerdoConcesion(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const mes = value(formData, "month");
  const clave = value(formData, "clave");
  const moneda = value(formData, "currency");
  const monto = centavosDePago(value(formData, "amount"), 99_999_999_999_999);
  const revision = Number(value(formData, "revision"));
  let aviso = "Importe pactado guardado.";
  try {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) || !["ARS", "USD"].includes(moneda) || monto === null) {
      throw new Error("Revisá el mes, la moneda y el importe. Usá coma para los centavos.");
    }
    await prisma.$transaction(async tx => {
      await assertMesAbierto(new Date(mes + "-01T00:00:00Z"), tx);
      const where = { period: mes, routeKey: clave };
      const anterior = await tx.concessionAgreement.findUnique({ where: { period_routeKey: where } });
      const conflicto = "El acuerdo cambió. Revisá el importe actual antes de volver a guardarlo.";
      if ((anterior?.revision ?? 0) !== revision) throw new Error(conflicto);
      const datos = { amountCents: BigInt(monto), currency: moneda };
      let recorrido = anterior?.routeName;
      if (anterior) {
        const cambio = await tx.concessionAgreement.updateMany({ where: { ...where, revision }, data: { ...datos, revision: { increment: 1 } } });
        if (!cambio.count) throw new Error(conflicto);
      } else {
        const servicio = await tx.schoolRun.findUnique({ where: { id: value(formData, "servicio") }, select: { serviceDate: true, kind: true, routeName: true } });
        if (!servicio || servicio.serviceDate.toISOString().slice(0, 7) !== mes || claveDeConcesion(servicio) !== clave) {
          throw new Error("El recorrido cambió. Volvé a abrir el mes.");
        }
        recorrido = servicio.routeName;
        const alta = await tx.concessionAgreement.createMany({ data: [{ ...where, ...datos, routeName: recorrido, kind: servicio.kind }], skipDuplicates: true });
        if (!alta.count) throw new Error(conflicto);
      }
      await recordAudit(tx, { actor, action: anterior ? "UPDATE" : "CREATE", entity: "ACCOUNTING_ENTRY",
        entityId: mes + "|" + clave, entityLabel: recorrido, summary: `Importe pactado de ${mes}: ${anterior ? plata(Number(anterior.amountCents), anterior.currency) + " → " : ""}${plata(monto, moneda)}.` });
    });
  } catch (error) {
    aviso = error instanceof Error && !("clientVersion" in error) ? error.message : "No pudimos guardar el acuerdo.";
  }
  revalidatePath("/admin/contabilidad");
  noticeRedirect("/admin/contabilidad", aviso, mes, "concesiones");
}
