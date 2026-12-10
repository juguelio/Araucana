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
