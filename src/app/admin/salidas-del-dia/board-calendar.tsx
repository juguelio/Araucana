import { MonthlyCalendar } from "@/components/monthly-calendar/monthly-calendar";
import { WeeklyCalendar } from "@/components/weekly-calendar/weekly-calendar";
import { calendarMonth, weekFocus } from "@/lib/admin/monthly-calendar";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { diasDeSemana, lunesDe } from "@/lib/school-runs/week";
import { BoardViews } from "./board-views";
import { loadBoardCalendar } from "./board-calendar-data";
import type { boardFilter } from "./board-filter";

const path = "/admin/salidas-del-dia";

export async function BoardCalendar({ view, date, today, week, month, filter }: {
  view: "semana" | "mes"; date: string; today: string; week?: string; month?: string; filter: ReturnType<typeof boardFilter>;
}) {
  if (view === "mes") {
    const period = calendarMonth(month ?? date.slice(0, 7), today, date);
    const { days } = await loadBoardCalendar(period.days, filter);
    return <>
      <BoardViews dateKey={period.selected} active="mes" />
      <MonthlyCalendar month={period} today={today} path={path} filters={{ vista: "mes", ...(filter ? { falta: filter } : {}) }}
        singular="salida" plural="salidas" days={days.map(day => ({
          date: day.date, href: day.href!, titles: day.cards.map(card => `${card.kicker} · ${card.title}`)
        }))} />
    </>;
  }
  const start = calendarWeekStart(week) ?? lunesDe(date);
  const initial = await loadBoardCalendar(diasDeSemana(start), filter);
  const dataUrl = path + "/semana/datos" + (filter ? "?falta=" + filter : "");
  return <>
    <BoardViews dateKey={weekFocus(start, today, date)} active="semana" />
    <WeeklyCalendar key={start + dataUrl} compact start={start} today={today} initial={initial} dataUrl={dataUrl}
      label="Calendario semanal de salidas" singular="salida" plural="salidas" empty="Sin salidas" />
  </>;
}
