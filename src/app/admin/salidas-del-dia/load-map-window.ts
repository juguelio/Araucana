"use server";

import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { isDateKey } from "@/lib/operations/day-board";
import { readMapWindow } from "./map-window";

export async function loadMapWindow(date: string) {
  const user = await getCurrentReservationsUserOrRedirect();
  if (!isDateKey(date)) throw new Error("Fecha inválida.");
  return readMapWindow(date, isAdminRole(user.role));
}
