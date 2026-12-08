import { manageReservationAction } from "./actions";

export function CancelarForm({ code, listQuery, cobros, submitLabel = "Cancelar reserva" }: { code: string; listQuery?: string; cobros?: string; submitLabel?: string }) {
  return (
    <form className="reservas-modal-form" action={manageReservationAction}>
      <input type="hidden" name="code" value={code} />
      {listQuery !== undefined && <input type="hidden" name="listQuery" value={listQuery} />}
      {cobros && <input type="hidden" name="cobros" value={cobros} />}
      <input type="hidden" name="operation" value="cancel" />
      <label>Motivo de la cancelación<textarea name="reason" required minLength={3} maxLength={300} rows={2} /></label>
      <button className="danger-button" type="submit">{submitLabel}</button>
    </form>
  );
}
