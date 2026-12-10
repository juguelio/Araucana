import { NextResponse, type NextRequest } from "next/server";
import { isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken, getTokenFromRequest, sessionExpiresAt } from "@/lib/auth/service";
import { OFFLINE_ADMIN_COOKIE, offlineAdminCookieOptions } from "@/lib/admin-offline/session";
import { readOfflineSnapshot } from "@/lib/admin-offline/snapshot";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Origen inválido." }, { status: 403, headers });
  }
  const token = getTokenFromRequest(request);
  const user = await getAppUserFromToken(token);
  if (!user?.isActive || !isOfficeRole(user.role)) {
    const response = NextResponse.json({ error: "Iniciá sesión con tu cuenta de oficina." }, { status: 401, headers });
    response.cookies.set(OFFLINE_ADMIN_COOKIE, "", { ...offlineAdminCookieOptions(), maxAge: 0 });
    return response;
  }
  const expiresAt = new Date(Math.min(Date.now() + 8 * 86400_000, sessionExpiresAt(token)?.getTime() ?? Date.now()));
  const response = NextResponse.json(await readOfflineSnapshot(user, expiresAt), { headers });
  response.cookies.set(OFFLINE_ADMIN_COOKIE, user.id, { ...offlineAdminCookieOptions(), expires: expiresAt });
  return response;
}
