"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { CalendarDialog } from "@/components/service-agenda/calendar-dialog";

export function ScheduleDialog({ title, route, closeHref, children }: {
  title: string; route: string; closeHref: string; children: ReactNode;
}) {
  const router = useRouter();
  return <CalendarDialog title={title} eyebrow={route} onDismiss={() => router.replace(closeHref, { scroll: false })}>
    <div className="salidas-detalle">{children}</div>
  </CalendarDialog>;
}
