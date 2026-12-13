import type { FeedbackTicketStatus, Prisma } from "@prisma/client";
import { isAdminRole, type AppRole } from "@/lib/auth/roles";

export const feedbackPath = "/admin/mejoras";

export const feedbackStatuses = ["NEW", "IN_REVIEW", "APPROVED", "DISMISSED"] as const;

export const feedbackStatusLabels: Record<FeedbackTicketStatus, string> = {
  NEW: "Nuevo",
  IN_REVIEW: "En revisión",
  APPROVED: "Aprobado",
  DISMISSED: "Descartado"
};

export const feedbackTitleLimit = 160;
export const feedbackTextLimit = 5000;
export const feedbackLinksLimit = 5;
export const feedbackFilesLimit = 5;
export const feedbackFilesTotalMB = 4;

export function feedbackFileSizeError(files: readonly Pick<File, "size">[]) {
  if (files.some((file) => file.size === 0)) return "Uno de los archivos está vacío. Volvé a elegirlo.";
  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  if (files.length > feedbackFilesLimit || total > feedbackFilesTotalMB * 1024 * 1024) {
    return `Elegí hasta ${feedbackFilesLimit} archivos que pesen ${feedbackFilesTotalMB} MB en total como máximo.`;
  }
  return null;
}

export function feedbackTicketPath(id: string) {
  return `${feedbackPath}/${encodeURIComponent(id)}`;
}

export function normalizeFeedbackSourcePath(value: string) {
  if (!value.startsWith("/") || value.startsWith("//") || value.length > 8192 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const origin = "https://araucana.invalid";
  if (!URL.canParse(value, origin)) return null;
  const url = new URL(value, origin);
  if (url.origin !== origin || url.pathname.startsWith("//")) return null;
  return url.pathname + url.search + url.hash;
}

export function feedbackScope(user: { id: string; role: AppRole }): Prisma.FeedbackTicketWhereInput {
  if (isAdminRole(user.role)) return {};
  return { authorId: user.role === "SECRETARY" ? user.id : { in: [] } };
}

export function feedbackAuthorName(user: { name: string | null; email: string }) {
  return user.name?.trim() || user.email;
}
