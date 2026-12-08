import { TAX_CONDITIONS } from "./referral-clients";

/**
 * Carga masiva de datos fiscales de agencias, pegada desde el Excel del contador.
 *
 * Las 34 agencias existen desde las reservas, pero sólo una tenía CUIT: cargarlas de a una desde
 * Clientes era media tarde. El contador ya tiene la planilla con razón social y CUIT; acá se pega tal
 * cual sale de Excel (columnas separadas por tabulación o punto y coma) y se aplica de una.
 *
 * Formato por línea: `Agencia ; CUIT ; Razón social ; Condición IVA`, con lo que haya. La condición
 * es opcional; el CUIT, si viene, tiene que tener 11 dígitos — un CUIT mal copiado es peor que no
 * tenerlo, porque termina en una factura rechazada.
 */

export type FilaFiscal = {
  /** El nombre tal como está en la planilla. Se empareja con la agencia por nombre (trim + mayúsculas). */
  agencia: string;
  cuit: string | null;
  legalName: string | null;
  taxCondition: string | null;
};

export type ErrorFiscal = { linea: number; texto: string; motivo: string };

export type FiscalBulk = {
  filas: FilaFiscal[];
  errores: ErrorFiscal[];
};

const SIN_ACENTOS = (valor: string) => valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** «30714721069» → «30-71472106-9». Devuelve `null` si no son 11 dígitos. */
export function normalizarCuit(valor: string): string | null {
  const digitos = valor.replace(/\D/g, "");
  if (digitos.length !== 11) return null;
  return `${digitos.slice(0, 2)}-${digitos.slice(2, 10)}-${digitos.slice(10)}`;
}

/** «monotributo » → «Monotributo». Una condición que no está en la lista se rechaza (no se inventa). */
export function normalizarCondicion(valor: string): string | null {
  const buscado = SIN_ACENTOS(valor).trim().toLowerCase();
  if (!buscado) return null;
  return TAX_CONDITIONS.find((condicion) => SIN_ACENTOS(condicion).toLowerCase() === buscado) ?? null;
}

const esEncabezado = (celdas: string[]) => {
  const junto = SIN_ACENTOS(celdas.join(" ")).toLowerCase();
  return junto.includes("cuit") && /agencia|nombre|cliente|raz/.test(junto);
};

export function parsearDatosFiscales(texto: string): FiscalBulk {
  const filas: FilaFiscal[] = [];
  const errores: ErrorFiscal[] = [];
  const vistos = new Set<string>();

  texto.split(/\r?\n/).forEach((cruda, indice) => {
    const linea = indice + 1;
    if (!cruda.trim()) return;
    const celdas = cruda.split(cruda.includes("\t") ? "\t" : ";").map((celda) => celda.trim());
    if (esEncabezado(celdas)) return;

    const [agencia = "", cuitCrudo = "", razon = "", condicionCruda = ""] = celdas;
    if (!agencia) {
      errores.push({ linea, texto: cruda, motivo: "Falta el nombre de la agencia." });
      return;
    }
    const clave = agencia.toLowerCase();
    if (vistos.has(clave)) {
      errores.push({ linea, texto: cruda, motivo: `«${agencia}» aparece dos veces.` });
      return;
    }

    const cuit = cuitCrudo ? normalizarCuit(cuitCrudo) : null;
    if (cuitCrudo && !cuit) {
      errores.push({ linea, texto: cruda, motivo: `El CUIT «${cuitCrudo}» no tiene 11 dígitos.` });
      return;
    }

    const taxCondition = condicionCruda ? normalizarCondicion(condicionCruda) : null;
    if (condicionCruda && !taxCondition) {
      errores.push({
        linea,
        texto: cruda,
        motivo: `«${condicionCruda}» no es una condición válida (${TAX_CONDITIONS.join(", ")}).`
      });
      return;
    }

    if (!cuit && !razon && !taxCondition) {
      errores.push({ linea, texto: cruda, motivo: "No trae CUIT, razón social ni condición." });
      return;
    }

    vistos.add(clave);
    filas.push({ agencia, cuit, legalName: razon || null, taxCondition });
  });

  return { filas, errores };
}
