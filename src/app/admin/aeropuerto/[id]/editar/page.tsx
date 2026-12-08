import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { FlightEditFields } from "../../flight-edit-fields";
import { reliableEstimate } from "@/lib/airport/data-quality";
import { fechaLocal } from "@/lib/airport/projection";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { localInput } from "@/lib/special-trips/data";
import { deleteFlightAction, updateFlightAction } from "../../actions";
import { ConfirmVehicleButton } from "../../../naves/[id]/confirm-vehicle-button";

export default async function EditAirportFlightPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; origen?: string }>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const [{ id }, { notice, origen }] = await Promise.all([params, searchParams]);
  const flight = await prisma.flight.findUnique({ where: { id }, include: { _count: { select: { reservations: true } } } });
  if (!flight) notFound();

  const estimada = reliableEstimate(flight);
  const calendar = origen === "calendario";
  const back = calendar ? `/admin/aeropuerto/rutas?mes=${fechaLocal(flight.scheduledAt).slice(0, 7)}#partida-${id}` : `/admin/aeropuerto?date=${fechaLocal(flight.scheduledAt)}#vuelo-${id}`;
  return (
    <AdminShell title="Editar vuelo" eyebrow={flight.number} role={user.role} notice={notice}
      action={<Link className="ghost-button" href={back}>{calendar ? "Volver al calendario" : "Volver a vuelos"}</Link>}>
      <section className="plain-card admin-section">
        <h2>{flight.number}</h2>
        {estimada && <p>Horario estimado actual {localInput(estimada).replace("T", " ")}.</p>}
        <p>Programado para {localInput(flight.scheduledAt).replace("T", " ")}.</p>
        <form key={flight.updatedAt.toISOString()} className="admin-form-grid" action={updateFlightAction}>
          {calendar && <input type="hidden" name="origen" value="calendario" />}
          <FlightEditFields flight={flight} />
          <div className="form-actions"><button className="button" type="submit">Guardar cambios</button></div>
        </form>
      </section>

      {/* «Borrar vuelo» vivía en el menú «Gestionar vuelo» del tablero; ahora está acá, como en las naves. */}
      <section className="plain-card admin-section" aria-labelledby="borrar-vuelo">
        <h2 id="borrar-vuelo">Borrar vuelo</h2>
        {flight._count.reservations > 0 ? (
          <p className="muted">
            Tiene {flight._count.reservations} {flight._count.reservations === 1 ? "reserva" : "reservas"}: pasalas a otro vuelo antes de
            borrarlo, para que nadie quede sin traslado.
          </p>
        ) : (
          <form action={deleteFlightAction}>
            <input type="hidden" name="id" value={id} />
            <ConfirmVehicleButton className="ghost-button" label="Borrar vuelo" pregunta={`¿Borrar el vuelo ${flight.number}? No se puede deshacer.`} />
          </form>
        )}
      </section>
    </AdminShell>
  );
}
