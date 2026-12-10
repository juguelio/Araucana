import { createHmac, timingSafeEqual } from "node:crypto";

function signature(tripId: string) {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("Falta configurar AUTH_JWT_SECRET.");
  return createHmac("sha256", secret).update("voucher-viaje-especial:v1:").update(tripId).digest("base64url");
}

export function specialTripVoucherPath(tripId: string) {
  return `/voucher/viaje-especial/${encodeURIComponent(tripId)}.${signature(tripId)}`;
}

export function tripIdFromVoucherToken(token: string) {
  const parts = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!parts) return null;
  const [, tripId, supplied] = parts;
  return timingSafeEqual(Buffer.from(signature(tripId)), Buffer.from(supplied)) ? tripId : null;
}
