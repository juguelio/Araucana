import { redirect } from "next/navigation";
import { getAppUserFromToken } from "@/lib/auth/service";

export async function getActiveEmployeeAccount() {
  const user = await getAppUserFromToken();
  if (!user) redirect("/login");
  if (!user.isActive) redirect("/acceso-pendiente");
  return user;
}
