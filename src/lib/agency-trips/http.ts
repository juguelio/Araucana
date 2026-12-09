import { NextResponse } from "next/server";
import type { z } from "zod";
import { ApiError, handleApiError } from "@/lib/api/responses";
import { requireAgencyAccess, type AgencyAccess } from "./access";

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = Object.fromEntries(result.error.issues.map(issue => [issue.path.join(".") || "datos", issue.message]));
  throw new ApiError("DATOS_INVALIDOS", "Revisá los datos del viaje.", 400, fields);
}

export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let data: unknown;
  try { data = await request.json(); } catch { throw new ApiError("JSON_INVALIDO", "Enviá un cuerpo JSON válido.", 400); }
  return validate(schema, data);
}

type Result = { data: unknown; status?: number };

export async function privateResponse(operation: () => Promise<Result>) {
  let response: NextResponse;
  try {
    const { data, status = 200 } = await operation();
    response = NextResponse.json(data, { status });
  } catch (error) { response = handleApiError(error); }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function agencyResponse(request: Request, operation: (access: AgencyAccess) => Promise<Result>) {
  return privateResponse(async () => operation(await requireAgencyAccess(request)));
}
