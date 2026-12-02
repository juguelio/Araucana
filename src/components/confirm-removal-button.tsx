"use client";

import { useSyncExternalStore, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function ConfirmRemovalButton({
  question, onClick, disabled, type = "submit", ...props
}: ComponentProps<"button"> & { question: string }) {
  const { pending } = useFormStatus();
  // A server-rendered submit button must wait until its confirmation handler is available.
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  return (
    <button {...props} type={type} disabled={!ready || pending || disabled} onClick={(event) => {
      if (window.confirm(question)) onClick?.(event);
      else event.preventDefault();
    }} />
  );
}
