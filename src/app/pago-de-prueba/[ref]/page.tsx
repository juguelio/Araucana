import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { pagoOnlineConfig } from "@/lib/payments/online-config";
import { codigoDelCobro, marcarPagoDePrueba, reconciliarCobro } from "@/lib/payments/online-checkout";
import { avisarReservasConfirmadas } from "@/lib/notifications/envios";
import { siteOrigin } from "@/lib/site-origin";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Un Payway falso, para probar el circuito completo en local (reserva → pago → aviso → confirmación →
 * email y WhatsApp) sin credenciales. Sólo existe con `ONLINE_PAYMENT_PROVIDER=PRUEBA`, que el deploy de
 * producción no acepta. No pide datos de tarjeta.
 */
export default async function PagoDePruebaPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  if (pagoOnlineConfig()?.proveedor !== "PRUEBA") notFound();
  const checkout = await prisma.onlineCheckout.findUnique({ where: { reference: ref } });
  if (!checkout || checkout.provider !== "PRUEBA") notFound();
  const total = new Intl.NumberFormat("es-AR", { style: "currency", currency: checkout.currency, maximumFractionDigits: 2 }).format(checkout.amountCents / 100);

  async function decidir(formData: FormData) {
    "use server";
    const estado = formData.get("estado") === "approved" ? "approved" : "rejected";
    await marcarPagoDePrueba(ref, estado);
    // Igual que Payway: primero el aviso al servidor, después la vuelta del pasajero.
    const resultado = await reconciliarCobro(ref, { pagoId: `prueba-${ref}` });
    const origen = pagoOnlineConfig()?.origenPublico ?? await siteOrigin();
    if (resultado.confirmadas.length) after(() => avisarReservasConfirmadas(resultado.confirmadas, origen));
    const code = await codigoDelCobro(ref);
    redirect(code ? `/reservas/${code}?pago=${estado === "approved" ? "volvio" : "cancelado"}` : "/reservar");
  }

  return (
    <main className="page-shell section" style={{ maxWidth: 520 }}>
      <section className="plain-card" style={{ display: "grid", gap: 14, padding: 28 }}>
        <p className="eyebrow">Pago de prueba · no es Payway</p>
        <h1 className="route-title" style={{ margin: 0 }}>Simular el pago</h1>
        <p className="muted" style={{ margin: 0 }}>Esta pantalla reemplaza a la de Payway mientras no hay credenciales. No se cobra nada.</p>
        <div className="summary-list">
          <div><span>Referencia</span><strong>{checkout.reference}</strong></div>
          <div><span>A pagar</span><strong>{total}</strong></div>
        </div>
        <form action={decidir} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="button" type="submit" name="estado" value="approved">Aprobar el pago</button>
          <button className="ghost-button" type="submit" name="estado" value="rejected">Rechazar el pago</button>
        </form>
      </section>
    </main>
  );
}
