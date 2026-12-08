import { NextResponse } from "next/server";
import { widgetAuthorizationPath } from "@/lib/agency-trips/widget-link";
import {
  createGoogleAuthorizationRequest,
  googleRequestBaseUrl,
  getGoogleStateCookieName,
  makeGoogleState
} from "@/lib/auth/google";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { state, nonce } = makeGoogleState();
    const result = await createGoogleAuthorizationRequest(request, state, nonce);
    if (!result.redirect) throw result.error ?? new Error("No se pudo abrir el acceso de Google.");

    const response = NextResponse.redirect(result.redirect, 302);
    const widget = new URL(request.url).searchParams.get("widget");
    response.cookies.set(getGoogleStateCookieName(), [state, nonce, ...(widgetAuthorizationPath(widget) ? [widget] : [])].join("."), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 300
    });
    return response;
  } catch {
    return NextResponse.redirect(new URL("/login?error=google", googleRequestBaseUrl(request)), 302);
  }
}
