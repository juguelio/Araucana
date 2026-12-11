"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordAuditBestEffort } from "@/lib/audit/record";
import { isValidPassword } from "@/lib/auth/password";
import { changeAccountPassword, getAppUserFromToken } from "@/lib/auth/service";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

export type ProfileFormState = { error?: string; message?: string };

export async function updateProfileAction(_state: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getAppUserFromToken();
  if (!user) redirect("/login");

  const name = form.get("name");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
    return { error: "Ingresá un nombre de hasta 120 caracteres." };
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { name: name.trim() },
    select: { name: true }
  });
  await recordAuditBestEffort(prisma, {
    actor: user, action: "UPDATE", entity: "USER", entityId: user.id, entityLabel: updated.name ?? user.email,
    summary: "La cuenta actualizó su nombre desde el perfil."
  });
  refresh();
  return { message: "Nombre actualizado." };
}

export async function updateProfilePhotoAction(_state: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getAppUserFromToken();
  if (!user) redirect("/login");

  const remove = form.get("intent") === "remove";
  if (remove) {
    await prisma.userProfilePhoto.deleteMany({ where: { userId: user.id } });
  } else {
    const file = form.get("photo");
    if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) {
      return { error: "Elegí una foto de hasta 4 MB." };
    }

    let image: Uint8Array<ArrayBuffer>;
    try {
      const { default: sharp } = await import("sharp");
      const source = sharp(await file.arrayBuffer(), { limitInputPixels: 25_000_000 });
      const { format } = await source.metadata();
      if (format !== "jpeg" && format !== "png" && format !== "webp") {
        return { error: "Elegí una imagen JPG, PNG o WebP." };
      }
      const buffer = await source.autoOrient().resize(160, 160).webp({ quality: 82 }).toBuffer();
      image = new Uint8Array(buffer);
    } catch {
      return { error: "No pudimos abrir la foto. Probá con otra imagen." };
    }

    await prisma.userProfilePhoto.upsert({
      where: { userId: user.id },
      update: { image },
      create: { userId: user.id, image }
    });
  }

  await recordAuditBestEffort(prisma, {
    actor: user, action: "UPDATE", entity: "USER", entityId: user.id, entityLabel: user.name ?? user.email,
    summary: remove ? "La cuenta quitó su foto de perfil." : "La cuenta actualizó su foto de perfil."
  });
  refresh();
  return { message: remove ? "Foto eliminada." : "Foto actualizada." };
}

export async function changePasswordAction(_state: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const user = token ? await getAppUserFromToken(token) : null;
  if (!user || !token) redirect("/login");

  const currentPassword = form.get("currentPassword");
  const newPassword = form.get("newPassword");
  if (typeof newPassword !== "string" || !isValidPassword(newPassword)) {
    return { error: "Usá al menos 12 caracteres y hasta 72 bytes para la contraseña nueva." };
  }
  if (newPassword !== form.get("confirmation")) {
    return { error: "Las contraseñas nuevas no coinciden." };
  }
  if (typeof currentPassword !== "string" || !currentPassword || Buffer.byteLength(currentPassword) > 72 ||
    !(await changeAccountPassword(user.id, token, currentPassword, newPassword))) {
    return { error: "No se pudo verificar la contraseña actual." };
  }

  await recordAuditBestEffort(prisma, {
    actor: user, action: "UPDATE", entity: "USER", entityId: user.id, entityLabel: user.email,
    summary: "La cuenta cambió su contraseña desde el perfil."
  });
  return { message: "Contraseña actualizada. Se cerraron las demás sesiones." };
}
