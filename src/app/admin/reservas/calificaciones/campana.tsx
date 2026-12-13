import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import type { SurveyCampaign } from "@prisma/client";
import { Paginador } from "@/components/admin-list/paginador";
import { prisma } from "@/lib/db/prisma";
import { formatShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { approvalCurrent, campaignId, canConfirmArrival, inviteAfter, weeklyCandidates } from "@/lib/traveler/survey-invitations";
import { autorizarLlegadas, cambiarEstadoCampana, confirmarLlegada, guardarCampana, prepararAutorizadas, prepararInvitacion, retirarAutorizacion } from "./actions";
import { HistorialInvitaciones } from "./historial-invitaciones";

const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const path = "/admin/reservas/calificaciones";

function Configuracion({ campaign }: { campaign: SurveyCampaign | null }) {
  const version = campaign?.updatedAt.toISOString();
  return <section className="sv-card sv-campaign" aria-label="Campaña semanal">
    <div className="sv-heading"><div><h2>Campaña semanal</h2>
      <p>{campaign ? <><strong>{campaign.enabled ? "Activa" : "Pausada"}</strong> · {campaign.percent}% en excursiones · Vigencia de {campaign.validDays} días desde cada invitación</> : "Elegí el descuento que vas a ofrecer por responder la encuesta privada."}</p>
      </div>
      {campaign && <form action={cambiarEstadoCampana}>
        <input type="hidden" name="version" value={version} />
        <button className="ghost-button" name="accion" value={campaign.enabled ? "pausar" : "reanudar"}>{campaign.enabled ? "Pausar campaña" : "Reanudar campaña"}</button>
      </form>}
    </div>
    <details className="sv-settings" open={!campaign || undefined}><summary>{campaign ? "Editar descuento y vigencia" : "Configurar campaña"}</summary>
      <form action={guardarCampana} className="admin-form-grid">
        <input type="hidden" name="version" value={version ?? ""} />
        <label>Descuento en excursiones (%)<input name="percent" type="number" min="1" max="99" required defaultValue={campaign?.percent} /></label>
        <label>Días de vigencia<input name="dias" type="number" min="1" max="365" required defaultValue={campaign?.validDays} /></label>
        <label>Minutos de espera tras la llegada<input name="esperaLlegada" type="number" min="0" max="240" required defaultValue={campaign?.arrivalWaitMinutes ?? 30} /></label>
        <button className="ghost-button">{campaign ? "Guardar descuento" : "Activar campaña"}</button>
      </form>
    </details>
    {campaign && <details className="sv-settings"><summary>Eliminar campaña</summary>
      <p>Se borra la configuración semanal. Las invitaciones anteriores y sus cupones conservan su vigencia.</p>
      <form action={cambiarEstadoCampana}><input type="hidden" name="version" value={version} />
        <button className="ghost-button" name="accion" value="eliminar">Confirmar eliminación</button></form>
    </details>}
  </section>;
}

export async function Campana({ vista, pagina, busqueda = "" }: { vista?: string; pagina?: string; busqueda?: string }) {
  const campaign = await prisma.surveyCampaign.findUnique({ where: { id: campaignId } });
  const now = new Date();
  const candidates = campaign?.enabled ? await weeklyCandidates(now) : [];
  const wait = campaign?.arrivalWaitMinutes ?? 30;
  const llegadas = candidates.filter(r => canConfirmArrival(r, now) || (r.arrival?.arrivalCompletedAt && !r.offer && inviteAfter(r, wait) > +now));
  const listas = candidates.filter(r => !canConfirmArrival(r, now) && inviteAfter(r, wait) <= +now);
  const pendientes = listas.filter(r => !r.offer && r.phone && r.email);
  const contacto = listas.filter(row => {
    if (!row.offer) return !row.email || !row.phone;
    return !row.offer.coupon && row.offer.expiresAt > now &&
      (row.offer.recipientEmail !== row.email || row.offer.authorizedPhone !== row.phone);
  });
  const group = vista === "preparadas" || !campaign?.enabled ? "preparadas"
    : vista === "llegadas" || (!vista && !pendientes.length && llegadas.length) ? "llegadas"
    : vista === "contacto" || (!vista && !pendientes.length && contacto.length) ? "contacto" : "pendientes";
  const term = busqueda.trim().slice(0, 100).toLocaleLowerCase("es");
  const rows = (group === "llegadas" ? llegadas : group === "contacto" ? contacto : pendientes).filter(r =>
    [r.name, r.service, r.shortCode, formatShortCode(r.shortCode)].some(v => v.toLocaleLowerCase("es").includes(term)));
  const pages = Math.max(1, Math.ceil(rows.length / 15));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(pagina) || 1)));
  const start = (page - 1) * 15;
  const visible = rows.slice(start, start + 15);
  const batch = campaign && (group === "llegadas" || group === "pendientes") &&
    visible.some(r => r.arrival && r.phone && r.email && !r.offer && !approvalCurrent(r, campaign.updatedAt));
  const aprobadasListas = campaign?.enabled && group === "pendientes" && pendientes.some(r => approvalCurrent(r, campaign.updatedAt));
  function url(cola: string, lote = 1) {
    const params = new URLSearchParams({ cola });
    if (term) params.set("q", busqueda.trim());
    if (lote > 1) params.set("lote", String(lote));
    return path + "?" + params;
  }
  return <>
    <Configuracion key={campaign?.updatedAt.toISOString() ?? "nueva"} campaign={campaign} />
    <section className="sv-card"><h2>Invitaciones por WhatsApp</h2>
      <p>Araucana prepara el texto y el enlace a la encuesta. Vos elegís al pasajero y tocás Enviar en WhatsApp.</p>
      <div className="sv-toolbar">
        <nav className="sv-filters" aria-label="Invitaciones">
          {campaign?.enabled && <>
            <Link href={url("pendientes")} aria-current={group === "pendientes" ? "page" : undefined}>Listas para invitar <b>{pendientes.length}</b></Link>
            <Link href={url("llegadas")} aria-current={group === "llegadas" ? "page" : undefined}>Llegadas <b>{llegadas.length}</b></Link>
            <Link href={url("contacto")} aria-current={group === "contacto" ? "page" : undefined}>Completar contacto <b>{contacto.length}</b></Link>
          </>}
          <Link href={url("preparadas")} aria-current={group === "preparadas" ? "page" : undefined}>Historial de invitaciones</Link>
        </nav>
        <form action={path} className="sv-search">
          <input name="cola" type="hidden" value={group} />
          <input aria-label="Buscar pasajero o reserva" name="q" type="search" maxLength={100} defaultValue={busqueda} placeholder={group === "preparadas" ? "Pasajero o reserva" : "Pasajero, servicio o reserva"} />
          <button className="ghost-button">Buscar</button>
          {term && <Link href={path + "?cola=" + group}>Limpiar</Link>}
        </form>
      </div>
      {group === "preparadas" ? <HistorialInvitaciones busqueda={term} pagina={pagina} /> : <>
        <p className="sv-queue-help">{group === "llegadas" ? `El cierre del chofer confirma la llegada. Si ya llegó y falta el cierre, podés confirmarla acá. La espera es de ${wait} min. Si la espera pasa a mañana, la invitación queda lista al llegar.` : group === "contacto" ? "Completá el teléfono para contactar al pasajero y el email para que pueda entrar a la encuesta." : "Reservas de los últimos siete días con viaje terminado y encuesta pendiente."}</p>
        <FilasContinuas pagina={page}>
        {rows.length && campaign ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Pasajero y viaje</th><th>{group === "llegadas" ? "Estado de la llegada" : group === "contacto" ? "Dato pendiente" : "Preparar mensaje"}</th></tr></thead>
          <tbody>{visible.map(row => <tr key={row.id + row.shortCode}>
            <td><strong>{row.name}</strong><small>{row.service} · {formatTravelDay(argentinaDateKey(row.arrival ? row.arrival.arrivalCompletedAt ?? row.expectedAt ?? now : new Date(row.end - 1)))}</small>
              <Link href={row.detailPath}>{formatShortCode(row.shortCode)} ↗</Link>
              {row.arrival && !row.offer && row.phone && row.email && group !== "contacto" &&
                (approvalCurrent(row, campaign.updatedAt) ? <form action={retirarAutorizacion}><small>Preparación autorizada</small>
                  <input type="hidden" name="version" value={row.arrival.updatedAt.toISOString()} /><input type="hidden" name="reserva" value={row.id} />
                  <button className="table-link">Retirar autorización</button></form> :
                  <label><input type="checkbox" name="llegada" form={`tanda-llegadas-${page}`}
                    value={JSON.stringify([row.id, row.phone, row.email, row.arrival.updatedAt.toISOString()])} /> Autorizó la promoción en {row.phone}</label>)}</td>
            <td>{group === "llegadas" && row.arrival ? row.arrival.arrivalCompletedAt
              ? <>Llegó a las {hora.format(row.arrival.arrivalCompletedAt)}<small>Lista para invitar a las {hora.format(inviteAfter(row, wait))}</small></>
              : <form action={confirmarLlegada}><input type="hidden" name="reserva" value={row.id} />
                <input type="hidden" name="version" value={row.arrival.updatedAt.toISOString()} />
                <button className="ghost-button">Confirmar que llegó</button></form>
              : group === "contacto" ? <><span className="sv-flag">{!row.email || !row.phone ? "Falta " + [!row.email && "email", !row.phone && "teléfono válido"].filter(Boolean).join(" y ") : "Cambió el contacto autorizado"}</span>
              <small><Link href={row.source.reservationId ? row.detailPath + "/editar" : row.detailPath}>Abrir reserva</Link></small></> :
              row.arrival ? <small>{approvalCurrent(row, campaign.updatedAt) ? "Pendiente de preparación" : "Seleccioná el contacto para la tanda."}</small> :
              <form action={prepararInvitacion}>
                <input type="hidden" name="modo" value="campana" /><input type="hidden" name="viaje" value={row.id} />
                <input type="hidden" name="tipo" value={row.source.reservationId ? "traslado" : "excursion"} />
                <input type="hidden" name="reserva" value={row.shortCode} /><input type="hidden" name="telefono" value={row.phone ?? ""} />
                <input type="hidden" name="version" value={campaign.updatedAt.toISOString()} />
                <label><input name="consentimiento" type="checkbox" required /> Autorizó promociones en {row.phone}</label>
                <button className="ghost-button">Preparar mensaje</button>
              </form>}</td></tr>)}</tbody></table></div>
          : <p className="sv-empty">{term ? "Ningún viaje coincide con la búsqueda." : group === "llegadas" ? "No hay llegadas pendientes de confirmación o en espera." : group === "contacto" ? "Los contactos están completos." : "No hay reservas listas para invitar."}</p>}
        {batch && <form id={`tanda-llegadas-${page}`} action={autorizarLlegadas} className="form-actions">
          <input type="hidden" name="version" value={campaign.updatedAt.toISOString()} />
          <button className="button">Autorizar tanda de llegadas</button>
        </form>}
        </FilasContinuas>
        {aprobadasListas && <form action={prepararAutorizadas}><button className="ghost-button">Preparar llegadas autorizadas</button></form>}
        <Paginador page={page} total={rows.length} totalPages={pages} desde={start + 1} hasta={Math.min(rows.length, start + 15)} etiqueta="invitaciones" hrefPagina={n => url(group, n)} />
      </>}
    </section>
  </>;
}
