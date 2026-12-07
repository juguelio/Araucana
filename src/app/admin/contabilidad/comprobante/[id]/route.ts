import { AuthorizationError, requireAccountingUser } from "@/lib/auth/service";
import { leerComprobante } from "@/lib/accounting/attachments";

type Contexto = { params: Promise<{ id: string }> };

function contentDisposition(fileName: string) {
  const seguro = fileName.replace(/["\\\r\n]/g, "_");
  return `inline; filename="${seguro}"`;
}

/**
 * Sirve el comprobante por su id, con control de acceso de Contabilidad (admin y contador de sólo
 * lectura). Nunca se expone la URL del blob: son facturas con datos del cliente.
 */
export async function GET(request: Request, contexto: Contexto) {
  try {
    await requireAccountingUser(request);
  } catch (error) {
    if (error instanceof AuthorizationError) return new Response("No autorizado", { status: 401 });
    throw error;
  }

  const { id } = await contexto.params;
  const archivo = await leerComprobante(id).catch(() => null);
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
