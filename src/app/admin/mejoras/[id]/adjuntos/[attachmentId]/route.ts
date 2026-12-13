import { isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken, getTokenFromRequest } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { feedbackFileResponse, feedbackPrivateHeaders } from "@/lib/feedback/storage";
import { feedbackScope } from "@/lib/feedback/tickets";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  const user = await getAppUserFromToken(getTokenFromRequest(request));
  if (!user) return new Response(null, { status: 401, headers: feedbackPrivateHeaders });
  if (!user.isActive || !isOfficeRole(user.role)) return new Response(null, { status: 403, headers: feedbackPrivateHeaders });

  const { id, attachmentId } = await params;
  const attachment = await prisma.feedbackAttachment.findFirst({
    where: { id: attachmentId, ticket: { id, ...feedbackScope(user) } },
    select: { fileName: true, contentType: true, storageKey: true }
  });
  if (!attachment) return new Response(null, { status: 404, headers: feedbackPrivateHeaders });
  return feedbackFileResponse(attachment);
}
