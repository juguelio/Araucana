import * as XLSX from "xlsx";
import type { DestinoBpn, MonedaHaberes } from "./haberes";

const columnas = ["CBU destino (22 números)", "Cuit destino (11 números)", "Nombre destino", "Importe (#0.00)",
  "Moneda (ARS/USD)", "Referencia", "Fecha (dd/mm/aaaa)"];
const ayuda = [
  ["Columna", "Formato"], ["CBU destino", "Texto de 22 números"], ["CUIT destino", "Texto de 11 números"],
  ["Nombre destino", "Nombre y apellido o razón social del destinatario"],
  ["Importe", "Numérico con dos decimales, sin signo de moneda"], ["Moneda", "ARS o USD"],
  ["Referencia", "Referencia del período de acreditación"],
  ["Fecha acreditación", "Día hábil posterior al alta del archivo, en formato dd/mm/aaaa."],
  [], ["", "Cargar el archivo antes de las 20.00 hs."]
];

export function archivoBpn(filas: (DestinoBpn & { bpnCents: number })[], moneda: MonedaHaberes, referencia: string, fecha: string) {
  const diaExcel = (Date.parse(fecha + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 86400000;
  const hoja = XLSX.utils.aoa_to_sheet([columnas, ...filas.map(f => [
    f.cbu, f.cuit, f.destinationName, f.bpnCents / 100, moneda, referencia, diaExcel
  ])]);
  filas.forEach((_, i) => {
    hoja["D" + (i + 2)].z = "0.00";
    hoja["G" + (i + 2)].z = "[$-2C0A]dd/mm/yyyy";
  });
  hoja["!cols"] = [26, 18, 40, 18, 20, 26, 24].map(wch => ({ wch }));
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, "Pago de haberes");
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(ayuda), "AYUDA");
  const bytes: Buffer = XLSX.write(libro, { type: "buffer", bookType: "biff8" });
  // Leer el binario que efectivamente se entrega detecta cambios de tipos, moneda o precisión.
  const salida = XLSX.read(bytes, { type: "buffer" }).Sheets["Pago de haberes"];
  const leidas = XLSX.utils.sheet_to_json<unknown[]>(salida, { header: 1 }).slice(1);
  if (leidas.length !== filas.length || leidas.some((r, i) => r[0] !== filas[i].cbu || r[1] !== filas[i].cuit ||
    r[2] !== filas[i].destinationName || typeof r[3] !== "number" || Math.round(r[3] * 100) !== filas[i].bpnCents ||
    r[4] !== moneda || r[5] !== referencia || r[6] !== diaExcel)) throw new Error("El archivo BPN no coincide con el lote.");
  return new Uint8Array(bytes);
}
