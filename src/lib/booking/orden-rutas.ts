// Orden de las tarjetas de «Elegí tu viaje» (pedido de Jugue, 11-dic): por tramo del corredor y, en cada
// tramo, la ida seguida de su vuelta: SMA→Traful, Traful→SMA, Traful→VLA, VLA→Traful.
// Los lugares fuera del corredor van al final, en el orden que traiga el catálogo.
const CORREDOR = ["san martin", "traful", "angostura"];

function normalizar(lugar: string) {
  return lugar.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function posicionEnCorredor(lugar: string): number | null {
  const texto = normalizar(lugar);
  const indice = CORREDOR.findIndex((clave) => texto.includes(clave));
  return indice === -1 ? null : indice;
}

type Tramo = { from: string; to: string };

export function ordenarRutasPorCorredor<T>(rutas: T[], tramo: (item: T) => Tramo = (item) => item as unknown as Tramo): T[] {
  const clave = (ruta: T, indice: number) => {
    const desde = posicionEnCorredor(tramo(ruta).from);
    const hacia = posicionEnCorredor(tramo(ruta).to);
    if (desde === null || hacia === null || desde === hacia) return [1, 0, 0, 0, indice];
    // Tramo más cercano a San Martín primero; dentro del tramo, la ida (se aleja de SMA) antes que la vuelta.
    return [0, Math.max(desde, hacia), Math.min(desde, hacia), desde < hacia ? 0 : 1, indice];
  };
  return rutas
    .map((ruta, indice) => ({ ruta, orden: clave(ruta, indice) }))
    .sort((a, b) => {
      for (let i = 0; i < a.orden.length; i++) if (a.orden[i] !== b.orden[i]) return a.orden[i] - b.orden[i];
      return 0;
    })
    .map((item) => item.ruta);
}
