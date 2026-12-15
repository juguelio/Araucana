import { AGENCY_VOUCHER, CANCELLATION_POLICY, type VoucherRow } from "@/lib/booking/voucher";

type Field = { label: string; value: string };

export function VoucherDocument({
  eyebrow = "Comprobante de servicios", code, roundTrip, warning, details, dateLabel = "Fecha",
  rows, values, valuesLabel = "Valores", observations, reference
}: {
  eyebrow?: string;
  code?: string;
  roundTrip?: string;
  warning?: string;
  details: Field[];
  dateLabel?: string;
  rows: VoucherRow[];
  valuesLabel?: string;
  values: string | (Field & { highlight?: boolean; note?: string })[];
  observations?: string;
  reference?: string;
}) {
  return (
    <article className="voucher">
      <header className="voucher-cabecera">
        <div className="voucher-marca">
          <img className="voucher-logo" src="/logo.webp" alt={AGENCY_VOUCHER.name} />
          <div>
            <p className="voucher-empresa">{AGENCY_VOUCHER.name}</p>
            <p>{AGENCY_VOUCHER.address} · {AGENCY_VOUCHER.city}</p>
            <p>Tel {AGENCY_VOUCHER.phone} · WhatsApp {AGENCY_VOUCHER.whatsapp}</p>
            <p>{AGENCY_VOUCHER.email}</p>
          </div>
        </div>
        <div className="voucher-identidad">
          <span>{eyebrow}</span>
          <h1>VOUCHER</h1>
          {code && <strong className="voucher-codigo">{code}</strong>}
          {roundTrip && <span className="voucher-ida-vuelta">{roundTrip}</span>}
        </div>
      </header>

      {warning && <p className="voucher-aviso" role="status">{warning}</p>}

      <section className="voucher-datos">
        {details.map(({ label, value }) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </section>

      <section className="voucher-servicios">
        <h2>Servicios</h2>
        <table className="voucher-tabla">
          <thead>
            <tr>
              <th>{dateLabel}</th>
              <th>Horario</th>
              <th>Lugar de inicio</th>
              <th>Lugar de finalización</th>
              <th>Observaciones</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{row.fecha}</td>
                <td>
                  {row.recorrida && (
                    <div className="voucher-recorrida">
                      {row.recorrida.estimada ? "Inicio estimado de recorrida" : "Inicio de recorrida"}{" "}
                      {row.recorrida.fecha !== row.fecha && <span>{row.recorrida.fecha}</span>}
                      <strong>{row.recorrida.horario}</strong>
                    </div>
                  )}
                  {row.recorrida && "Vuelo "}{row.horario}{row.estimado && <small> (est.)</small>}
                </td>
                <td>{row.inicio}</td>
                <td>{row.fin}</td>
                <td>{row.observaciones || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {observations && <section className="voucher-observaciones">
        <h2>Observaciones generales</h2>
        <p>{observations}</p>
      </section>}

      <section className="voucher-valores">
        <h2>{valuesLabel}</h2>
        {typeof values === "string" ? <p className="voucher-sin-cargo">{values}</p> : (
          <dl>{values.map(({ label, value, highlight, note }) => (
            <div key={label} className={highlight ? "voucher-saldo" : undefined}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              {note && <dd className="voucher-nota-de-pago">{note}</dd>}
            </div>
          ))}</dl>
        )}
      </section>

      <section className="voucher-politicas">
        <h2>Políticas de cancelación</h2>
        <ul>{CANCELLATION_POLICY.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>

      <footer className="voucher-pie">
        {reference && <p>{reference}</p>}
        <p>{AGENCY_VOUCHER.name} · {AGENCY_VOUCHER.address} · {AGENCY_VOUCHER.city}</p>
      </footer>
    </article>
  );
}
