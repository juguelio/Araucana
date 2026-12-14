"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { iniciarPagoOnlineAction } from "./actions";

/**
 * «Pagá con tarjeta» en la reserva pendiente: lleva al checkout de Payway. Con `?pagar=1` (recién
 * reservada) arranca solo; al volver con `?pago=volvio` espera la confirmación, que llega por el aviso de
 * Payway y la consulta del servidor, nunca por la URL.
 */
export function PagoOnline({ code, total, reservas, autoStart, vuelta }: {
  code: string; total: string; reservas: number; autoStart: boolean; vuelta: "volvio" | "cancelado" | null;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [yendo, startTransition] = useTransition();
  const [intentos, setIntentos] = useState(0);
  const arranco = useRef(false);

  function pagar() {
    setError("");
    startTransition(async () => {
      const resultado = await iniciarPagoOnlineAction(code);
      if (resultado.url) window.location.assign(resultado.url);
      else setError(resultado.error ?? "No pudimos abrir el pago.");
    });
  }

  useEffect(() => {
    if (!autoStart || arranco.current || vuelta) return;
    arranco.current = true;
    pagar();
    // Sólo al entrar recién reservada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Volvió de Payway y la reserva sigue pendiente: se vuelve a mirar cada 3 s, hasta un minuto.
  const esperando = vuelta === "volvio" && intentos < 20;
  useEffect(() => {
    if (!esperando) return;
    const reloj = setTimeout(() => { setIntentos((n) => n + 1); router.refresh(); }, 3000);
    return () => clearTimeout(reloj);
  }, [esperando, intentos, router]);

  const dos = reservas > 1;
  return (
    <section className="plain-card rp-pago-online" id="pagar" aria-live="polite">
      {vuelta === "volvio" ? (
        <>
          <p className="eyebrow">Pago con tarjeta</p>
          <h2 className="route-title">{esperando ? "Estamos confirmando tu pago…" : "Todavía no nos llegó la confirmación"}</h2>
          <p className="muted">{esperando
            ? "Payway nos avisa en unos segundos. No cierres esta página: se actualiza sola."
            : "Si ya pagaste, la reserva se confirma sola en unos minutos y te llega el email. Si no, podés intentar de nuevo."}</p>
        </>
      ) : (
        <>
          <p className="eyebrow">{vuelta === "cancelado" ? "El pago no se completó" : "Pagá online"}</p>
          <h2 className="route-title">{dos ? `Pagá ${total} por los dos tramos` : `Pagá ${total} con tarjeta`}</h2>
          <p className="muted">
            Te llevamos a la página segura de Payway. Al volver, la reserva queda confirmada y te llega el
            comprobante por email{dos ? ". Se paga la ida y la vuelta juntas." : "."}
          </p>
        </>
      )}
      {error ? <p className="form-alert error" role="alert">{error}</p> : null}
      {!esperando ? (
        <div className="form-actions">
          <button className="button" type="button" onClick={pagar} disabled={yendo}>
            {yendo ? "Abriendo Payway…" : vuelta ? "Intentar el pago de nuevo" : `Pagar ${total} con Payway`}
          </button>
          <a className="ghost-button" href="#pago">Prefiero pagar por transferencia</a>
        </div>
      ) : null}
    </section>
  );
}
