import { prisma } from "@/lib/db/prisma";
import { formatDateTime } from "@/app/reservas/[code]/presentation";
import { reenviarAvisosAction } from "../actions";

const canales: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp" };
const estados: Record<string, { texto: string; tono: string }> = {
  SENT: { texto: "Enviado", tono: "ok" }, FAILED: { texto: "Falló", tono: "grave" },
  SKIPPED: { texto: "No se mandó", tono: "normal" }, SENDING: { texto: "Mandando…", tono: "atencion" }
};
const cobros: Record<string, { texto: string; tono: string }> = {
  CREATED: { texto: "Link de pago abierto", tono: "atencion" }, APPROVED: { texto: "Acreditado", tono: "ok" },
  REVIEW: { texto: "Pagado, para revisar", tono: "grave" }, FAILED: { texto: "No se pudo abrir el link", tono: "normal" },
  REJECTED: { texto: "Rechazado", tono: "normal" }
};

/**
 * En la ficha de la reserva, debajo del pago: el último cobro online (Payway) y los avisos al pasajero.
 * «Para revisar» = Payway cobró pero algo no coincidía (importe, referencia, reserva ya cancelada): la
 * reserva no se confirmó sola y lo resuelve la oficina.
 */
export async function AvisosDeLaReserva({ reservationId, code, confirmada }: { reservationId: string; code: string; confirmada: boolean }) {
  const [avisos, cobro] = await Promise.all([
    prisma.notificationDelivery.findMany({ where: { reservationId }, orderBy: { createdAt: "asc" } }),
    prisma.onlineCheckout.findFirst({ where: { reservationIds: { has: reservationId } }, orderBy: { createdAt: "desc" } })
  ]);
  if (!avisos.length && !cobro && !confirmada) return null;
  const reenviable = confirmada && avisos.some((aviso) => aviso.status !== "SENT");
  return <div className="ficha-avisos">
    {cobro ? <div className="ficha-aviso-fila">
      <strong>Pago online</strong>
      <span className="pill pill-estado" data-tono={cobros[cobro.status]?.tono ?? "normal"}>{cobros[cobro.status]?.texto ?? cobro.status}</span>
      <small className="muted">{cobro.provider === "PRUEBA" ? "Payway de prueba" : "Payway"} · ref. {cobro.reference}
        {cobro.providerPaymentId ? ` · operación ${cobro.providerPaymentId}` : ""}{cobro.approvedAt ? ` · ${formatDateTime(cobro.approvedAt)}` : ""}
        {cobro.status === "CREATED" && cobro.lastProviderStatus === "rejected" ? " · el último intento fue rechazado" : ""}</small>
      {cobro.status === "REVIEW" ? <p className="ficha-aviso-alerta">Payway cobró, pero la reserva no se confirmó sola porque algo no coincidía. El motivo está en el historial: confirmala a mano o devolvé el pago.</p> : null}
    </div> : null}
    {avisos.map((aviso) => <div className="ficha-aviso-fila" key={aviso.id}>
      <strong>{canales[aviso.channel] ?? aviso.channel}</strong>
      <span className="pill pill-estado" data-tono={estados[aviso.status]?.tono ?? "normal"}>{estados[aviso.status]?.texto ?? aviso.status}</span>
      <small className="muted">{[aviso.recipient, formatDateTime(aviso.updatedAt), aviso.attempts > 1 ? `${aviso.attempts} intentos` : null, aviso.error].filter(Boolean).join(" · ")}</small>
    </div>)}
    {confirmada && !avisos.length ? <p className="muted ficha-aviso-fila">Todavía no se mandó el aviso de reserva confirmada.</p> : null}
    {reenviable || (confirmada && !avisos.length) ? <form action={reenviarAvisosAction}>
      <input type="hidden" name="code" value={code} />
      <button className="ghost-button" type="submit">{avisos.length ? "Reenviar los avisos que faltan" : "Mandar email y WhatsApp"}</button>
    </form> : null}
  </div>;
}
