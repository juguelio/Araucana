"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { CalendarDialog } from "@/components/service-agenda/calendar-dialog";

export function EmployeeDialog({ closeHref, ...props }: Omit<ComponentProps<typeof CalendarDialog>, "onDismiss" | "dialogRef"> & {
  closeHref: string;
}) {
  const router = useRouter();
  return <CalendarDialog {...props} onDismiss={() => router.replace(closeHref, { scroll: false })} />;
}

export function AddEmployeeDayButton({ href }: { href: string }) {
  const router = useRouter();
  return <button type="button" className="button" aria-haspopup="dialog"
    onClick={() => router.push(href, { scroll: false })}>Agregar jornada</button>;
}
