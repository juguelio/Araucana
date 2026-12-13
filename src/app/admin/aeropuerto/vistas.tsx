import { ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import agenda from "@/components/service-agenda/agenda.module.css";
import styles from "./vistas.module.css";

export function ImprimirInOut({ chofer, fecha, compacta = false }: {
  chofer: { clave: string; nombre: string }; fecha: string; compacta?: boolean;
}) {
  if (chofer.clave === "sin-chofer") return null;
  const query = new URLSearchParams({ date: fecha, chofer: chofer.clave, imprimir: "1" });
  const label = `Imprimir IN/OUT de ${chofer.nombre} · ${fecha.split("-").reverse().join("/")}`;
  return <a className={styles.imprimir} data-compacta={compacta || undefined} aria-label={label} title={label}
    href={`/admin/aeropuerto/orden-de-servicio/ver?${query}`} target="_blank" rel="noreferrer">
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM16 11.5h2" />
    </svg>
    {compacta ? "IN/OUT" : "Imprimir IN/OUT"}
  </a>;
}

export function VistasAeropuerto({ vista, fecha, porChofer, soloAlerta, mostrarMes = true }: {
  vista: "dia" | "mes"; fecha: string; porChofer: boolean; soloAlerta?: boolean; mostrarMes?: boolean;
}) {
  const dia = `/admin/aeropuerto?date=${fecha}${soloAlerta ? "&solo=alerta" : ""}`;
  const mes = `/admin/aeropuerto/rutas?mes=${fecha.slice(0, 7)}&date=${fecha}`;
  const actual = vista === "mes" ? mes : dia;
  const grupo = porChofer ? "&agrupar=chofer" : "";
  return <div className={agenda.views}>
    {mostrarMes && <SelectorDeVista actual={vista} opciones={[
      { id: "dia", etiqueta: "Día", href: dia + grupo },
      { id: "mes", etiqueta: "Mes", href: mes + grupo }
    ]} />}
    <ChipsDeFiltro etiqueta="Agrupar" actual={porChofer ? "chofer" : "dia"} filtros={[
      { id: "dia", etiqueta: "Por día", href: actual },
      { id: "chofer", etiqueta: "Por chofer", href: actual + "&agrupar=chofer" }
    ]} />
  </div>;
}
