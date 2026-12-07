import { TemporalField } from "@/components/temporal/temporal-field";
import { prisma } from "@/lib/db/prisma";
import { absenceKinds, absenceLabel, displayAbsenceDay } from "@/lib/driver/absences";
import { saveDriverAbsence } from "./absence-actions";
import styles from "./planning.module.css";

export async function DriverAbsences({ driverId }: { driverId: string }) {
  const absences = await prisma.driverAbsence.findMany({ where: { driverId }, orderBy: [{ fromDate: "desc" }, { id: "asc" }] });
  const action = saveDriverAbsence.bind(null, driverId);

  return (
    <section className="plain-card admin-section" id="ausencias">
      <h2>Ausencias y solicitudes</h2>
      <p className="muted">Las fechas incluyen ambos días. Las solicitudes de franco bloquean la disponibilidad al aprobarse.</p>
      <form action={action} className={styles.controls}>
        <input type="hidden" name="operation" value="create" />
        <label>Motivo<select name="kind">{absenceKinds.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
        <TemporalField label="Desde" name="from" kind="date" required />
        <TemporalField label="Hasta" name="to" kind="date" required />
        <button className="button" type="submit">Agregar</button>
      </form>
      {absences.length ? <ul className={styles.rows}>{absences.map((absence) => (
        <li key={absence.id}>
          <div><strong>{absenceLabel(absence.kind)}</strong><br />
            {displayAbsenceDay(absence.fromDate)} al {displayAbsenceDay(absence.toDate)}
            {absence.kind === "REQUEST" && (absence.approved ? " · Aprobada" : " · Pendiente")}
          </div>
          <form action={action} className="inline-actions">
            <input type="hidden" name="absenceId" value={absence.id} />
            {!absence.approved && <button className="ghost-button" name="operation" value="approve">Aprobar</button>}
            <button className="ghost-button" name="operation" value="remove">{absence.approved ? "Quitar" : "Descartar"}</button>
          </form>
        </li>
      ))}</ul> : <p className="muted">No hay ausencias registradas.</p>}
    </section>
  );
}
