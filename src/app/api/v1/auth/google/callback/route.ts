import { surveyHistoryPath } from "@/lib/traveler/survey-link";
import { NextResponse } from "next/server";
import { startTravelerSession } from "@/lib/traveler/session";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth/cookie";
import {
  exchangeGoogleIdentity,
  findOrCreateGoogleUser,
  findExistingGoogleUser,
  getGoogleStateCookieName,
  googleRequestBaseUrl,
  isGoogleLoginStateValid
} from "@/lib/auth/google";
import { createSessionForUser, deleteSessionByToken, getTokenFromRequest } from "@/lib/auth/service";
import { getDefaultPathForRole, toPublicRole } from "@/lib/auth/roles";
import { recordAuditBestEffort, requestOrigin } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";

function redirectToLogin(request: Request) {
  const state = new URL(request.url).searchParams.get("state") ?? "";
  if (state.startsWith("historial-")) return NextResponse.redirect(new URL(surveyHistoryPath(state.split("~")[1]) + "&error=google", googleRequestBaseUrl(request)), 302);
  return NextResponse.redirect(new URL(state.startsWith("viaje-") ? "/mis-viajes?error=google" : "/login?error=google", googleRequestBaseUrl(request)), 302);
}

function getSafeErrorName(error: unknown) {
  if (!(error instanceof Error) || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)) return "UnknownError";
  return error.name;
}

function getSafeErrorCode(error: unknown) {
  if (!(error instanceof Error)) return "unknown_error";
  const knownMessages: Record<string, string> = {
    "La identidad de Google no es válida.": "invalid_google_identity",
    "Google no confirmó el email de esta cuenta.": "google_email_not_verified",
    "Google no pudo confirmar el perfil de esta cuenta.": "google_profile_fetch_failed",
    "Este email ya está vinculado a otra cuenta de Google.": "google_account_conflict",
    "No pudimos validar la cuenta de Google.": "passport_rejected_identity"
  };
  const knownCode = knownMessages[error.message];
  if (knownCode) return knownCode;
  if (/^ID token /.test(error.message)) return "invalid_google_id_token";
  if (error.name === "TokenError") return "google_token_rejected";
  if (error.name === "InternalOAuthError") return "google_provider_exchange_failed";
  if (error.name.startsWith("Prisma")) return "database_error";
  return "unclassified_error";
}

export async function GET(request: Request) {
  let stage = "state_validation";
  try {
    if (!isGoogleLoginStateValid(request)) {
      console.warn("[auth/google] callback rejected", { stage });
      return redirectToLogin(request);
    }

    stage = "identity_exchange";
    const identity = await exchangeGoogleIdentity(request);
    const state = new URL(request.url).searchParams.get("state") ?? "";
    const history = state.startsWith("historial-");
    const user = history || state.startsWith("viaje-") ? null : state.startsWith("cuenta-")
      ? await findExistingGoogleUser(identity)
      : await findOrCreateGoogleUser(identity);
    if (!user) {
      const response = NextResponse.redirect(new URL(history ? surveyHistoryPath(state.split("~")[1]) : "/mis-viajes", googleRequestBaseUrl(request)), 302);
      if (state.startsWith("cuenta-")) {
        await deleteSessionByToken(getTokenFromRequest(request));
        clearSessionCookie(response);
      }
      await startTravelerSession(identity, response);
      response.cookies.delete(getGoogleStateCookieName());
      return response;
    }

    stage = "session_creation";
    const session = await createSessionForUser(user);
    await recordAuditBestEffort(prisma, {
      actor: session.user,
      action: "LOGIN",
      entity: "SESSION",
      entityId: user.id,
      entityLabel: user.email,
      summary: user.isActive ? "Inicio de sesión con Google." : "Inicio de sesión con Google (cuenta pendiente de aprobación).",
      ...requestOrigin(request)
    });
    const destination = state.startsWith("cuenta-") && user.role === "USER" ? "/mis-viajes"
      : user.isActive ? getDefaultPathForRole(toPublicRole(user.role)) : "/acceso-pendiente";
    const response = NextResponse.redirect(new URL(destination, googleRequestBaseUrl(request)), 302);
    if (state.startsWith("cuenta-")) await startTravelerSession(identity, response);
    setSessionCookie(response, session);
    response.cookies.set(getGoogleStateCookieName(), "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0
    });
    return response;
  } catch (error) {
    console.error("[auth/google] callback failed", {
      stage,
      errorName: getSafeErrorName(error),
      errorCode: getSafeErrorCode(error)
    });
    // Google no nos dice qué cuenta se intentó cuando falla: queda la etapa y el motivo.
    await recordAuditBestEffort(prisma, {
      actor: { role: "GUEST" },
      action: "LOGIN_FAILED",
      entity: "SESSION",
      summary: `Inicio de sesión con Google fallido (${stage}: ${getSafeErrorCode(error)}).`,
      ...requestOrigin(request)
    });
    const response = redirectToLogin(request);
    response.cookies.set(getGoogleStateCookieName(), "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0
    });
    return response;
  }
}
