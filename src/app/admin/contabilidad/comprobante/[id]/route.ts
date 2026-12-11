import { AuthorizationError, requireAuthenticatedUser } from "@/lib/auth/service";
import { isAccountingRole } from "@/lib/auth/roles";
import { leerComprobante } from "@/lib/accounting/attachments";

type Contexto = { params: Promise<{ id: string }> };

function contentDisposition(fileName: string) {
  const seguro = fileName.replace(/["\\\r\n]/g, "_");
  return `inline; filename="${seguro.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(seguro).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16))}`;
}

/**
 * Sirve el comprobante por su id, para Contabilidad. Secretaría puede abrir los archivos de cobros de viajes.
 */
export async function GET(request: Request, contexto: Contexto) {
  let soloCobros: boolean;
  try {
    const user = await requireAuthenticatedUser(request);
    soloCobros = user.role === "SECRETARY";
    if (!soloCobros && !isAccountingRole(user.role)) throw new AuthorizationError();
  } catch (error) {
    if (error instanceof AuthorizationError) return new Response("No autorizado", { status: 401 });
    throw error;
  }

  const { id } = await contexto.params;
  const archivo = await leerComprobante(id, soloCobros ? "TRIP_PAYMENT" : undefined).catch(() => null);
  if (!archivo) return new Response("Comprobante no encontrado", { status: 404 });

  return new Response(archivo.bytes, {
    headers: {
      "Content-Type": archivo.contentType,
      "Content-Disposition": contentDisposition(archivo.fileName),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
