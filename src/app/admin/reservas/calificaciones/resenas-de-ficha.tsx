import { cantidadEspecialesRealizados } from "../../clientes/corporativos/datos";
import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { reviewWhere, summaryFields, customerTravelHistory, type ReviewScope } from "@/lib/traveler/review-scope";
import { reviewFields } from "@/lib/traveler/reviews";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import "./posviaje.css";

const aspects = { driver: true, punctuality: true, vehicle: true, cleanliness: true, valueForMoney: true } as const;
const score = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });

export async function ResenasDeFicha({ scope, verEncuestas = true }: { scope: ReviewScope; verEncuestas?: boolean }) {
  const where = await reviewWhere(scope);
  const customer = scope.kind === "pasajero" || scope.kind === "agencia";
  const [stats, latest, history, specials] = await Promise.all([
    prisma.tripReview.aggregate({ where, _count: { _all: true, ...aspects }, _sum: aspects, _avg: aspects }),
    prisma.tripReview.findFirst({ where, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { comment: true, updatedAt: true, ...aspects } }),
    customer ? customerTravelHistory(scope) : null,
    scope.kind === "agencia" ? cantidadEspecialesRealizados(scope.id) : 0
  ]);
  const fields = summaryFields(scope.kind);
  const count = stats._count._all;
  const answers = fields.reduce((sum, { key }) => sum + stats._count[key], history?.legacyCount ?? 0);
  const points = fields.reduce((sum, { key }) => sum + (stats._sum[key] ?? 0), history?.legacyPoints ?? 0);
  return <section id="resenas" className="sv-card admin-section" aria-label="Reseñas y satisfacción">
    <div className="sv-heading"><h2>Reseñas y satisfacción</h2>
      {verEncuestas && count > 0 && <Link className="table-link" href={"/admin/reservas/calificaciones?" + new URLSearchParams({ tipo: scope.kind, ficha: scope.id })}>Ver encuestas ({count}) →</Link>}
    </div>
    {scope.kind === "agencia" && <p>Las encuestas corresponden a pasajeros de reservas derivadas por la agencia.</p>}
    <dl className="sv-profile-stats">
      {history !== null && <div><dt>Viajes realizados</dt><dd>{history.completed + specials}</dd></div>}
      <div><dt>Viajes con reseña</dt><dd>{count + (history?.legacyCount ?? 0)}</dd></div>
      {customer && <div><dt>Satisfacción promedio</dt><dd>{answers ? score(points / answers) + " / 5" : "Sin respuestas"}</dd></div>}
      {!customer && fields.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{stats._avg[key] === null ? "Sin respuestas" : score(stats._avg[key]) + " / 5"}</dd></div>)}
    </dl>
    {customer && <p className="muted">Se cuenta un viaje por reserva confirmada cuyo servicio ya terminó{scope.kind === "agencia" ? " y por viaje especial marcado como realizado" : ""}. La satisfacción promedia los aspectos respondidos.</p>}
    {history && history.legacyCount > 0 && <p>{history.legacyCount} con calificación general anterior · {score(history.legacyPoints / history.legacyCount)} / 5</p>}
    {latest && <details><summary>Última reseña · {formatTravelDay(argentinaDateKey(latest.updatedAt))}</summary>
      <div className="sv-aspects">{(customer ? reviewFields : fields).map(({ key, label }) =>
        <span key={key}>{label} <b>{latest[key] ?? "N/A"}</b></span>)}</div>
      {latest.comment && <p className="sv-comment">{latest.comment}</p>}
    </details>}
  </section>;
}
