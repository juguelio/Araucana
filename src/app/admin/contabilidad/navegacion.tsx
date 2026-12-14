import Link from "next/link";
import { ETIQUETA_SECCION, rutaSeccion, type Seccion } from "@/lib/accounting/secciones";
import { Icono } from "./caja/presentacion";
import { rutaCajaAdministrativa } from "./caja/periodo";
import styles from "./navegacion.module.css";

const secciones = ["resumen", "ingresos", "egresos", "sueldos", "concesiones", "viajes", "caja"] as const;
const iconos = { resumen: "resumen", ingresos: "entrada", egresos: "salida", sueldos: "persona", concesiones: "concesiones", viajes: "especiales", caja: "caja" };
const etiquetas = { ...ETIQUETA_SECCION, caja: "Caja administrativa" };

export function NavegacionContable({ seccion, mes, origen }: { seccion: Seccion | "caja"; mes: string; origen?: string }) {
  const actual = seccion === "dia" ? "resumen" : seccion;
  const links = secciones.map(id => {
    const href = id === "caja" ? rutaCajaAdministrativa + "?" + new URLSearchParams({ month: mes, ...(origen && { origen }) }) : rutaSeccion(id, mes);
    return <Link key={id} href={href} prefetch={false} aria-current={id === actual ? "page" : undefined}>
      <Icono nombre={iconos[id]} />{etiquetas[id]}
    </Link>;
  });
  return <nav className={styles.navegacion} aria-label="Secciones de Contabilidad">
    <div className={styles.pestanas}>{links}</div>
    <details key={actual} className={styles.selector}>
      <summary><Icono nombre={iconos[actual]} /><strong>{etiquetas[actual]}</strong><span>Secciones</span><Icono nombre="desplegar" /></summary>
      <div className={styles.opciones}>{links}</div>
    </details>
  </nav>;
}
