import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { referenceSchema } from "@/lib/agency-trips/contract";
import { AgencyWidget } from "./widget";
import styles from "./widget.module.css";

export default async function WidgetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ referencia?: string }> }) {
  const [{ id }, { referencia }] = await Promise.all([params, searchParams]);
  const agency = await prisma.agencyIntegration.findFirst({ where: { id, tokenHash: { not: null } }, select: { agencyName: true } });
  if (!agency) notFound();
  return <main className={styles.panel}>
    <header><p className="eyebrow">La Araucana · {agency.agencyName}</p><h1>Viajes especiales</h1></header>
    <AgencyWidget key={id} id={id} initialReference={referenceSchema.safeParse(referencia).data ?? ""} />
  </main>;
}
