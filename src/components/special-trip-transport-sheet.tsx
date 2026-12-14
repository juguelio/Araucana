import { ORDER_LOGO_PNG_BASE64 } from "@/lib/airport/service-order-logo";
import type { SpecialTripOrder } from "@/lib/special-trips/service-order";
import { transportCompanyFor, type LegalCompanies, type TransportCompany } from "@/lib/special-trips/legal-companies";
import { ultimoDia } from "@/lib/special-trips/rango";
import styles from "./special-trip-transport-sheet.module.css";

const fecha = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

function nombre(value: string | null | undefined) {
  return value?.trim() || "—";
}

function documento(value: string | null | undefined) {
  return value?.trim() || "—";
}

function origenYDestino(trip: SpecialTripOrder) {
  const primero = trip.legs[0];
  const ultimo = trip.legs[trip.legs.length - 1];
  return {
    origen: primero?.origin || trip.destinationSearch || "—",
    destino: (ultimo?.legKind === "outing" ? ultimo.origin : ultimo?.destination) || trip.destinationSearch || "—"
  };
}

function empresasDeTransporte(trip: SpecialTripOrder, legal: LegalCompanies) {
  const porNombre = new Map<string, TransportCompany>();
  for (const assignment of trip.assignments) {
    const company = transportCompanyFor(assignment.vehicle.owner, legal);
    if (company && !porNombre.has(company.name)) porNombre.set(company.name, company);
  }
  return [...porNombre.values()];
}

export function SpecialTripTransportSheet({ trip, legal }: { trip: SpecialTripOrder; legal: LegalCompanies }) {
  const { origen, destino } = origenYDestino(trip);
  const empresas = empresasDeTransporte(trip, legal);
  const faltanDatos = trip.assignments.some((assignment) => !assignment.driver?.driverProfile?.documentNumber);
  if (!empresas.length || faltanDatos) return null;
  const firmantes = [{ label: "Por la empresa de viajes y turismo", company: legal.evyt }, ...empresas.map((company) => ({
    label: "Por la empresa de transporte", company
  }))];

  return (
    <section className={styles.legal} aria-label="Orden de servicio de transporte">
      <header className={styles.head}>
        <img src={`data:image/png;base64,${ORDER_LOGO_PNG_BASE64}`} alt="" />
        <div>
          <p className={styles.legajo}>Legajo N° {nombre(legal.evyt.registration)}</p>
          <h2>Orden de Servicio de Transporte</h2>
          <p className={styles.subtitle}>Servicio contratado por {legal.evyt.name}</p>
        </div>
        <div className={styles.fecha}>
          <span>Fecha</span>
          <strong>{fecha.format(trip.serviceDate)}</strong>
        </div>
      </header>

      <div className={styles.parties}>
        <article>
          <h3>Empresa de viajes y turismo</h3>
          <p><strong>{legal.evyt.name}</strong></p>
          <p>Legajo N° {nombre(legal.evyt.registration)}</p>
          <p>{legal.evyt.address} · {legal.evyt.phone}</p>
        </article>
        {empresas.map((company) => (
          <article key={company.name}>
            <h3>Empresa de transporte</h3>
            <p><strong>{company.name}</strong></p>
            <p>Legajo N° {nombre(company.registration)}</p>
            <p>{company.address} · {company.phone}</p>
          </article>
        ))}
      </div>

      <table className={styles.data}>
        <tbody>
          <tr><th>Origen</th><td>{origen}</td><th>Destino</th><td>{destino}</td></tr>
          <tr><th>Fecha de inicio</th><td>{fecha.format(trip.serviceDate)}</td><th>Fecha de fin</th><td>{fecha.format(ultimoDia(trip))}</td></tr>
        </tbody>
      </table>

      <h3 className={styles.sectionTitle}>Vehículo y tripulantes</h3>
      <table className={styles.people}>
        <thead><tr><th>Vehículo</th><th>Dominio</th><th>Interno</th><th>Titular</th><th>Chofer</th><th>DNI</th></tr></thead>
        <tbody>
          {trip.assignments.length ? trip.assignments.map((assignment) => (
            <tr key={assignment.id}>
              <td>{assignment.vehicle.name}</td>
              <td>{nombre(assignment.vehicle.licensePlate)}</td>
              <td>{nombre(assignment.vehicle.internalNumber)}</td>
              <td>{nombre(assignment.vehicle.owner)}</td>
              <td>{nombre(assignment.driver?.name ?? assignment.driver?.email)}</td>
              <td>{documento(assignment.driver?.driverProfile?.documentNumber)}</td>
            </tr>
          )) : <tr><td colSpan={6}>Sin vehículo ni chofer asignados.</td></tr>}
        </tbody>
      </table>

      <p className={styles.declaration}>
        Se deja constancia de que el servicio detallado en la presente orden se presta en las condiciones
        convenidas entre la empresa de viajes y turismo y la empresa de transporte, con el vehículo y el
        personal indicados.
      </p>

      <div className={styles.signatures}>
        {firmantes.map(({ label, company }) => (
          <div key={`${label}-${company.name}`} className={styles.signature}>
            <span>{label}</span>
            <strong>{company.name}</strong>
            <p>{company.signerName} · DNI {documento(company.signerDocument)}</p>
            <small>Firma y aclaración</small>
          </div>
        ))}
      </div>
    </section>
  );
}
