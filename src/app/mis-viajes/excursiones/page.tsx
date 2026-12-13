import Link from "next/link";
import { redirect } from "next/navigation";
import { createReservationCode } from "@/lib/booking/codes";
import { findOnlineCoupon, listOnlineExcursions, MAX_ONLINE_PARTY } from "@/lib/excursions/online";
import { formatExcursionDate } from "@/lib/excursions/validation";
import { currentTraveler } from "@/lib/traveler/session";
import { validInvitation } from "@/lib/traveler/survey-link";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { reservarExcursion } from "./actions";
import { ReservaExcursionForm } from "./reserva-form";
import s from "./reservar.module.css";

export const metadata = { title: "Reservar excursión · La Araucana", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
const path = "/mis-viajes/excursiones";

export default async function ExcursionesDelPerfil({ searchParams }: {
  searchParams: Promise<{ excursion?: string; beneficio?: string }>;
}) {
  const [traveler, query] = await Promise.all([currentTraveler(), searchParams]);
  if (!traveler) redirect("/mis-viajes");
  const benefitId = validInvitation(query.beneficio);
  const [excursions, offer] = await Promise.all([
    listOnlineExcursions(query.excursion),
    benefitId ? findOnlineCoupon(benefitId, traveler) : null
  ]);
  const chosen = query.excursion ? excursions[0] : undefined;
  const salidas = chosen?.departures.filter(departure => departure.remaining > 0).map(departure => ({
    id: departure.id, label: formatExcursionDate(departure.departureAt), remaining: departure.remaining, maxCount: Math.min(departure.remaining, MAX_ONLINE_PARTY)
  })) ?? [];
  function selection(id?: string) {
    const params = new URLSearchParams();
    if (id) params.set("excursion", id);
    if (offer) params.set("beneficio", offer.id);
    return path + (params.size ? "?" + params : "");
  }

  return <main className={s.page}>
    <nav><Link href={query.excursion ? selection() : "/mis-viajes"}>← {query.excursion ? "Elegir otra excursión" : "Mis viajes"}</Link></nav>
    <h1>{chosen?.name ?? "Reservar una excursión"}</h1>
    {offer && !chosen && <p className={s.beneficio}>Tenés un {offer.percent}% de descuento para esta reserva.</p>}
    {query.beneficio && !offer ? <p role="alert">El cupón no está disponible para esta cuenta. <Link href={path}>Ver salidas sin descuento</Link></p> :
      chosen?.priceCents && salidas.length ? <>
        <p className={s.tripMeta}>{chosen.duration} <span aria-hidden="true">·</span> {formatPrice(chosen.priceCents, chosen.currency)} por persona</p>
        <ReservaExcursionForm action={reservarExcursion.bind(null, {
          code: createReservationCode(), excursionId: chosen.id, expectedUnitCents: chosen.priceCents,
          expectedCurrency: chosen.currency, expectedPercent: offer?.percent ?? 0, offerId: offer?.id ?? ""
        })} salidas={salidas} price={chosen.priceCents} currency={chosen.currency} percent={offer?.percent ?? 0} email={traveler.email} titular={traveler.name} />
      </> : query.excursion ? <p>No hay lugares disponibles para reservar en esta excursión. <Link href={selection()}>Ver otras excursiones</Link></p> :
        excursions.length ? <ul className={s.lista}>
          {excursions.map(excursion => {
            const next = excursion.departures.find(d => d.remaining > 0);
            return <li key={excursion.id} className={s.card}>
              <h2>{excursion.name}</h2>
              <p>{excursion.duration} · {formatPrice(excursion.priceCents!, excursion.currency)} por persona</p>
              {next ? <><p>Próxima salida con lugares · {formatExcursionDate(next.departureAt)}</p>
                <Link className="button" href={selection(excursion.id)}>Elegir salida</Link></> : <p>Sin lugares disponibles</p>}
            </li>;
          })}
        </ul> : <p>Todavía no hay salidas habilitadas para reservar online. <Link href="/excursiones">Ver excursiones y consultar fechas</Link>.</p>}
  </main>;
}
