"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { RowModal } from "../reservas/row-modal";

const CloseAgencyModal = createContext<(() => void) | undefined>(undefined);
export const useCloseAgencyModal = () => useContext(CloseAgencyModal);

export function AgencyModal({ label, agency, primary, children }: {
  label: string; agency: string; primary?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <RowModal triggerDisabled={!ready} open={open} onOpenChange={setOpen} trigger={label} triggerLabel={label}
    title={label} eyebrow={agency} modalClassName="agencia-modal" triggerClassName={primary ? "button" : "ghost-button"}>
    <CloseAgencyModal.Provider value={() => setOpen(false)}>{children}</CloseAgencyModal.Provider>
  </RowModal>;
}
