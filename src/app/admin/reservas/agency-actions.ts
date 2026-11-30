"use server";

import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export async function listReferralAgencies() {
  await getCurrentReservationsUserOrRedirect();
  const rows = await prisma.referralAgency.findMany({ select: { name: true }, orderBy: { nameKey: "asc" } });
  return rows.map(row => row.name);
}

export async function createReferralAgency(input: string) {
  await getCurrentReservationsUserOrRedirect();
  const name = typeof input === "string" ? input.trim() : "";
  if (!name || name.length > 120) throw new Error("Ingresá un nombre de hasta 120 caracteres.");
  const [agency] = await prisma.$queryRaw<{name: string}[]>`
    INSERT INTO "ReferralAgency" ("name", "nameKey") VALUES (${name}, lower(${name}))
    ON CONFLICT ("nameKey") DO UPDATE SET "nameKey" = EXCLUDED."nameKey"
    RETURNING "name"
  `;
  return agency.name;
}
