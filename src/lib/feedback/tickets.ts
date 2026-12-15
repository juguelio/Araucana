import type { FeedbackTicketStatus, Prisma } from "@prisma/client";
import { isAdminRole, type AppRole } from "@/lib/auth/roles";

export const feedbackPath = "/admin/mejoras";

export const feedbackStatuses = ["NEW", "IN_REVIEW", "REOPENED", "VALIDATION", "APPROVED", "DISMISSED"] as const;

export const feedbackStatusLabels: Record<FeedbackTicketStatus, string> = {
  NEW: "Nuevo",
  IN_REVIEW: "En desarrollo",
  REOPENED: "Reabierto",
  VALIDATION: "Por validar",
  APPROVED: "Cerrado",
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

export const priorities = ["Crítica", "Alta", "Media", "Baja"] as const;
export const categories = ["Error", "Mejora", "Nueva funcionalidad", "Consulta"] as const;
export const reminder = "Hace 48 horas que tenés una solución por validar";
export const ticketNumber = (n: number) => "#" + String(n).padStart(3, "0");

type Participant = { id: string; role: AppRole };
type Assignment = { status: FeedbackTicketStatus; authorId: string; developerId: string | null };

export function inbox(user: Participant): Prisma.FeedbackTicketWhereInput {
  const validation = { status: "VALIDATION", authorId: user.id } as const;
  return isAdminRole(user.role) ? { OR: [
    validation, { status: { in: ["IN_REVIEW", "REOPENED"] }, developerId: user.id }
  ] } : validation;
}

export function responsible(ticket: Assignment & { authorName: string; developerName: string | null }) {
  if (ticket.status === "VALIDATION") return ticket.authorName;
  if (ticket.status === "APPROVED" || ticket.status === "DISMISSED") return "Sin tareas pendientes";
  return ticket.developerName ?? "Sin asignar";
}

export function permissions(t: Assignment, user: Participant) {
  const admin = isAdminRole(user.role);
  const working = t.status === "IN_REVIEW" || t.status === "REOPENED";
  const open = working || t.status === "NEW";
  return {
    assign: admin && open,
    resolve: admin && working && t.developerId === user.id,
    dismiss: admin && open,
    validate: t.status === "VALIDATION" && user.id === t.authorId,
    prioritize: admin && open,
    edit: open && (admin || user.id === t.authorId)
  };
}
