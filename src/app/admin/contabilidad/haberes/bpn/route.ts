import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export async function GET(request: Request) {
  await getCurrentAdminOrRedirect();
  const id = new URL(request.url).searchParams.get("id");
  const lote = id && await prisma.payrollBankBatch.findUnique({ where: { id }, select: { file: true, period: true, currency: true } });
  if (!lote) return new Response("No se encontró el lote.", { status: 404 });
  return new Response(new Uint8Array(lote.file), { headers: {
    "Content-Type": "application/vnd.ms-excel", "Cache-Control": "private, no-store",
    "Content-Disposition": 'attachment; filename="Haberes-BPN-' + lote.period + '-' + lote.currency + '-' + id + '.xls"'
  } });
}
