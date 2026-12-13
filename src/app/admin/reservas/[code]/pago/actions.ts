"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { airportPaymentDetailsSchema, registerAirportPayment, type AirportPaymentQuote } from "@/lib/booking/airport-payment";
import { BookingError } from "@/lib/booking/repository";
import { reservationNotice, volverACobros } from "../../notices";
import { errorState, type AdminFormState } from "../../../form-state";

export async function registerAirportPaymentAction(quote: AirportPaymentQuote[], cobros: string | undefined, _state: AdminFormState, form: FormData, listQuery?: string) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const details = airportPaymentDetailsSchema.safeParse({ reference: form.get("reference") });
  if (!details.success) return errorState("Revisá la referencia de la transferencia.");

  const file = form.get("receipt");
  const receipt = file instanceof File && file.size > 0 ? file : undefined;
  let codes: string[];
  try {
    codes = await registerAirportPayment(quote, details.data, receipt, actor);
  } catch (error) {
    return errorState(error instanceof BookingError ? error.message : "No pudimos registrar el pago. Intentalo nuevamente.");
  }

  for (const code of codes) {
    revalidatePath(`/admin/reservas/${code}`);
    revalidatePath(`/admin/reservas/${code}/pago`);
    revalidatePath(`/admin/reservas/${code}/editar`);
    revalidatePath(`/reservas/${code}`);
  }
  for (const path of ["/admin/reservas", "/admin/aeropuerto", "/admin/contabilidad", "/admin/clientes", "/admin/reportes", "/chofer", "/admin/aeropuerto/orden-de-servicio/ver"]) {
    revalidatePath(path);
  }
  revalidatePath("/orden/[token]", "page");
  if (typeof listQuery === "string") {
    redirect(reservationNotice("/admin/reservas", `Transferencia registrada para ${codes.length} reservas.`, listQuery.slice(0, 4096)));
  }
  const query = new URLSearchParams({ registrado: "1" });
  if (cobros && volverACobros(cobros)) query.set("cobros", cobros);
  redirect(`/admin/reservas/${codes[0]}/pago?${query}`);
}
