export type EmployeeImportPreview = {
  people: { key: string; name: string; count: number; match: string; linked: boolean }[];
  employees: { id: string; name: string; roleLabel: string; email: string | null }[];
  periods: string[];
  skipped: { unnamed: number; date: number; activity: number; conflicting: number };
  ambiguousNames: string[];
};

export type EmployeeImportState = {
  preview?: EmployeeImportPreview;
  message?: string;
};
