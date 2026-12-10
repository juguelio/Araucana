export const OFFLINE_ADMIN_PATH = "/admin/operacion-local";
export const OFFLINE_ADMIN_SCOPE = "/admin";
export const OFFLINE_ADMIN_COOKIE = "araucana_office_queue";

export function offlineAdminCookieOptions() {
  return { path: OFFLINE_ADMIN_SCOPE, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
}
