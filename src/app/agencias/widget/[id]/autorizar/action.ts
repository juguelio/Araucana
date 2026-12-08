"use server";

import { cookies } from "next/headers";
import { ApiError } from "@/lib/api/responses";
import { getAppUserFromToken } from "@/lib/auth/service";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { issueWidgetGrant } from "@/lib/agency-trips/access";

export async function authorizeWidget(id: string) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return { error: "Ingresá con tu cuenta de Araucana." };
  const user = await getAppUserFromToken(token);
  if (!user?.isActive) return { error: "Tu sesión personal necesita renovarse." };
  try {
    return { grant: await issueWidgetGrant(id, user.id, token) };
  } catch (error) {
    if (error instanceof ApiError) return { error: error.message };
    throw error;
  }
}
