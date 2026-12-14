import type { Map as Mapa, TileLayer } from "leaflet";

/**
 * Las teselas de los mapas, en un solo lugar.
 *
 * Hasta ahora cada componente pedía `tile.openstreetmap.org` directo desde el navegador. OpenStreetMap
 * no permite ese uso: sus servidores son de voluntarios y bloquean por política de uso, con un
 * «403 Access blocked» repetido en cada mosaico (le pasó a La Araucana el 13-dic y se ve en el panel).
 * La atribución obligatoria tampoco se cumple sólo con el cartel: hace falta un proveedor que acepte
 * que una app pida sus teselas.
 *
 * El valor por defecto es CARTO, que sirve teselas por HTTPS sin clave. Si mañana se contrata un
 * proveedor con clave o se montan teselas propias, se cambia por variables de entorno y **no hay que
 * tocar ningún componente**:
 *
 *   NEXT_PUBLIC_MAP_TILES_URL=https://…/{z}/{x}/{y}.png
 *   NEXT_PUBLIC_MAP_TILES_ATTRIBUTION=© …
 *
 * Son NEXT_PUBLIC_ a propósito: el mapa corre en el navegador y Next incrusta el valor al compilar,
 * así que cambiarlas pide un deploy nuevo (no alcanza con reiniciar el proceso).
 */
export const TESELAS = {
  url: process.env.NEXT_PUBLIC_MAP_TILES_URL?.trim() || "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
  attribution: process.env.NEXT_PUBLIC_MAP_TILES_ATTRIBUTION?.trim()
    || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  maxZoom: 19,
  /** CARTO reparte entre a-d; si el proveedor no usa `{s}`, el parámetro no molesta. */
  subdomains: "abcd"
} as const;

/**
 * Agrega la capa de teselas a un mapa y la devuelve, para poder colgarle `tileerror` y `tileload`.
 *
 * Recibe el objeto `L` ya importado en vez de importar Leaflet acá: los componentes lo cargan dentro
 * del `useEffect` (`await import("leaflet")`), y así el mapa sigue sin entrar en el bundle del servidor.
 */
export function agregarTeselas(L: { tileLayer: typeof import("leaflet").tileLayer }, mapa: Mapa): TileLayer {
  return L.tileLayer(TESELAS.url, {
    attribution: TESELAS.attribution,
    maxZoom: TESELAS.maxZoom,
    subdomains: TESELAS.subdomains
  }).addTo(mapa);
}
