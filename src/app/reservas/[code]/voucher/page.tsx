import Link from "next/link";
import { notFound } from "next/navigation";
import { VoucherDocument } from "@/components/voucher-document";
import { AuthorizationError } from "@/lib/auth/service";
import { requireReservationAccess } from "@/lib/booking/access";
import { formatShortCode } from "@/lib/booking/codes";
import { getReservationByCode } from "@/lib/booking/repository";
import { buildVoucher, estadoDelVoucher, importeDelVoucher } from "@/lib/booking/voucher";
import { CompartirComprobante } from "../compartir-comprobante";
import { PrintButton } from "./print-button";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export const dynamic = "force-dynamic";

type VoucherPageProps = {
  params: Promise<{ code: string }>;
};

/**
 * Voucher del pasajero (#166): el comprobante para presentar, imprimir o mandar por WhatsApp. Se abre
 * con el mismo enlace privado que la reserva —el `code` es la capability— y con el código corto sólo
 * con sesión del panel, igual que `/reservas/[code]`.
 */
export default async function VoucherPage({ params }: VoucherPageProps) {
  const { code } = await params;
  const normalized = code.toUpperCase();

  try {
    await requireReservationAccess(normalized);
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    return (
      <main className="page-shell section">
        <h1>Voucher privado</h1>
        <p>El voucher se abre con el enlace privado que envía La Araucana. Si lo necesitás, escribinos con tu código de reserva.</p>
        <a href="/soporte">Contactar al equipo</a>
      </main>
    );
  }

  const reservation = await getReservationByCode(normalized);
  if (!reservation) notFound();

  const voucher = buildVoucher(reservation);
  const emitido = new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Argentina/Salta"
  }).format(voucher.issuedAt);
  const shortCode = formatShortCode(voucher.shortCode);
  const partner = voucher.partnerShortCode ? formatShortCode(voucher.partnerShortCode) : null;

  return (
    <main className="page-shell section voucher-pagina">
      <div className="voucher-acciones no-print">
        <CompartirComprobante reservation={reservation} kind="voucher" />
        <PrintButton label="Imprimir" />
        <Link className="ghost-button" href={`/reservas/${voucher.code}`}>Volver a la reserva</Link>
      </div>
      <VoucherDocument
        code={shortCode}
        roundTrip={partner ? `Ida y vuelta · otro tramo ${partner}` : undefined}
        warning={voucher.status === "CANCELLED" ? "Esta reserva fue cancelada. El voucher no es válido para viajar." : undefined}
        details={[
          { label: "Pasajero", value: voucher.passengerName },
          { label: "Celular", value: voucher.passengerPhone },
          { label: "Documento", value: voucher.document },
          { label: "Lugares", value: `${voucher.passengerCount} ${voucher.passengerCount === 1 ? "pasajero" : "pasajeros"}` },
          ...(voucher.referredBy ? [{ label: "Derivado por", value: voucher.referredBy }] : []),
          { label: "Emitido", value: emitido },
          { label: "Estado", value: estadoDelVoucher(voucher.status) }
        ]}
        dateLabel={reservation.bookingMode === "AIRPORT" ? "Fecha del vuelo" : "Fecha"}
        rows={voucher.rows}
        values={voucher.noCharge ? "Sin cargo · tarifa por discapacidad" : [
          { label: "Valor total", value: voucher.balances.map(b => importeDelVoucher(b.totalCents, b.currency)).join(" · ") },
          { label: "Pago registrado", value: voucher.received.length
            ? voucher.received.map(p => importeDelVoucher(p.amountCents, p.currency)).join(" · ")
            : importeDelVoucher(0, voucher.currency) },
          { label: "Saldo", value: voucher.balances.map(b => importeDelVoucher(b.totalCents - b.paidCents, b.currency)).join(" · "), highlight: true }
        ]}
        reference={`Voucher ${shortCode}${partner ? ` y ${partner} (ida y vuelta)` : ""} · Reserva ${voucher.code}`}
      />
    </main>
  );
}
