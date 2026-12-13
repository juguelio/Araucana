import { isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken, getTokenFromRequest } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { feedbackContentTypes, feedbackFileResponse, feedbackPrivateHeaders } from "@/lib/feedback/storage";
import { feedbackScope } from "@/lib/feedback/tickets";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  const user = await getAppUserFromToken(getTokenFromRequest(request));
  if (!user) return new Response(null, { status: 401, headers: feedbackPrivateHeaders });
  if (!user.isActive || !isOfficeRole(user.role)) return new Response(null, { status: 403, headers: feedbackPrivateHeaders });

  const { id, imageId } = await params;
  const image = await prisma.feedbackImage.findFirst({
    where: { id: imageId, comment: { ticket: { id, ...feedbackScope(user) } } },
    select: { fileName: true, storageKey: true }
  });
  if (!image) return new Response(null, { status: 404, headers: feedbackPrivateHeaders });
  return feedbackFileResponse({ ...image, contentType: feedbackContentTypes.webp });
}
