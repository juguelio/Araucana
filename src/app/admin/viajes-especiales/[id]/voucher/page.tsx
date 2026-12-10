import { redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { specialTripVoucherPath } from "@/lib/special-trips/voucher-link";

export default async function AdminSpecialTripVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await getCurrentReservationsUserOrRedirect();
  const { id } = await params;
  redirect(specialTripVoucherPath(id));
}
