import { calendarWeekResponse } from "@/lib/admin/weekly-calendar-response";
import { diasDeSemana } from "@/lib/school-runs/week";
import { loadBoardCalendar } from "../../board-calendar-data";
import { boardFilter } from "../../board-filter";

export async function GET(request: Request) {
  return calendarWeekResponse(request, (start, params) =>
    loadBoardCalendar(diasDeSemana(start), boardFilter(params.get("falta"))));
}
