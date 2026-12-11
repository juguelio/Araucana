/**
 * Qué portada se sirve en la home (11-dic).
 *
 * La portada nueva puede no gustarle al cliente y hay que poder volver **sin tocar código**. Con
 * `PUBLIC_PORTADA=clasica` en el hosting, «/» sirve `/portada-clasica` (la copia de la portada
 * anterior) en lugar de la nueva; sin la variable, o con cualquier otro valor, sirve la nueva.
 *
 * Además del interruptor del hosting hay un atajo para mostrar las dos sin cambiar nada:
 * `/?portada=clasica` y `/?portada=nueva`. Sirve para que el cliente compare en su propio teléfono
 * antes de decidir.
 *
 * Se lee en el middleware (runtime de borde, sin base de datos): por eso es una variable de entorno
 * y no una fila en `AppSetting`. Cambiarla implica un redeploy; si hace falta un interruptor de
 * segundos desde el panel, se agrega leyendo la base en la home, no acá.
 */

export type Portada = "nueva" | "clasica";

/** Dónde vive la portada anterior. */
export const PORTADA_CLASICA = "/portada-clasica";

/** El parámetro con el que se fuerza una portada para comparar. */
export const PARAMETRO_DE_PORTADA = "portada";

const limpiar = (valor: string | null | undefined) => String(valor ?? "").trim().toLowerCase();

/** La portada por defecto según el hosting. Cualquier cosa que no diga «clasica» sirve la nueva. */
export function portadaDelHosting(valor: string | null | undefined = process.env.PUBLIC_PORTADA): Portada {
  return limpiar(valor) === "clasica" ? "clasica" : "nueva";
}

/** ¿Es la home? `/`, y también `/en` y `/pt`, que el middleware reescribe a `/` con el idioma en un header. */
export function esLaHome(pathname: string): boolean {
  const partes = pathname.split("/").filter(Boolean);
  if (partes.length === 0) return true;
  return partes.length === 1 && (partes[0] === "en" || partes[0] === "pt");
}

/**
 * La portada que corresponde servir. El parámetro `?portada=` gana sobre el hosting para poder
 * comparar las dos desde el mismo deploy; cualquier otro valor se ignora.
 */
export function portadaElegida(
  pathname: string,
  search: string,
  hosting: string | null | undefined = process.env.PUBLIC_PORTADA
): Portada {
  if (!esLaHome(pathname)) return "nueva";
  const pedida = limpiar(new URLSearchParams(search).get(PARAMETRO_DE_PORTADA));
  if (pedida === "clasica" || pedida === "nueva") return pedida;
  return portadaDelHosting(hosting);
}
