import "server-only";
import type { Prisma } from "@prisma/client";
import { prefix, type Reference } from "./model";
import { openReference, openRecord } from "./envelope";
import { keyWork, seed, type Working } from "./working";
type Client = Pick<Prisma.TransactionClient, "appSetting">;
export async function readWorking(
  db: Client,
  month: string,
  known?: Reference,
) {
  const base =
    known ??
    openReference(
      month,
      (
        await db.appSetting.findUniqueOrThrow({
          where: { key: prefix + month },
        })
      ).value,
    );
  const saved = await db.appSetting.findUnique({
    where: { key: keyWork(month) },
  });
  const working = saved
    ? openRecord<Working>(keyWork(month), saved.value)
    : seed(base);
  if (
    working.hashes.join(":") !==
    [base.novedades.hash, base.distribucion.hash, base.bpn.hash].join(":")
  )
    throw Error("La fuente no coincide.");
  return { working, base, saved };
}
