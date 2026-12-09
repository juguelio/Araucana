import { ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import { enlacesDeVista, porChofer, type TripParams } from "./view";
import styles from "@/components/service-agenda/agenda.module.css";

export function SpecialTripsViewTabs({ active, fecha, params }: {
  active: "listado" | "mes" | "dia";
  fecha: string;
  params: TripParams;
}) {
  const links = enlacesDeVista(active, params, fecha);
  return <div className={styles.views}>
    <SelectorDeVista actual={active} opciones={[
      { id: "listado", etiqueta: "Listado", href: links.listado },
      { id: "mes", etiqueta: "Mes", href: links.mes }
    ]} />
    {active !== "dia" && <ChipsDeFiltro etiqueta="Agrupar" actual={porChofer(params) ? "chofer" : "dia"} filtros={[
      { id: "dia", etiqueta: "Por día", href: links.porDia },
      { id: "chofer", etiqueta: "Por chofer", href: links.porChofer }
    ]} />}
  </div>;
}
