import { cache } from "react";
import { prisma } from "@/lib/db/prisma";

export const getProfilePhotoVersion = cache(async (userId: string) => {
  const photo = await prisma.userProfilePhoto.findUnique({
    where: { userId },
    select: { updatedAt: true }
  });
  return photo?.updatedAt.getTime();
});
