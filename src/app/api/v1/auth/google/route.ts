import { NextResponse } from "next/server";
import {
  createGoogleAuthorizationRequest,
  googleRequestBaseUrl,
  getGoogleStateCookieName,
  makeGoogleState
} from "@/lib/auth/google";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const acceso = new URL(request.url).searchParams.get("acceso");
  const viajero = acceso === "pasajero";
  try {
    const { state: randomState, nonce } = makeGoogleState();
    const state = (acceso === "historial" ? "historial-" : viajero ? "viaje-" : acceso === "cuenta" ? "cuenta-" : "") + randomState;
    const result = await createGoogleAuthorizationRequest(request, state, nonce);
    if (!result.redirect) throw result.error ?? new Error("No se pudo abrir el acceso de Google.");

    const response = NextResponse.redirect(result.redirect, 302);
    response.cookies.set(getGoogleStateCookieName(), `${state}.${nonce}`, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 300
    });
    return response;
  } catch {
    if (acceso === "historial") return NextResponse.redirect(new URL("/mis-viajes?vista=historial&error=google", googleRequestBaseUrl(request)), 302);
    return NextResponse.redirect(new URL(viajero ? "/mis-viajes?error=google" : "/login?error=google", googleRequestBaseUrl(request)), 302);
  }
}
