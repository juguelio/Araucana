import { surveyHistoryPath, validInvitation } from "@/lib/traveler/survey-link";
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
  const invite = acceso === "historial" ? validInvitation(new URL(request.url).searchParams.get("invitacion")) : null;
  const viajero = acceso === "pasajero";
  try {
    const { state: randomState, nonce } = makeGoogleState();
    const state = (acceso === "historial" ? "historial-" : viajero ? "viaje-" : acceso === "cuenta" ? "cuenta-" : "") + randomState + (invite ? "~" + invite : "");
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
    if (acceso === "historial") return NextResponse.redirect(new URL(surveyHistoryPath(invite) + "&error=google", googleRequestBaseUrl(request)), 302);
    return NextResponse.redirect(new URL(viajero ? "/mis-viajes?error=google" : "/login?error=google", googleRequestBaseUrl(request)), 302);
  }
}
