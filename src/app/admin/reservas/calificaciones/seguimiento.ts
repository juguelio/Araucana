import type { Prisma } from "@prisma/client";
import { reviewFields } from "@/lib/traveler/reviews";

export const necesitaSeguimiento: Prisma.TripReviewWhereInput = {
  OR: reviewFields.map(({ key }) => ({ [key]: { lte: 2 } }))
};
