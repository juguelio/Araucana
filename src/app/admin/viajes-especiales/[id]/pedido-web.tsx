import type { Leg } from "@/lib/special-trips/data";
import { leerNotasDelPedido, paradasDelViaje } from "@/lib/special-trips/pedido-web";
import { MapaDelViaje } from "./mapa-del-viaje";

const tipos = { inicio: "Sale de", parada: "Pasa por", destino: "Llega a" } as const;

/**
 * Lo que completó el pasajero en «Viaje especial» de `/reservar`, ordenado como lo cargó: quién pide, cuántos
 * viajan, el recorrido con sus direcciones en el mapa y lo que escribió. La oficina cotiza y confirma con
 * «Editar viaje», como cualquier especial; lo de la oficina (naves, precio, cobros) queda en el resto de la ficha.
 */
export function PedidoWebDelViaje({ trip, legs }: {
  trip: { notes: string | null; status: string; contactName: string | null; contactPhone: string | null; contact: string | null; passengers: number | null };
  legs: Leg[];
}) {
  const pedido = leerNotasDelPedido(trip.notes);
  if (!pedido) return null;
  const paradas = paradasDelViaje(legs);
  const telefono = trip.contactPhone ?? "";
  const whatsapp = telefono.replace(/\D/g, "");
  return (
    <section className="plain-card admin-section viaje-pedido-web" aria-labelledby="pedido-web-titulo">
      <p className="eyebrow">Pedido desde la web{trip.status === "PENDING" ? " · a cotizar" : ""}</p>
      <h2 id="pedido-web-titulo">{pedido.codigo}</h2>
      {pedido.recibido ? <p className="muted">Recibido el {pedido.recibido.slice(0, 10).split("-").reverse().join("/")} a las {pedido.recibido.slice(11)} h.</p> : null}
      <dl className="viaje-pedido-datos">
        <div><dt>Referente del grupo</dt><dd>{trip.contactName || "—"}</dd></div>
        <div><dt>Teléfono</dt><dd>{telefono ? <>
          <a className="table-link" href={`tel:${telefono.replace(/[^\d+]/g, "")}`}>{telefono}</a>
          {whatsapp.length >= 8 ? <> · <a className="table-link" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">WhatsApp ↗</a></> : null}
        </> : "—"}</dd></div>
        <div><dt>Email</dt><dd>{pedido.email ? <a className="table-link" href={`mailto:${pedido.email}`}>{pedido.email}</a> : "—"}</dd></div>
        <div><dt>Pasajeros</dt><dd>{trip.passengers ?? "—"}</dd></div>
      </dl>

      <h3>Recorrido que pidió</h3>
      <ol className="viaje-pedido-paradas">
        {paradas.map((parada) => (
          <li key={parada.numero}>
            <span className="viaje-tramo-numero" aria-hidden="true">{parada.numero}</span>
            <span>
              <small className="muted">{tipos[parada.tipo]}{legs.length > 1 ? ` · tramo ${parada.tramo}` : ""}</small>
              <strong>{parada.nombre}</strong>
              {parada.punto ? <small className="muted">
                {parada.punto[0].toFixed(5)}, {parada.punto[1].toFixed(5)} ·{" "}
                <a className="table-link" href={`https://www.openstreetmap.org/?mlat=${parada.punto[0]}&mlon=${parada.punto[1]}#map=17/${parada.punto[0]}/${parada.punto[1]}`}
                  target="_blank" rel="noreferrer">Abrir en el mapa ↗</a>
              </small> : <small className="muted">Sin punto en el mapa</small>}
            </span>
          </li>
        ))}
      </ol>
      <MapaDelViaje paradas={paradas} />

      {pedido.observaciones ? <>
        <h3>Lo que escribió el pasajero</h3>
        <p className="viaje-pedido-observaciones">{pedido.observaciones}</p>
      </> : null}
      <p className="muted">Para cotizarlo, cargá el precio y la nave con «Editar viaje». Las fechas y los tramos están en el Itinerario.</p>
    </section>
  );
}
