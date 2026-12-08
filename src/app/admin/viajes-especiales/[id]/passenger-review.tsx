import type { AgencyPassengerChange } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ApiError } from "@/lib/api/responses";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { reviewAgencyChange } from "@/lib/agency-trips/repository";
import { argentina } from "@/lib/special-trips/data";

const format = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: argentina });
const labels = { PENDING: "Pendiente", SUPERSEDED: "Sustituido", APPLIED: "Aplicado", REJECTED: "Rechazado" };

async function resolve(tripId: string, changeId: string, form: FormData) {
  "use server";
  const user = await getCurrentAdminOrRedirect();
  const decision = form.get("decision");
  if (decision !== "APPLIED" && decision !== "REJECTED") return;
  let message = decision === "APPLIED" ? "Pedido de pasajeros aplicado." : "Pedido de pasajeros rechazado.";
  try {
    await reviewAgencyChange(tripId, changeId, decision, user.email);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    message = error.message;
  }
  const path = `/admin/viajes-especiales/${tripId}`;
  revalidatePath(path);
  revalidatePath("/admin/viajes-especiales");
  redirect(`${path}?aviso=${encodeURIComponent(message)}#pasajeros-agencia`);
}

export function PassengerReview({ tripId, reference, agency, passengers, changes, canReview }: {
  tripId: string; reference: string; agency: string; passengers: number | null; changes: AgencyPassengerChange[]; canReview: boolean;
}) {
  const pending = changes.find(row => row.status === "PENDING");
  const history = changes.filter(row => row.status !== "PENDING");
  return <section className="plain-card admin-section" id="pasajeros-agencia" aria-label="Pasajeros de la agencia">
    <h2>Pasajeros de la agencia</h2>
    <p>{agency} · Referencia <strong>{reference}</strong></p>
    <p>Pasajeros vigentes <strong>{passengers ?? "Sin informar"}</strong></p>
    {pending ? <>
      <p>Pedido pendiente de <strong>{pending.passengers} pasajeros</strong> · {format.format(pending.createdAt)}</p>
      {canReview && <form action={resolve.bind(null, tripId, pending.id)} className="form-actions">
        <button className="button" name="decision" value="APPLIED">Aplicar {pending.passengers} pasajeros</button>
        <button className="ghost-button" name="decision" value="REJECTED">Rechazar pedido</button>
      </form>}
    </> : <p className="muted">Sin pedidos pendientes.</p>}
    {history.length > 0 && <details><summary>Historial de pasajeros ({history.length})</summary>
      <ul>{history.map(row => <li key={row.id}>
        {row.passengers} pasajeros · {labels[row.status]} · {format.format(row.resolvedAt ?? row.createdAt)}
        {row.resolvedBy && ` · ${row.resolvedBy}`} <small>({row.id})</small>
      </li>)}</ul>
    </details>}
  </section>;
}
