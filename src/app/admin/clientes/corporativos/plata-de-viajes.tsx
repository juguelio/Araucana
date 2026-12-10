import { Cifras } from "@/components/modulo/modulo";
import { plataPorMoneda } from "@/lib/clients/clientes-corporativos";
import { prisma } from "@/lib/db/prisma";
import { viajesDelCliente } from "./datos";
import { plata } from "./formato";
import "./corporativos.css";

export async function PlataDeViajes({ nombre }: { nombre: string }) {
  const [viajes, reservas, excursiones] = await Promise.all([
    viajesDelCliente(nombre),
    prisma.reservation.groupBy({ by: ["currency"], where: { referredBy: nombre, status: "CONFIRMED" }, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.excursionBooking.groupBy({ by: ["currency"], where: { referredBy: nombre, status: "CONFIRMED" }, _count: { _all: true }, _sum: { totalCents: true } })
  ]);

  if (!viajes.length && !reservas.length && !excursiones.length) {
    return (
      <section className="plain-card admin-section cc-seccion" id="viajes-especiales" aria-labelledby="cc-viajes-vacio">
        <header>
          <h2 id="cc-viajes-vacio">Viajes especiales</h2>
          <p className="muted">Este cliente todavía no tiene viajes especiales ni reservas derivadas.</p>
        </header>
      </section>
    );
  }

  const historico = plataPorMoneda(viajes);
  return (
    <>
      {historico.map((t) => {
        const cobrado = { rotulo: "Cobrado histórico", valor: plata(t.cobrado, t.moneda) };
        const cifras = !t.viajes && t.cobrado ? [cobrado] : [
          { rotulo: `Acordado histórico · ${t.moneda}`, valor: plata(t.facturado, t.moneda) }, cobrado,
          { rotulo: t.saldo < 0 ? "A favor histórico" : "Pendiente histórico", valor: plata(Math.abs(t.saldo), t.moneda) }
        ];
        return <div className="cc-cifras" key={t.moneda}><Cifras etiqueta={`Histórico en ${t.moneda}`} cifras={cifras} /></div>;
      })}
      {reservas.length || excursiones.length ? (
        <section className="plain-card admin-section cc-seccion" aria-labelledby="cc-derivo">
          <header>
            <h2 id="cc-derivo">Lo que derivó</h2>
            <p className="muted">Reservas y excursiones confirmadas que entraron «derivadas por» este cliente, de todos los años.</p>
          </header>
          <ul className="cc-derivo">
            {[["reservas de traslado", reservas], ["excursiones", excursiones]].map(([rotulo, grupos]) => {
              const lista = (grupos ?? []) as Array<{ currency: string; _count: { _all: number }; _sum: { totalCents: number | null } }>;
              if (!lista.length) return null;
              const cantidad = lista.reduce((t, g) => t + g._count._all, 0);
              return <li key={String(rotulo)}><strong>{cantidad}</strong> {String(rotulo)} · {lista.map((g) => plata(g._sum.totalCents ?? 0, g.currency)).join(" + ")}</li>;
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}

