import { COMPANY_CUIT_LABEL } from "@/lib/company";

export function CabeceraOrden({ fecha, subtitulo = "Traslados Aeropuerto Chapelco", alcance, soloPantalla, logoSrc }: {
  fecha: string; subtitulo?: string; alcance?: string; soloPantalla?: boolean; logoSrc?: string;
}) {
  return (
    <header className={soloPantalla ? "orden-cabecera no-print" : "orden-cabecera"}>
      <div className="orden-empresa">
        {logoSrc ? <img width={122} height={62} src={logoSrc} alt="La Araucana Viajes S.R.L." /> : <p className="orden-marca">La Araucana Viajes S.R.L.</p>}
        <small>{COMPANY_CUIT_LABEL}</small>
      </div>
      <div className="orden-nombre">
        <p className="orden-subtitulo">Orden de servicio</p>
        <h1 className="orden-titulo">{subtitulo}</h1>
      </div>
      <div className="orden-fecha">
        <span>Fecha</span>
        <strong>{fecha}</strong>
        {alcance ? <span className="no-print">{alcance}</span> : null}
      </div>
    </header>
  );
}
