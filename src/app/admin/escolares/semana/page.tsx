import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { base, schoolFilters, schoolQuery, type SchoolParams } from "../view";

// Los enlaces guardados abren el listado. Su semana solo sirve de referencia para ir al mes.
export default async function WeekPage({ searchParams }: { searchParams: Promise<SchoolParams> }) {
  await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const query = schoolQuery(schoolFilters(params));
  if (typeof params.aviso === "string") query.set("aviso", params.aviso);
  redirect(base + (query.size ? "?" + query : ""));
}
