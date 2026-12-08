import { siteOrigin } from "@/lib/site-origin";
import { agencyTripsPath } from "@/lib/agency-trips/contract";
import { exampleChange, exampleTrip } from "@/lib/agency-trips/openapi";

export const metadata = { title: "API de viajes especiales para agencias · La Araucana" };

export default async function AgencyGuide() {
  const base = new URL(agencyTripsPath, await siteOrigin()).href;
  return <main className="page-shell section">
    <article className="plain-card admin-section">
      <h1>API de viajes especiales para agencias</h1>
      <p>Al cerrar las inscripciones, tu servidor puede crear una salida, consultar su estado y gestionar los pasajeros con el token privado que te entrega Administración de Araucana.</p>
      <p>Guardá el token en la variable de entorno <code>ARAUCANA_TOKEN</code> del servidor. En los ejemplos, <code>API</code> es la dirección de viajes especiales.</p>
      <pre style={{ overflowX: "auto" }}><code>{`API='${base}'`}</code></pre>
      <h2>1. Crear la salida</h2>
      <p>Guardá y mostrá la referencia antes de enviar. Debe ser única dentro de tu agencia. Informá el total de pasajeros y, en cada tramo, origen y destino o una descripción. La fecha y la hora local del primer tramo son obligatorias.</p>
      <pre style={{ overflowX: "auto" }}><code>{`curl -X POST "$API" -H "Authorization: Bearer $ARAUCANA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(exampleTrip, null, 2)}'`}</code></pre>
      <p>Un alta devuelve <code>201</code>, el identificador <code>viaje.numero</code> y los pasajeros vigentes. Administración recibe el viaje pendiente de asignación y de precio.</p>
      <h2>2. Recuperar un envío</h2>
      <pre style={{ overflowX: "auto" }}><code>{'curl "$API/HUA-129" -H "Authorization: Bearer $ARAUCANA_TOKEN"'}</code></pre>
      <p>Si se pierde la respuesta, consultá la referencia. Un <code>404 REFERENCIA_LIBRE</code> permite completar el alta. También podés repetir el primer envío con la misma referencia. Un <code>200</code> devuelve el viaje ya creado con su cantidad vigente.</p>
      <h2>3. Corregir los pasajeros</h2>
      <pre style={{ overflowX: "auto" }}><code>{`curl -X POST "$API/HUA-129/cambios-de-pasajeros" \\
  -H "Authorization: Bearer $ARAUCANA_TOKEN" -H "Content-Type: application/json" \\
  -d '${JSON.stringify(exampleChange)}'`}</code></pre>
      <p>Usá una clave por pedido y conservala para cada reintento. Antes de la primera nave, el cambio se aplica en el momento. Después, devuelve un pedido pendiente. Encontrarás el total vigente en <code>viaje.pasajeros</code> y la cantidad solicitada en <code>pedido.pasajeros</code>.</p>
      <p>Un pedido nuevo sustituye al pendiente anterior. Podés consultar por referencia para ver el historial y la decisión de Administración. Si repetís una clave, la respuesta incluye el mismo número de pedido y su estado actual.</p>
      <h2>Widget opcional</h2>
      <p>Administración puede autorizar cuentas personales y entregar el código de instalación desde la ficha de tu agencia. Para abrir una salida conocida, agregá <code>?referencia=HUA-129</code> a la dirección del iframe. El responsable puede recuperar el viaje o completar el alta con esa referencia.</p>
      <p><a className="table-link" href="/api/v1/docs">Documentación interactiva de la API</a></p>
    </article>
  </main>;
}
