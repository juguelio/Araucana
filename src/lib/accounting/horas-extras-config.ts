/**
 * Configuración de horas extras (8-dic) y las horas del mes de cada chofer.
 *
 * La configuración vive en `AppSetting` (JSON), como el IVA informativo: no hace falta migración y
 * cada cambio queda en la auditoría. Las cuentas están en `horas-de-choferes.ts` (puro).
 */
import { prisma } from "@/lib/db/prisma";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { getSetting, setSetting } from "@/lib/settings/app-settings";
import { cargarJornada } from "@/lib/operations/cargar-jornada";
import { horasDeChoferes, leerConfigHorasExtras, type ConfigHorasExtras, type HorasDelMes } from "./horas-de-choferes";

export const HORAS_EXTRAS_SETTING = "accounting.horas-extras";

export async function getConfigHorasExtras(): Promise<ConfigHorasExtras> {
  return leerConfigHorasExtras(await getSetting(HORAS_EXTRAS_SETTING));
}

const describir = (config: ConfigHorasExtras) => [
  config.criterio == null ? "viajes largos sin definir (de punta a punta)"
    : config.criterio.modo === "punta-a-punta" ? "viajes largos de punta a punta"
      : `viajes largos con tope de ${config.criterio.topeHoras} h por día`,
  `extras desde ${config.umbralDiario} h por día`,
  config.divisorMensual && config.recargoPct != null
    ? `valor hora = sueldo / ${config.divisorMensual}, recargo ${config.recargoPct} %`
    : "sin valor hora (sólo horas)"
].join(" · ");

export async function setConfigHorasExtras(config: ConfigHorasExtras, actor?: AuditActor | null) {
  const anterior = await getConfigHorasExtras();
  await setSetting(HORAS_EXTRAS_SETTING, JSON.stringify(config), actor?.email ?? null);
  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: HORAS_EXTRAS_SETTING,
      entityLabel: "Horas extras",
      summary: `Horas extras: ${describir(config)}.`,
      changes: { configuracion: { before: describir(anterior), after: describir(config) } }
    });
  });
}

/** El primer y el último día (AAAA-MM-DD) de un mes «AAAA-MM». */
export function diasDelMes(mes: string): { desde: string; hasta: string } {
  const [anio, numero] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

/** Las horas de cada chofer en el mes, con todos los servicios de la Jornada. */
export async function horasExtrasDelMes(mes: string): Promise<{ config: ConfigHorasExtras; choferes: HorasDelMes[] }> {
  const { desde, hasta } = diasDelMes(mes);
  const [config, servicios] = await Promise.all([getConfigHorasExtras(), cargarJornada(desde, hasta)]);
  return { config, choferes: horasDeChoferes(servicios, config, desde, hasta) };
}
