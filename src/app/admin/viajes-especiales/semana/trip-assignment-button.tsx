import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import styles from "@/components/service-agenda/agenda.module.css";

export function TripAssignmentButton({ id, client, date }: { id: string; client: string; date: string }) {
  return <ServiceCrewButton kind="ESPECIAL" id={id} day={date} title={client}
    trigger="Sin nave asignada" className={styles.assign} />;
}
