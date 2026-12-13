import { horaEnSalta } from "@/lib/airport/service-order";
import type { ExcursionSheetBlock } from "@/lib/excursions/sheet";
import { ExcursionSheet } from "./excursion-sheet";
import type { ServicePrintDocument } from "./service-print-selection";

export function excursionPrintDocuments(date: string, blocks: readonly ExcursionSheetBlock[]): ServicePrintDocument[] {
  return blocks.map((block) => ({
    id: block.key,
    title: block.excursionName,
    detail: horaEnSalta(block.departureAt),
    content: <ExcursionSheet date={date} blocks={[block]} variante="guia" />
  }));
}
