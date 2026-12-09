import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { agencyTripsPath, widgetSessionsPath } from "@/lib/agency-trips/contract";
import { AgencyIntegrationControls } from "./agency-integration-controls";

export async function AgencyIntegration({ agencyName, email }: { agencyName: string; email: string | null }) {
  const [origin, integration] = await Promise.all([
    siteOrigin(),
    prisma.agencyIntegration.findUnique({ where: { agencyName }, select: { tokenIssuedAt: true } })
  ]);
  return <section className="plain-card admin-section">
    <h2>Viajes especiales desde la web de {agencyName}</h2>
    {email && <p>Correo de la agencia · {email}</p>}
    <AgencyIntegrationControls agencyName={agencyName} issued={integration?.tokenIssuedAt?.toISOString() ?? null} />
    <h3>Integración del servidor</h3>
    <p>Guardá el token en el servidor de la agencia. Enviá cada solicitud con el encabezado <code>Authorization: Bearer TOKEN</code>.</p>
    <code>{new URL(agencyTripsPath, origin).href}</code>
    <h3>Widget opcional</h3>
    <p>Desde el panel privado de la agencia, su servidor pide un enlace de un solo uso para cada apertura del widget.</p>
    <code>POST {new URL(widgetSessionsPath, origin).href}</code>
    <p>Usá la dirección <code>url</code> de la respuesta como <code>src</code> del iframe.</p>
    <label>Código de instalación<textarea readOnly rows={3} value={'<iframe src="{{url}}" title="Viajes especiales" width="100%" height="750" style="border:0"></iframe>'} /></label>
    <p><a className="table-link" href="/integraciones/agencias">Guía y ejemplos de API y widget</a></p>
  </section>;
}
