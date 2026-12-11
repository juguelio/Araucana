import { getAppUserFromToken } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await getAppUserFromToken();
  if (!user) return new Response(null, { status: 401, headers });

  const photo = await prisma.userProfilePhoto.findUnique({
    where: { userId: user.id },
    select: { image: true }
  });
  if (!photo) return new Response(null, { status: 404, headers });

  return new Response(photo.image, {
    headers: { ...headers, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" }
  });
}
