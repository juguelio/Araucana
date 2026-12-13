import { CopiarLink } from "@/components/copiar-link";
import Link from "next/link";
import { currentTraveler } from "@/lib/traveler/session";
import { validInvitation } from "@/lib/traveler/survey-link";
import { reviewFields } from "@/lib/traveler/reviews";
import { specialTripsForTracking } from "@/lib/traveler/tracking";
import { canRate, customerTrips, isPast, support, type CustomerTrip } from "@/lib/traveler/trips";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { isGoogleLoginConfigured } from "@/lib/auth/google";
import { formatPrice, statusBadge } from "../reservas/[code]/presentation";
import { LogoutButton } from "@/app/admin/logout-button";
import { calificar, ofertas, vincular } from "./actions";
import { cancelarMiExcursion } from "./excursiones/actions";
import { Ubicacion } from "./ubicacion";
import s from "./viajes.module.css";

export const metadata = {
  title: "Mis viajes · La Araucana",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const
};

function Reserva({ trip, today, featured, invited }: { trip: CustomerTrip; today: string; featured?: boolean; invited?: boolean }) {
  const reviewLink = process.env.GOOGLE_BUSINESS_REVIEW_URL?.trim();
  const googleProfile = "https://share.google/J1B95w6w5ZGdsQpnn";
  const consulta =
    support + "?text=" + encodeURIComponent("Hola, quería consultar por mi reserva " + trip.reference + ".");
  return (
    <article className={featured ? s.proximo : s.tarjeta}>
      <header className={s.linea}>
        <span className={s.tipo}>{trip.service}</span>
        <span className={s.estado}>{statusBadge(trip.status)}</span>
      </header>
      <h3>{trip.title}</h3>
      <p className={s.fecha}>
        {trip.day ? formatTravelDay(trip.day) : "Fecha a coordinar"}
        {trip.time && " · " + trip.time}
      </p>
      {trip.boarding && <p>Subís en {trip.boarding}</p>}
      {trip.arrival && <p>Bajás en {trip.arrival}</p>}
      <dl className={s.datos}>
        <div>
          <dt>Reserva</dt>
          <dd>{trip.reference}</dd>
        </div>
        <div>
          <dt>Pasajeros</dt>
          <dd>{trip.places}</dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd>{formatPrice(trip.total, trip.currency)}</dd>
        </div>
      </dl>
      {trip.tickets && (trip.tickets.length ? (
        <p>{trip.tickets.length === 1 ? "Boleto" : "Boletos"} · {trip.tickets.map(t =>
          t.displayNumber + (t.status === "ANULADO" ? " (anulado)" : "")).join(", ")}</p>
      ) : trip.status !== "CANCELLED" && <p>Boleto pendiente de emisión</p>)}
      <div className={s.acciones}>
        {trip.ticketHref && (
          <Link href={trip.ticketHref} prefetch={false} className="button">
            {trip.tickets?.length === 1 ? "Ver mi boleto" : "Ver mis boletos"}
          </Link>
        )}
        {trip.href && (
          <Link href={trip.href} prefetch={false} className="ghost-button">
            Ver reserva
          </Link>
        )}
        <a href={consulta} rel="noreferrer" target="_blank">
          Consultar por WhatsApp ↗
        </a>
      </div>
      {trip.locationWindow && <Ubicacion id={trip.id} />}
      {trip.canCancelOnline && <p>Los lugares están reservados. Pagá en la oficina antes de la salida.</p>}
      {trip.canCancelOnline && <details>
        <summary>Cancelar reserva</summary>
        <p>Al cancelar se liberan los lugares y, si usaste un cupón vigente, vuelve a estar disponible.</p>
        <form action={cancelarMiExcursion.bind(null, trip.id)}><button className="ghost-button">Confirmar cancelación</button></form>
      </details>}
      {trip.offer && <div>{trip.offer.redeemedBookingId ? "Descuento de excursión utilizado."
        : +trip.offer.expiresAt <= Date.now() ? "La promoción de excursiones venció."
        : trip.offer.coupon ? <>
          <p>Tu descuento del {trip.offer.percent}% en una excursión. Válido hasta el {formatTravelDay(argentinaDateKey(trip.offer.expiresAt))}.</p>
          <div className={s.acciones}>
            <Link className="button" href={"/mis-viajes/excursiones?beneficio=" + trip.offer.id} prefetch={false}>Reservar excursión con descuento</Link>
          </div>
          <CopiarLink url={trip.offer.coupon} rotulo="Código de descuento" etiquetaBoton="Copiar cupón" ayuda="Para usarlo en la oficina, presentalo con el correo de tu reserva." />
        </>
        : <>Completá la encuesta privada y recibí {trip.offer.percent}% para una excursión, con cualquier puntaje. Válido hasta el {formatTravelDay(argentinaDateKey(trip.offer.expiresAt))}.</>}</div>}
      {canRate(trip, today) && !trip.offer && <p>
        <a href={reviewLink || googleProfile} target="_blank" rel="noreferrer">{reviewLink ? "Escribir una reseña pública en Google" : "Ver La Araucana en Google y dejar una reseña"}</a>
      </p>}
      {canRate(trip, today) && (
        <details open={invited || undefined}>
          <summary>{trip.review ? "Calificación guardada · Ver o editar" : "Calificar este viaje"}</summary>
          {trip.rating !== null && <p>Tu calificación general anterior fue {trip.rating}/5.</p>}
          <form action={calificar} className={s.encuesta}>
            <input type="hidden" name="tipo" value={trip.kind} />
            <input type="hidden" name="viaje" value={trip.id} />
            <p>Encuesta privada de La Araucana. Del 1 (muy malo) al 5 (excelente).</p>
            {reviewFields.map(({ key, label }) => (
              <fieldset key={key}>
                <legend>{label}</legend>
                <div className={s.puntajes}>
                  {[1, 2, 3, 4, 5].map(n => (
                    <label key={n}>
                      <input type="radio" name={key} value={n} required defaultChecked={trip.review?.[key] === n} />
                      <span>{n}</span>
                    </label>
                  ))}
                  {key === "valueForMoney" && <label>
                    <input type="radio" name={key} value="na" required defaultChecked={trip.review?.valueForMoney === null} />
                    <span>No aplica</span>
                  </label>}
                </div>
              </fieldset>
            ))}
            <label>Comentario (opcional)
              <textarea name="comment" rows={2} maxLength={500} defaultValue={trip.review?.comment ?? ""} />
            </label>
            <button className="ghost-button">Guardar calificación</button>
          </form>
        </details>
      )}
    </article>
  );
}

export default async function MisViajes({
  searchParams
}: {
  searchParams: Promise<{ vista?: string; error?: string; invitacion?: string; reservaExcursion?: string; estadoExcursion?: string }>;
}) {
  const [user, params] = await Promise.all([currentTraveler(), searchParams]);
  const invitation = validInvitation(params.invitacion);
  if (!user)
    return (
      <main className={s.portada}>
        <section className={s.acceso}>
          <div className={s.foto} role="img" aria-label="La flota de La Araucana en la Patagonia" />
          <div className={s.ingreso}>
            <h1>Mis viajes</h1>
            <p>
              Ingresá con el correo que usaste para reservar. Acá podés consultar tu próximo viaje y hablar
              con la oficina.
            </p>
            {params.error && <p role="alert">No pudimos completar el ingreso. Volvé a intentarlo.</p>}
            {isGoogleLoginConfigured() ? (
              <a className="button" href={params.vista === "historial" ? "/api/v1/auth/google?acceso=historial" + (invitation ? "&invitacion=" + invitation : "") : "/api/v1/auth/google?acceso=cuenta"}>
                Continuar con Google
              </a>
            ) : (
              <p>
                El acceso con Google todavía no está habilitado. Podés abrir el enlace de tu reserva o pedirlo
                en la oficina.
              </p>
            )}
            <a className={s.ayuda} href={support}>
              Contactar a la oficina ↗
            </a>
          </div>
        </section>
      </main>
    );
  const [trips, specials] = await Promise.all([customerTrips(user), specialTripsForTracking(user, new Date())]);
  const today = argentinaDateKey();
  const future = trips.filter((t) => t.status !== "CANCELLED" && !isPast(t, today));
  const history = trips.filter((t) => t.status === "CANCELLED" || isPast(t, today)).reverse();
  const past = params.vista === "historial";
  const focused = past && invitation;
  const list = focused ? history.filter(trip => trip.offer?.id === invitation) : past ? history : future;
  const subscribed = user.offersEmail === user.email;
  const saved = trips.find(trip => trip.id === params.reservaExcursion && trip.kind === "excursion" && trip.canCancelOnline);
  return (
    <main className={s.panel}>
      <header className={s.cabecera}>
        <div>
          <h1>Mis viajes</h1>
          <p>
            {user.name ? user.name + " · " : ""}
            {user.email}
          </p>
        </div>
        <LogoutButton label="Cerrar sesión" returnTo="/mis-viajes" className={s.simple} />
      </header>
      <div className={s.columnas}>
        <section aria-label="Tus reservas">
          {!user.hostedEmail && (
            <section className={s.tarjeta}>
              <h2>Vincular un traslado</h2>
              <p>Con este correo, abrí el mensaje de confirmación y copiá el enlace privado de tu reserva.</p>
              <form className={s.opinion} action={vincular}>
                {focused && <input type="hidden" name="invitacion" value={focused} />}
                <label>
                  Enlace de tu reserva <input name="reserva" required maxLength={500} />
                </label>
                <button className="ghost-button">Vincular</button>
              </form>
              {params.error === "reserva" && (
                <p role="alert">Revisá el enlace y que el correo coincida con el del titular.</p>
              )}
            </section>
          )}
          <div className={s.acciones}><Link className="button" href="/mis-viajes/excursiones">Reservar excursión</Link></div>
          {saved && <p role="status">Reserva {saved.reference} guardada. Total a pagar en oficina {formatPrice(saved.total, saved.currency)}.</p>}
          {params.estadoExcursion === "cancelada" && <p role="status">Reserva cancelada. Si el cupón sigue vigente, podés volver a usarlo.</p>}
          {params.estadoExcursion === "cambio" && <p role="alert">La reserva cambió o la salida ya comenzó. Revisá su estado.</p>}
          <nav className={s.tabs} aria-label="Ver reservas">
            <Link href="/mis-viajes" aria-current={!past ? "page" : undefined}>
              Próximos ({future.length + specials.length})
            </Link>
            <Link href="/mis-viajes?vista=historial" aria-current={past ? "page" : undefined}>
              Historial ({history.length})
            </Link>
          </nav>
          {params.error === "calificacion" && <p role="alert">Revisá los cinco puntajes y que el comentario tenga hasta 500 caracteres.</p>}
          <h2>{focused ? "Tu encuesta posviaje" : past ? "Viajes anteriores y cancelados" : "Tu próximo viaje"}</h2>
          {!past && specials.map(trip => (
            <article key={trip.id} className={s.tarjeta}>
              <span className={s.tipo}>Viaje especial</span>
              <h3>{trip.destination || "Traslado contratado"}</h3>
              <Ubicacion id={trip.id} special />
            </article>
          ))}
          {list.length ? (
            list.map((trip, i) => (
              <Reserva key={trip.kind + trip.id} trip={trip} today={today} featured={!past && !i} invited={!!focused} />
            ))
          ) : !past && specials.length ? null : (
            <div className={s.tarjeta}>
              <h3>{focused ? "La invitación no está disponible para esta cuenta" : past ? "Todavía no hay viajes en tu historial" : "Todavía no tenés viajes próximos"}</h3>
              <p>
                Las reservas aparecen con el correo del titular. Si te falta alguna, escribinos con tu código.
              </p>
              {!past && (
                <Link className="button" href="/reservar">
                  Buscar un traslado
                </Link>
              )}
            </div>
          )}
        </section>
        <aside className={s.lateral}>
          <section>
            <h2>¿Necesitás ayuda?</h2>
            <p>Consultá por horarios, puntos de encuentro o cambios en tu reserva.</p>
            <a href={support} className="ghost-button">
              Escribir por WhatsApp ↗
            </a>
          </section>
          {user.hostedEmail && (
            <section>
              <h2>Excursiones y descuentos</h2>
              <p>
                {subscribed
                  ? "Vas a recibir novedades y códigos en " + user.email + "."
                  : "Podés recibir por email las nuevas excursiones y sus códigos de descuento."}
              </p>
              <form action={ofertas}>
                <input type="hidden" name="ofertas" value={subscribed ? "no" : "si"} />
                <button className={s.simple}>
                  {subscribed ? "Dejar de recibir novedades" : "Quiero recibir descuentos"}
                </button>
              </form>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
