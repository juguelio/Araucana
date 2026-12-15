import { publicGroupFields } from "@/lib/special-trips/group";
import { notFound } from "next/navigation";
import { PrintButton } from "@/app/reservas/[code]/voucher/print-button";
import { CompartirDocumento } from "@/components/compartir-comprobante";
import { VoucherDocument } from "@/components/voucher-document";
import { whatsappDigitos } from "@/lib/airport/route-order";
import { absoluteUrl } from "@/lib/booking/voucher";
import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { buildSpecialTripVoucher } from "@/lib/special-trips/voucher";
import { specialTripVoucherPath, tripIdFromVoucherToken } from "@/lib/special-trips/voucher-link";

export const metadata = {
  title: "Voucher de viaje especial",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
  alternates: null
};

export const dynamic = "force-dynamic";

export default async function SpecialTripVoucherPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = tripIdFromVoucherToken(token);
  if (!id) notFound();
  const trip = await prisma.specialTrip.findUnique({
    where: { id },
    select: {
      voucherLinks: { select: publicGroupFields },
      client: true, contact: true, contactName: true, contactPhone: true, passengers: true,
      serviceDate: true, endDate: true, startMinutes: true, status: true, notes: true, legs: true,
      destinationSearch: true, totalCents: true, currency: true, payments: true, billingMode: true
    }
  });
  if (!trip) notFound();

  const voucher = buildSpecialTripVoucher(trip, new Date(), trip.voucherLinks);
  const url = absoluteUrl(specialTripVoucherPath(id), await siteOrigin());
  const phone = whatsappDigitos(trip.contactPhone || trip.contact || "");
  const message = `Hola${trip.contactName ? ` ${trip.contactName}` : ""}, te enviamos el voucher de tu viaje especial con La Araucana Viajes.\n\n${url}\n\nPodés mostrarlo desde el celular o imprimirlo.`;

  return (
    <main className="page-shell section voucher-pagina">
      <div className="voucher-acciones no-print">
        <CompartirDocumento url={url} phone={phone} message={message} />
        <PrintButton label="Imprimir" />
      </div>
      <VoucherDocument
        eyebrow="Viajes especiales"
        warning={trip.status === "CANCELLED" ? "Este viaje fue cancelado. El voucher no es válido para viajar." : undefined}
        {...voucher}
      />
    </main>
  );
}
