import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { periodoValido } from "@/lib/accounting/haberes";
import { readWorking } from "@/lib/accounting/referencias/working-store";
import { payrollPdf } from "@/lib/accounting/referencias/working-pdf";
import { keyWork, summary } from "@/lib/accounting/referencias/working";
import { prefix } from "@/lib/accounting/referencias/model";
import { recordAudit } from "@/lib/audit/record";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const actor = await getCurrentAdminOrRedirect();
  const q = new URL(request.url).searchParams,
    month = q.get("month") ?? "",
    headers = { "Cache-Control": "private, no-store" };
  if (
    !periodoValido(month) ||
    !(await prisma.appSetting.count({ where: { key: prefix + month } }))
  )
    return new Response("Mes no disponible.", { status: 404, headers });
  const { working } = await readWorking(prisma, month);
  const control = summary(working);
  if (String(working.revision) !== q.get("rev") || !control.rows.length)
    return new Response(
      "Recargá la planilla y revisá los importes BPN pendientes.",
      { status: 409, headers },
    );
  let bytes;
  try {
    bytes = await payrollPdf(month, working);
  } catch {
    return new Response(
      "No se pudo representar la nómina. Revisá los caracteres de los nombres.",
      { status: 422, headers },
    );
  }
  await recordAudit(prisma, {
    actor,
    entity: "EMPLOYEE",
    entityId: keyWork(month),
    action: "EXPORT",
    summary: `Nómina PDF ${month} · revisión ${working.revision}`,
  });
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Nomina-BPN-${month}-r${working.revision}.pdf"`,
    },
  });
}
