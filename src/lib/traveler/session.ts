import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import type { GoogleIdentity } from "@/lib/auth/google";

const cookieName = "araucana_viajero";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startTravelerSession(identity: GoogleIdentity, response: NextResponse) {
  const { sub: googleSub, name, email, hostedEmail } = identity;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 30 * 86400000);
  await prisma.$transaction(async (tx) => {
    await tx.travelerAccount.upsert({
      where: { googleSub },
      create: { googleSub, email, name, hostedEmail },
      update: { email, name, hostedEmail }
    });
    await tx.travelerAccount.updateMany({
      where: { googleSub, ...(hostedEmail && { offersEmail: { not: email } }) },
      data: { offersEmail: null, offersSince: null }
    });
    await tx.travelerSession.deleteMany({
      where: { googleSub, OR: [{ email: { not: email } }, { expiresAt: { lte: new Date() } }] }
    });
    await tx.travelerSession.create({ data: { tokenHash: hash(token), googleSub, email, expiresAt } });
  });
  response.cookies.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt
  });
}

export const currentTraveler = cache(async function currentTraveler() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const session = await prisma.travelerSession.findUnique({
    where: { tokenHash: hash(token) },
    include: { account: true }
  });
  return session && session.expiresAt > new Date() && session.email === session.account.email
    ? session.account
    : null;
});

export async function closeTravelerSession() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (!token) return;
  await prisma.travelerSession.deleteMany({ where: { tokenHash: hash(token) } });
  jar.delete(cookieName);
}
