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
 * El valor por defecto es Esri (World Street Map), que responde sin clave. **No usar CARTO**: su capa
 * `light_all` pasó a exigir clave y, sin ella, devuelve mosaicos en blanco con un «API KEY REQUIRED»
 * repetido encima (lo comprobamos en el navegador; el mapa queda tapado de agua). Si mañana se contrata un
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
  url: process.env.NEXT_PUBLIC_MAP_TILES_URL?.trim()
    || "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  attribution: process.env.NEXT_PUBLIC_MAP_TILES_ATTRIBUTION?.trim()
    || 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> — Source: Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19,
  /** Si el proveedor reparte entre subdominios con `{s}`; si no lo usa, el parámetro no molesta. */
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
