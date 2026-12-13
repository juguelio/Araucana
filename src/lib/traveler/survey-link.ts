export function validInvitation(value: unknown): string | null {
  return typeof value === "string" && /^c[a-z0-9]{24}$/.test(value) ? value : null;
}
export function surveyHistoryPath(invitation?: string | null) {
  const id = validInvitation(invitation);
  return "/mis-viajes?vista=historial" + (id ? "&invitacion=" + id : "");
}
