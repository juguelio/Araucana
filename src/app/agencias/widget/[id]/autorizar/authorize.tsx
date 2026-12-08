"use client";

import { useState, useTransition } from "react";
import { widgetGrantMessage } from "@/lib/agency-trips/widget-link";
import { authorizeWidget } from "./action";

export function AuthorizeWidget({ id }: { id: string }) {
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  function authorize() {
    if (!window.opener) { setMessage("Ya ingresaste a Araucana. Volvé al widget y tocá «Ingresar con Araucana» para completar la autorización."); return; }
    start(async () => {
      try {
        const result = await authorizeWidget(id);
        if (!result.grant) { setMessage(result.error ?? "Volvé a ingresar."); return; }
        window.opener.postMessage({ type: widgetGrantMessage, id, grant: result.grant }, window.location.origin);
        window.close();
      } catch { setMessage("No se pudo autorizar el acceso. Intentá otra vez."); }
    });
  }
  return <><button className="button" type="button" onClick={authorize} disabled={pending}>Autorizar widget</button>
    <p role="status">{message}</p></>;
}
