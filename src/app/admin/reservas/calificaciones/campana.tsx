import Link from "next/link";
import { Paginador } from "@/components/admin-list/paginador";
import { prisma } from "@/lib/db/prisma";
import { formatShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { campaignId, expiry, weeklyCandidates } from "@/lib/traveler/survey-invitations";
import { guardarCampana, prepararInvitacion } from "./actions";

const path = "/admin/reservas/calificaciones";
export async function Campana({ vista, pagina, busqueda = "" }: { vista?: string; pagina?: string; busqueda?: string }) {
  const campaign = await prisma.surveyCampaign.findUnique({ where: { id: campaignId } });
  const now = new Date();
  const candidates = campaign?.enabled ? await weeklyCandidates(now) : [];
  const groups = { pendientes: [], contacto: [], preparadas: [] } as Record<"pendientes" | "contacto" | "preparadas", typeof candidates>;
  for (const row of candidates) {
    const offer = row.offer;
    if (offer && (offer.coupon || +offer.expiresAt <= +now)) continue;
    const invalidContact = !row.phone || !row.email || (offer && (offer.authorizedPhone !== row.phone || offer.recipientEmail !== row.email));
    groups[invalidContact ? "contacto" : offer ? "preparadas" : "pendientes"].push(row);
  }
  const group = vista === "contacto" || vista === "preparadas" ? vista : "pendientes";
  const filters = { pendientes: "Por invitar", contacto: "Revisar contacto", preparadas: "Preparadas" } as const;
  const term = busqueda.trim().slice(0, 100).toLocaleLowerCase("es");
  const rows = groups[group].filter(r => [r.name, r.service, r.shortCode, formatShortCode(r.shortCode)].some(v => v.toLocaleLowerCase("es").includes(term)));
  const pages = Math.max(1, Math.ceil(rows.length / 15));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(pagina) || 1)));
  const start = (page - 1) * 15;
  function url(cola: string, lote = 1) {
    const params = new URLSearchParams({ cola });
    if (term) params.set("q", busqueda.trim());
    if (lote > 1) params.set("lote", String(lote));
    return path + "?" + params;
  }
  return <section className="sv-card">
    <div className="sv-heading"><div><h2>Invitaciones</h2><p>Viajes terminados en los últimos siete días.</p></div>
    <details className="sv-settings" open={!campaign || undefined}>
      <summary>{campaign?.enabled ? `Campaña activa · ${campaign.percent}% · ${campaign.validDays} días` : "Configurar campaña"}</summary>
      <form action={guardarCampana} className="admin-form-grid">
        <label>Descuento de campaña (%)<input name="percent" type="number" min="1" max="99" required defaultValue={campaign?.percent} /></label>
        <label>Días de vigencia desde la invitación<input name="dias" type="number" min="1" max="365" required defaultValue={campaign?.validDays} /></label>
        <label><input type="checkbox" name="activa" defaultChecked={campaign?.enabled} /> Activar campaña</label>
        <button className="ghost-button">Guardar campaña</button>
      </form>
    </details></div>
    {!campaign?.enabled && <p className="sv-empty">Activá la campaña para preparar las invitaciones de esta semana.</p>}
    {campaign?.enabled && <>
      <div className="sv-toolbar">
        <nav className="sv-filters" aria-label="Invitaciones">
          {(Object.keys(filters) as (keyof typeof filters)[]).map(key => <Link key={key} href={url(key)} aria-current={group === key ? "page" : undefined}>{filters[key]} <b>{groups[key].length}</b></Link>)}
        </nav>
        <form action={path} className="sv-search">
          <input name="cola" type="hidden" value={group} />
          <input aria-label="Buscar pasajero, servicio o reserva" name="q" type="search" maxLength={100} defaultValue={busqueda} placeholder="Pasajero, servicio o reserva" />
          <button className="ghost-button">Buscar</button>
          {term && <Link href={path + "?cola=" + group}>Limpiar</Link>}
        </form>
      </div>
      {rows.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Pasajero y viaje</th><th>Beneficio</th><th>{group === "contacto" ? "Dato a revisar" : "WhatsApp"}</th></tr></thead>
        <tbody>{rows.slice(start, start + 15).map(row => {
          const offer = row.offer;
          const contactChanged = offer && (offer.authorizedPhone !== row.phone || offer.recipientEmail !== row.email);
          return <tr key={row.source.reservationId ? "r-" + row.id : "e-" + row.id}>
            <td><strong>{row.name}</strong><small>{row.service} · {formatTravelDay(argentinaDateKey(new Date(row.end - 1)))}</small><Link href={row.detailPath}>{formatShortCode(row.shortCode)} ↗</Link></td>
            <td>{offer?.percent ?? campaign.percent}% hasta el {formatTravelDay(argentinaDateKey(offer?.expiresAt ?? expiry(now, campaign.validDays)))}</td>
            <td>{!row.email || !row.phone ? <span className="sv-flag">Falta { [!row.email && "email", !row.phone && "teléfono válido"].filter(Boolean).join(" y ") }</span>
              : contactChanged ? <span className="sv-flag">Contacto modificado después de autorizar</span> :
              <form action={prepararInvitacion}>
                <input type="hidden" name="modo" value="campana" /><input type="hidden" name="viaje" value={row.id} />
                <input type="hidden" name="tipo" value={row.source.reservationId ? "traslado" : "excursion"} />
                <input type="hidden" name="reserva" value={row.shortCode} /><input type="hidden" name="telefono" value={row.phone} />
                <input type="hidden" name="version" value={campaign.updatedAt.toISOString()} />
                {offer ? <input type="hidden" name="consentimiento" value="on" /> :
                  <label><input name="consentimiento" type="checkbox" required /> Autorizó promociones en {row.phone}</label>}
                <button className="ghost-button">{offer ? "Volver a abrir WhatsApp" : "Preparar WhatsApp"}</button>
              </form>}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p className="sv-empty">{term ? "Ningún viaje coincide con la búsqueda." : group === "contacto" ? "Todos los contactos de la cola están completos." : group === "preparadas" ? "Todavía no hay invitaciones preparadas." : "No hay viajes listos para invitar."}</p>}
      <Paginador page={page} total={rows.length} totalPages={pages} desde={start + 1} hasta={Math.min(rows.length, start + 15)}
        etiqueta="invitaciones" hrefPagina={n => url(group, n)} />
    </>}
  </section>;
}
