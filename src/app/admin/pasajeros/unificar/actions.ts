"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { mergePassengers } from "@/lib/crm/merge-passengers";

export async function unificarPasajeros(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const ids = form.getAll("id").map(String);
  const versions = new Map(ids.map(id => [id, String(form.get("version-" + id) ?? "")]));
  const merged = await mergePassengers(prisma, actor, String(form.get("key")), String(form.get("primary")), versions);
  const path = "/admin/pasajeros/unificar";
  revalidatePath("/admin/pasajeros");
  revalidatePath(path);
  redirect(path + (merged ? "?notice=unificados" : "?notice=revisar"));
}
