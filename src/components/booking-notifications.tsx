"use client";

import Link from "next/link";
import { Icono } from "@/app/admin/contabilidad/caja/presentacion";
import { createPortal } from "react-dom";
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import type { BookingNotice, BookingNoticeFeed } from "@/lib/booking/notices";
import { feedbackTicketPath } from "@/lib/feedback/tickets";
import { usePanelAvisos } from "./use-panel-avisos";
import { useBookingChime } from "./use-booking-chime";
import styles from "./booking-notifications.module.css";

const endpoint = "/api/admin/booking-notices";
const dateFormat = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
});

// Los pictogramas de servicio y sus proporciones son los de Caja.
const symbols = {
  airport: { title: "Reserva de aeropuerto", icon: "aeropuerto" },
  bus: { title: "Reserva de transporte público", icon: "publico" },
  chapelco: { title: "Reserva de Chapelco", icon: "excursiones" },
  feedback: { title: "Nuevo ticket de mejora", icon: "detalle" },
  inquiry: { title: "Consulta web", icon: "consulta" },
  reservation: { title: "Nueva reserva", icon: "reserva" }
};

function symbolFor(notice: BookingNotice) {
  if (notice.kind === "feedback") return { ...symbols.feedback, title: notice.event || symbols.feedback.title };
  if (notice.kind === "inquiry") return symbols.inquiry;
  switch (notice.bookingMode) {
    case "AIRPORT": return symbols.airport;
    case "SEATED": return symbols.bus;
    case "CHAPELCO": return symbols.chapelco;
    default: return symbols.reservation;
  }
}

function detailHref(notice: BookingNotice) {
  switch (notice.kind) {
    case "feedback": return feedbackTicketPath(notice.ticketId);
    case "reservation": return `/admin/reservas/${encodeURIComponent(notice.code)}`;
    case "inquiry": return `/admin/consultas/${encodeURIComponent(notice.id)}`;
  }
}

function noticeTitle(notice: BookingNotice) {
  return notice.kind === "feedback" ? notice.title : notice.name;
}

function noticePreview(notice: BookingNotice) {
  switch (notice.kind) {
    case "feedback": return `Creado por ${notice.name}`;
    case "reservation": return notice.route || notice.shortCode;
    case "inquiry": return notice.message;
  }
}

function openLabel(notice: BookingNotice) {
  switch (notice.kind) {
    case "feedback": return "Ver ticket";
    case "reservation": return "Ver reserva";
    case "inquiry": return "Ver consulta";
  }
}

function ServiceIcon({ notice }: { notice: BookingNotice }) {
  return (
    <span className={styles.appIcon}>
      <Icono nombre={symbolFor(notice).icon} />
    </span>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 20a2.3 2.3 0 0 0 4 0" />
    </svg>
  );
}

export const FeedbackCount = createContext(0);

export function BookingNotifications({ children }: { children: React.ReactNode }) {
  const { enabled, unavailable, toggle, ring } = useBookingChime();
  const dialog = useRef<HTMLDialogElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const announced = useRef("");
  const [feed, setFeed] = useState<BookingNoticeFeed | null>(null);
  const [view, setView] = useState<"pending" | "recent">("pending");
  const [banner, setBanner] = useState<BookingNotice | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const refresh = useCallback(async () => {
    if (document.hidden) return;
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: request.signal });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setFeed(null);
          setBanner(null);
        }
        throw new Error();
      }
      const data: BookingNoticeFeed = await response.json();
      if (request.signal.aborted) return;
      setFeed(data);
      setError("");
      setBanner(current => current && data.pending.some(item => item.id === current.id) ? current : null);
      const newest = data.pending[0];
      if (!newest) return;
      const key = "araucana:avisos:" + data.userId;
      const stamp = newest.createdAt + "/" + newest.id;
      let previous = announced.current;
      try { previous = sessionStorage.getItem(key) ?? previous; } catch { /* Almacenamiento opcional. */ }
      if (stamp <= previous) return;
      announced.current = stamp;
      try { sessionStorage.setItem(key, stamp); } catch { /* Se conserva en memoria. */ }
      if (!dialog.current?.open) setBanner(newest);
      ring();
    } catch {
      if (!request.signal.aborted) setError("No pudimos actualizar los avisos.");
    }
  }, [ring]);

  useEffect(() => {
    if (!feed?.nextReminder) return;
    const delay = Math.max(1000, Date.parse(feed.nextReminder) - Date.now() + 500);
    const timer = window.setTimeout(refresh, delay);
    return () => window.clearTimeout(timer);
  }, [feed, refresh]);

  usePanelAvisos(JSON.stringify({ bandeja: true }), linea => {
    if (linea === "listo" || linea === "cambio") void refresh();
    else if (linea === "error") setError("Reconectando los avisos…");
  });
  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    if (!banner) {
      setHovered(false);
      setFocused(false);
      return;
    }
    if (hovered || focused) return;
    const timer = window.setTimeout(() => setBanner(null), 8000);
    return () => window.clearTimeout(timer);
  }, [banner, hovered, focused]);

  function openInbox() {
    setBanner(null);
    dialog.current?.showModal();
    void refresh();
  }

  async function markRead(noticeId: string) {
    setSaving(noticeId);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ noticeId })
      });
      if (!response.ok) throw new Error();
      await refresh();
    } catch {
      setError("No pudimos marcar el aviso como visto. Volvé a intentarlo.");
    } finally {
      setSaving(null);
    }
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true })
      });
      if (!response.ok) throw new Error();
      await refresh();
    } catch {
      setError("No pudimos marcar los avisos como vistos. Volvé a intentarlo.");
    } finally {
      setMarkingAll(false);
    }
  }

  const items = feed?.[view] ?? [];
  return (
    <>
      <button type="button" className={styles.trigger} aria-haspopup="dialog" onClick={openInbox}>
        <BellIcon /> Notificaciones
        {feed && feed.pendingCount > 0 && <span className={styles.count}>{feed.pendingCount}</span>}
      </button>
      <span role="status" className={styles.srOnly}>
        {banner && `${symbolFor(banner).title}. ${noticeTitle(banner)}`}
      </span>
      {banner && createPortal(
        <aside className={styles.banner} aria-label="Aviso del panel"
          onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
          }}>
          <Link className={styles.preview} href={detailHref(banner)} prefetch={false}
            aria-label={`${openLabel(banner)}: ${noticeTitle(banner)}`}
            onClick={() => setBanner(null)}>
            <ServiceIcon notice={banner} />
            <span className={styles.summary}>
              <strong>{symbolFor(banner).title}</strong>
              <span>{noticeTitle(banner)}</span>
              <small>{noticePreview(banner)}</small>
            </span>
          </Link>
          <button type="button" className={styles.dismiss} aria-label="Descartar aviso" onClick={() => setBanner(null)}>×</button>
        </aside>, document.body
      )}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="booking-notice-title" onClick={event => {
        if (event.target === dialog.current) {
          const bounds = dialog.current.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.current.close();
        }
      }}>
        <header className={styles.header}>
          <h2 id="booking-notice-title">Notificaciones</h2>
          <button type="button" className={styles.close} onClick={() => dialog.current?.close()} aria-label="Cerrar notificaciones">×</button>
        </header>
        <div className={styles.switcher} role="group" aria-label="Mostrar avisos">
          <button type="button" aria-pressed={view === "pending"} onClick={() => setView("pending")}>Pendientes {feed && <b>{feed.pendingCount}</b>}</button>
          <button type="button" aria-pressed={view === "recent"} onClick={() => setView("recent")}>Vistos recientemente</button>
          {view === "pending" && feed && feed.pendingCount > 0 && (
            <button type="button" className={styles.markAll} disabled={markingAll} onClick={markAllRead}>
              {markingAll ? "Marcando…" : "Marcar todo como leído"}
            </button>
          )}
        </div>
        <div className={styles.body}>
          {error && <p role="alert">{error} <button type="button" className={styles.textButton} onClick={refresh}>Reintentar</button></p>}
          {!feed && !error && <p role="status">Cargando avisos…</p>}
          {feed && items.length === 0 && <div className={styles.empty}><BellIcon /><p>{view === "pending" ? "Estás al día" : "Todavía no hay avisos vistos"}</p></div>}
          {items.map(item => (
            <article key={item.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.kind}><ServiceIcon notice={item} />{symbolFor(item).title}</span>
                <time dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))}</time>
              </div>
              <h3>{noticeTitle(item)}</h3>
              {item.kind === "feedback" && <p>{noticePreview(item)}</p>}
              {item.kind === "reservation" && (
                <p>{item.route && <>{item.route}<br /></>}{item.passengers} {item.passengers === 1 ? "pasajero" : "pasajeros"} · {item.shortCode}</p>
              )}
              {item.kind === "inquiry" && (
                <><p className={styles.message}>{item.message}</p><small>{item.email}</small></>
              )}
              <div className={styles.actions}>
                {item.kind === "inquiry"
                  ? <a className={styles.action} href={`mailto:${encodeURIComponent(item.email)}`}>Responder por email <span aria-hidden="true">↗</span></a>
                  : <Link className={styles.action} href={detailHref(item)} onClick={() => dialog.current?.close()}>{openLabel(item)} <span aria-hidden="true">→</span></Link>}
                {view === "pending" && <button className={styles.textButton} type="button" disabled={saving !== null} onClick={() => markRead(item.id)}>{saving === item.id ? "Guardando…" : "Marcar como visto"}</button>}
              </div>
            </article>
          ))}
          {feed && view === "pending" && items.length < feed.pendingCount && <small>Se muestran los {items.length} pendientes más recientes.</small>}
        </div>
        <footer className={styles.sound}>
          <button type="button" className={styles.soundButton} aria-label="Sonido de avisos" aria-pressed={enabled} onClick={toggle}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9h4l5-4v14l-5-4H3z" />
              {enabled ? <path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" /> : <path d="m17 10 4 4m0-4-4 4" />}
            </svg>
            {enabled ? "Silenciar avisos" : "Activar sonido"}
          </button>
          {unavailable && <small role="status">El navegador no pudo activar el audio.</small>}
        </footer>
      </dialog>
      <FeedbackCount.Provider value={feed?.feedbackCount ?? 0}>{children}</FeedbackCount.Provider>
    </>
  );
}
