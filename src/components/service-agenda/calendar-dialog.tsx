"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import month from "./month.module.css";
import styles from "./event-dialog.module.css";

const paths = {
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  people: "M15 20v-1.5A4.5 4.5 0 0 0 10.5 14h-4A4.5 4.5 0 0 0 2 18.5V20M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a4.5 4.5 0 0 1 4 4.5v1",
  edit: "m16 4 4 4M4 20l4.7-1L21 6.7a1.5 1.5 0 0 0 0-2.1l-1.6-1.6a1.5 1.5 0 0 0-2.1 0L5 15.3Z",
  close: "M6 6l12 12M18 6 6 18"
};

export function CalendarDialogIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function CalendarDialog({ title, eyebrow, footer, children, dialogRef, onDismiss }: {
  title: string; eyebrow: ReactNode; footer?: ReactNode; children: ReactNode;
  dialogRef?: RefObject<HTMLDialogElement | null>; onDismiss: () => void;
}) {
  const ownRef = useRef<HTMLDialogElement>(null);
  const dialog = dialogRef ?? ownRef;
  const headingId = useId();

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, [dialog]);

  function close() {
    dialog.current?.close();
    onDismiss();
  }

  return <dialog ref={dialog} aria-labelledby={headingId} className={styles.dialog}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className={styles.panel}>
      <header className={month.month}>
        <div>
          <div className={styles.eyebrow}>{eyebrow}</div>
          <h2 id={headingId}>{title}</h2>
        </div>
        <button className={styles.close} type="button" aria-label="Cerrar" onClick={close}><CalendarDialogIcon name="close" /></button>
      </header>
      <div className={styles.content}>{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  </dialog>;
}
