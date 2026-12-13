import { getAppUserFromToken, getTokenFromRequest } from "@/lib/auth/service";
import type { AppRole } from "@/lib/auth/roles";

export type EventFact = { label: string; value: string; href?: string };
export type DayPlan = { places: string[]; vehicles: string[] };
export type CalendarEvent = {
  title: string;
  category: string;
  editLabel?: "Editar viaje" | "Editar servicio" | "Editar salida";
  recordLabel?: string;
  actions?: { label: string; href: string; kind?: "reservation"; disabledReason?: string | null }[];
  status: string;
  statusKey: string;
  date: string;
  time: string;
  passengers?: number | null;
  contact?: string | null;
  phone?: string | null;
  notes?: string | null;
  alerts: { label: string; text: string }[];
  itinerary?: { title: string; schedule: string; stops: string[]; description: string }[];
  dailyPlan?: { selected: string; days: (DayPlan & { date: string })[]; assignTripId?: string };
  crew: { vehicle: string; driver: string; coDriver?: string; window?: string }[];
  assignment?: { kind: "ESPECIAL" | "CONCESION" | "RUTA" | "CHAPELCO" | "AEROPUERTO"; day?: string; id: string; trigger: string };
  companion?: string | null;
  sections: { title: string; rows: EventFact[]; collapsible?: boolean }[];
};

export const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

/** Cada ficha se consulta al abrir el evento, con los mismos permisos que su página. */
export async function calendarEventResponse(
  request: Request,
  canAccess: (role: string) => boolean,
  read: (role: AppRole) => Promise<CalendarEvent | null>
) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await getAppUserFromToken(getTokenFromRequest(request));
  if (!user?.isActive || !canAccess(user.role)) {
    return Response.json({ error: "No autorizado" }, { status: 403, headers });
  }
  const event = await read(user.role);
  return event ? Response.json(event, { headers }) :
    Response.json({ error: "El servicio ya no está disponible." }, { status: 404, headers });
}
