"use server";

import { parseReservationPrice } from "@/lib/booking/admin-price";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { conciliarCobro, conciliarEgreso, ignorarMovimiento, importarExtracto, reabrirMovimiento } from "@/lib/bank/conciliar";
import { vincularEgreso } from "@/lib/bank/egresos-existentes";
import { errorState, type AdminFormState } from "../../form-state";

const BASE = "/admin/contabilidad/banco";

function texto(formData: FormData, clave: string): string {
  const valor = formData.get(clave);
  return typeof valor === "string" ? valor.trim() : "";
}

function revalidar() {
  revalidatePath(BASE);
  revalidatePath("/admin/contabilidad/caja");
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reservas");
  revalidatePath("/admin/reportes");
  revalidatePath("/admin");
}

/**
 * Vuelve a la bandeja con el aviso. Va **fuera** del try de cada acción a propósito: `redirect()`
 * funciona tirando una excepción y, si se la atrapa, la pantalla termina mostrando "NEXT_REDIRECT"
 * en lugar de navegar.
 */
function volver(notice: string, estado?: string): never {
  const params = new URLSearchParams({ notice });
  if (estado) params.set("estado", estado);
  redirect(`${BASE}?${params.toString()}`);
}

export async function importarExtractoAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const actor = await getCurrentAdminOrRedirect();
  const archivo = formData.get("archivo");

  if (!(archivo instanceof File) || archivo.size === 0) {
    return errorState("Elegí el archivo del extracto (OFX o CSV).");
  }
  if (archivo.size > 8 * 1024 * 1024) {
    return errorState("El archivo es muy grande: un extracto mensual no llega a 8 MB.");
  }

  let mensaje: string;
  try {
    const resumen = await importarExtracto({
      texto: await archivo.text(),
      fileName: archivo.name,
      accountLabel: texto(formData, "cuenta") || null,
      actor
    });
    mensaje =
      `${resumen.format}: ${resumen.total} movimientos, ${resumen.nuevos} nuevos` +
      (resumen.repetidos > 0 ? ` y ${resumen.repetidos} que ya estaban` : "") + ".";
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "No pudimos leer el extracto.");
  }

  revalidar();
  volver(mensaje, "NEW");
}

export async function conciliarCobroAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const transactionId = texto(formData, "transactionId");
  const code = texto(formData, "code");
  const appliedCents = parseReservationPrice(texto(formData, "appliedAmount")) ?? undefined;

  let mensaje: string;
  try {
    const resultado = await conciliarCobro({ transactionId, code, actor, appliedCents });
    mensaje = `Cobro conciliado: ${resultado.code}.`;
  } catch (error) {
    mensaje = error instanceof Error ? error.message : "No pudimos conciliar el movimiento.";
  }
  revalidar();
  volver(mensaje);
}

export async function conciliarEgresoAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const transactionId = texto(formData, "transactionId");
  const category = texto(formData, "category");

  let mensaje: string;
  try {
    await conciliarEgreso({ transactionId, category, notes: texto(formData, "notes"), actor });
    mensaje = "Egreso cargado y conciliado.";
  } catch (error) {
    mensaje = error instanceof Error ? error.message : "No pudimos cargar el egreso.";
  }
  revalidar();
  volver(mensaje);
}

export async function vincularEgresoAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  let mensaje: string;
  try {
    await vincularEgreso({ transactionId: texto(formData, "transactionId"), entryId: texto(formData, "entryId"), actor });
    mensaje = "Débito vinculado al egreso existente.";
  } catch (error) {
    mensaje = error instanceof Error ? error.message : "No pudimos vincular el egreso.";
  }
  revalidar();
  volver(mensaje, "NEW");
}

export async function ignorarAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  let mensaje: string;
  try {
    const { status } = await ignorarMovimiento({ transactionId: texto(formData, "transactionId"), actor });
    mensaje = status === "IGNORED" ? "Movimiento descartado." : "Movimiento devuelto a pendientes.";
  } catch (error) {
    mensaje = error instanceof Error ? error.message : "No pudimos cambiar el movimiento.";
  }
  revalidar();
  volver(mensaje);
}

export async function reabrirAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  let mensaje: string;
  try {
    await reabrirMovimiento({ transactionId: texto(formData, "transactionId"), actor });
    mensaje = "Movimiento devuelto a pendientes.";
  } catch (error) {
    mensaje = error instanceof Error ? error.message : "No pudimos reabrir el movimiento.";
  }
  revalidar();
  volver(mensaje);
}
