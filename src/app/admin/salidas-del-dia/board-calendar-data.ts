import { boardForDate, loadBoardRange } from "./board-data";
import { matchesBoardFilter, type boardFilter } from "./board-filter";
import type { CalendarWeek } from "@/lib/admin/weekly-calendar";

const hour = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export async function loadBoardCalendar(dates: string[], filter: ReturnType<typeof boardFilter>): Promise<CalendarWeek> {
  const data = await loadBoardRange(dates[0], dates[dates.length - 1]);
  const days = dates.map(date => {
    const href = `/admin/salidas-del-dia?date=${date}${filter ? "&falta=" + filter : ""}`;
    const rows = boardForDate(data, date).rows.filter(row => matchesBoardFilter(row, filter));
    return {
      date, href,
      cards: rows.map(row => ({
        id: row.key, href: href + "#" + encodeURIComponent(row.key), title: row.title,
        kicker: row.at ? `${hour.format(row.at)} · ${row.atLabel}` : row.timeText ?? row.atLabel,
        details: row.programmed ? ["Programada sin pasajeros"] : [
          `${row.passengers} pax`, ...row.units.map(unit => [unit.vehicleName, unit.driverName].filter(Boolean).join(" · "))
        ],
        status: row.status ? { label: row.status } : undefined
      }))
    };
  });
  return { days };
}
