"use client";

import { useId, useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import styles from "./booking-inquiry.module.css";

const copy = {
  es: {
    title: "Enviar una consulta de reserva", name: "Tu nombre", email: "Email de respuesta", message: "¿Qué viaje querés consultar?",
    send: "Enviar consulta", sending: "Enviando…", success: "Recibimos tu consulta. El equipo te va a responder por email.",
    error: "No pudimos enviar tu consulta. Revisá los campos y volvé a intentar.", limit: "Recibimos varias consultas seguidas. Volvé a intentar en unos minutos."
  },
  en: {
    title: "Send a booking inquiry", name: "Your name", email: "Reply email address", message: "Which trip are you asking about?",
    send: "Send inquiry", sending: "Sending…", success: "We received your inquiry. Our team will reply by email.",
    error: "We couldn’t send your inquiry. Check the fields and try again.", limit: "We’ve received several inquiries. Please try again in a few minutes."
  },
  pt: {
    title: "Enviar uma consulta de reserva", name: "Seu nome", email: "E-mail para resposta", message: "Sobre qual viagem você quer saber?",
    send: "Enviar consulta", sending: "Enviando…", success: "Recebemos sua consulta. Nossa equipe responderá por e-mail.",
    error: "Não foi possível enviar a consulta. Confira os campos e tente novamente.", limit: "Recebemos várias consultas seguidas. Tente novamente em alguns minutos."
  }
};

export function BookingInquiry({ locale, initialMessage = "" }: { locale: Locale; initialMessage?: string }) {
  const t = copy[locale];
  const id = useId();
  const [status, setStatus] = useState<"idle" | "sending" | "success" | "error" | "limit">("idle");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    const form = event.currentTarget;
    setStatus("sending");
    try {
      const response = await fetch("/api/booking-inquiries", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (response.ok) {
        form.reset();
        setStatus("success");
      } else {
        setStatus(response.status === 429 ? "limit" : "error");
      }
    } catch {
      setStatus("error");
    }
  }

  return (
    <details className={styles.inquiry}>
      <summary>{t.title}</summary>
      <form method="post" onSubmit={submit} onChange={() => { if (status !== "sending") setStatus("idle"); }}>
        <label htmlFor={id + "-name"}>{t.name}</label>
        <input id={id + "-name"} name="name" autoComplete="name" required maxLength={100} />
        <label htmlFor={id + "-email"}>{t.email}</label>
        <input id={id + "-email"} name="email" type="email" autoComplete="email" required maxLength={254} />
        <label htmlFor={id + "-message"}>{t.message}</label>
        <textarea id={id + "-message"} name="message" rows={3} required maxLength={1500} defaultValue={initialMessage} />
        <button className="button" disabled={status === "sending"} type="submit">{status === "sending" ? t.sending : t.send}</button>
        {status === "success" && <p role="status">{t.success}</p>}
        {(status === "error" || status === "limit") && <p role="alert">{t[status]}</p>}
      </form>
    </details>
  );
}
