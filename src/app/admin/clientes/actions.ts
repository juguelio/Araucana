"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { createClient, updateClient } from "@/lib/clients/referral-clients";

export type SaveClientState = { error?: string; saved?: boolean };

function value(formData: FormData, key: string) {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw : "";
}

/**
 * Alta y edición de la ficha fiscal de un cliente (#474). El nombre no se edita: es la clave que
 * usan `Reservation.referredBy` y las órdenes ya emitidas; cambiarlo en silencio rompería el
 * histórico. Los datos fiscales sí se corrigen todas las veces que haga falta.
 */
export async function saveClientAction(_previous: SaveClientState, formData: FormData): Promise<SaveClientState> {
  await getCurrentReservationsUserOrRedirect();

  const originalName = value(formData, "originalName").trim();
  const input = {
    name: value(formData, "name"),
    legalName: value(formData, "legalName"),
    cuit: value(formData, "cuit"),
    taxCondition: value(formData, "taxCondition"),
    fiscalAddress: value(formData, "fiscalAddress"),
    email: value(formData, "email"),
    phone: value(formData, "phone"),
    contactName: value(formData, "contactName"),
    notes: value(formData, "notes")
  };

  try {
    if (originalName) {
      await updateClient(prisma, originalName, input);
    } else {
      await createClient(prisma, input);
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "Ya hay una agencia con ese nombre. Podés abrir su ficha desde Agencias." };
    }
    return { error: error instanceof Error ? error.message : "No se pudo guardar el cliente." };
  }

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/contabilidad");
  if (originalName) return { saved: true };
  redirect(`/admin/clientes?${new URLSearchParams({ guardado: "1", cliente: input.name.trim() })}`);
}
