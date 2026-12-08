import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { agencyTripsPath } from "@/lib/agency-trips/contract";
import { AgencyIntegrationControls } from "./agency-integration-controls";

export async function AgencyIntegration({ agencyName }: { agencyName: string }) {
  const [origin, integration] = await Promise.all([
    siteOrigin(),
    prisma.agencyIntegration.findUnique({
      where: { agencyName }, select: {
        id: true, tokenIssuedAt: true, members: {
          orderBy: { user: { email: "asc" } }, select: { id: true, user: { select: { email: true, name: true } } }
        }
      }
    })
  ]);
  const widget = integration ? new URL(`/agencias/widget/${integration.id}`, origin).href : null;
  return <section className="plain-card admin-section">
    <h2>Viajes especiales desde la web de {agencyName}</h2>
    <AgencyIntegrationControls agencyName={agencyName} issued={integration?.tokenIssuedAt?.toISOString() ?? null}
      members={integration?.members ?? []} />
    <h3>Integración del servidor</h3>
    <p>Guardá el token en el servidor de la agencia. Enviá cada solicitud con el encabezado <code>Authorization: Bearer TOKEN</code>.</p>
    <code>{new URL(agencyTripsPath, origin).href}</code>
    <p><a className="table-link" href="/integraciones/agencias">Guía y ejemplos de alta, consulta y corrección</a></p>
    {widget && <>
      <h3>Instalación del widget</h3>
      <p>Copiá este código en la página que usarán los responsables autorizados.</p>
      <label>Código de instalación<textarea readOnly rows={3} value={`<iframe src="${widget}" title="Viajes especiales" width="100%" height="750" style="border:0"></iframe>`} /></label>
      <a className="table-link" href={widget} target="_blank" rel="noreferrer">Abrir el widget de {agencyName}</a>
    </>}
  </section>;
}
