export const listPeriods = {
  todos: "Todos",
  pasados: "Pasados",
  hoy: "Hoy",
  proximos: "Próximos"
} as const;

export type ListPeriod = keyof typeof listPeriods;

export function readListPeriod(value: string): ListPeriod {
  return Object.hasOwn(listPeriods, value) ? value as ListPeriod : "todos";
}
