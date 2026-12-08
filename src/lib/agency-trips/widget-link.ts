export const widgetGrantMessage = "araucana.agencia.autorizada";

export function widgetAuthorizationPath(id: string | null | undefined) {
  return id && /^c[a-z0-9]{24}$/.test(id) ? `/agencias/widget/${id}/autorizar` : null;
}
