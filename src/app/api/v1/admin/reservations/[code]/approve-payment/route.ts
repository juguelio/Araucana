import { NextResponse } from "next/server";
import { approveAdminApiReservationPayment } from "@/lib/admin/api";
import { BookingError } from "@/lib/booking/repository";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { readJsonBody, requireAdminApi } from "../../../_utils";

type RouteContext = {
  params: Promise<{ code: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await requireAdminApi(request);
    const { code } = await context.params;
    const json = request.headers.get("content-type")?.includes("application/json");
    const payload = json && request.body ? await readJsonBody(request) : undefined;
    return NextResponse.json({ reservation: await approveAdminApiReservationPayment(code, actor, payload) });
  } catch (error) {
    if (error instanceof BookingError) {
      const status = ["RESERVATION_NOT_FOUND", "PAYMENT_NOT_FOUND"].includes(error.code) ? 404 : error.code === "INVALID_AMOUNT" ? 400 : 409;
      return jsonError(error.code, error.message, status);
    }
    return handleApiError(error);
  }
}
