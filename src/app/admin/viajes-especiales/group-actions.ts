"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { candidates, GroupConflict, updateGroup } from "@/lib/special-trips/group-repository";

const idSchema = z.string().regex(/^[\w-]{1,128}$/);
const selection = z.array(z.string().regex(/^[at]:[\w-]{1,128}$/)).max(500).refine(v => new Set(v).size === v.length);

export async function findGroupItems(id: string, query: string, limit: number) {
  await getCurrentReservationsUserOrRedirect();
  return candidates(idSchema.parse(id), z.string().trim().max(120).parse(query), z.int().min(1).max(500).parse(limit));
}

export async function saveGroup(id: string, previous: string[], next: string[]) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const input = z.object({ id: idSchema, previous: selection, next: selection }).safeParse({ id, previous, next });
  if (!input.success) return "Selección inválida. Podés vincular hasta 500 reservas.";
  try {
    await updateGroup(id, previous, next, actor);
  } catch (error) {
    if (error instanceof GroupConflict) return error.message;
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2003"].includes(error.code)) {
      return "Otra persona modificó estas reservas. Actualizá la ficha y volvé a intentar.";
    }
    throw error;
  }
  revalidatePath("/admin/viajes-especiales/" + id);
  revalidatePath("/admin/reservas/[code]", "page");
  return null;
}
