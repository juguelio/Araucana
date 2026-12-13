import { isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken, getTokenFromRequest } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { readFeedbackImage } from "@/lib/feedback/images";
import { feedbackScope } from "@/lib/feedback/tickets";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  const user = await getAppUserFromToken(getTokenFromRequest(request));
  if (!user) return new Response(null, { status: 401, headers: privateHeaders });
  if (!user.isActive || !isOfficeRole(user.role)) return new Response(null, { status: 403, headers: privateHeaders });

  const { id, imageId } = await params;
  const image = await prisma.feedbackImage.findFirst({
    where: { id: imageId, comment: { ticket: { id, ...feedbackScope(user) } } },
    select: { fileName: true, storageKey: true }
  });
  if (!image) return new Response(null, { status: 404, headers: privateHeaders });

  const body = await readFeedbackImage(image.storageKey);
  if (!body) return new Response(null, { status: 404, headers: privateHeaders });
  const fileName = encodeURIComponent(image.fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return new Response(body, {
    headers: {
      ...privateHeaders,
      "Content-Type": "image/webp",
      "Content-Disposition": `inline; filename*=UTF-8''${fileName}`
    }
  });
}
