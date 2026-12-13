import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/lib/db/prisma";
import { prepareApprovedArrivals } from "../src/lib/traveler/arrival-batch";

async function main() {
  const args = process.argv.slice(2);
  if (!args.every(arg => arg === "--preview" || arg === "--watch"))
    throw new Error("Uso: npm run resenas:llegadas -- [--preview] [--watch]");
  const watch = args.includes("--watch");
  do {
    try {
      console.log(JSON.stringify(await prepareApprovedArrivals(new Date(), args.includes("--preview"))));
    } catch (error) {
      if (!watch) throw error;
      console.error("No se pudo preparar la tanda. Se volverá a revisar en cinco minutos.");
    }
    if (watch) await sleep(5 * 60_000);
  } while (watch);
}
main().catch(() => {
  console.error("No se pudo revisar la tanda de llegadas. Verificá la conexión y los argumentos.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
