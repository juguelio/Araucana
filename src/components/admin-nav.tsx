"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { FeedbackEntry } from "@/app/admin/mejoras/feedback-entry";
import offlineRoutes from "../../public/admin-offline-routes.json";
import { OFFLINE_ADMIN_PATH } from "@/lib/admin-offline/session";
import { feedbackPath } from "@/lib/feedback/tickets";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const OfficeSync = dynamic(() => import("./office-sync"), { ssr: false });

export type AdminNavLink = { href: string; label: string; activeFor?: string[]; externo?: boolean };
export type AdminNavGrupo = { titulo: string | null; enlaces: AdminNavLink[]; pie?: boolean };

/**
 * Enlaces del panel con la sección actual marcada (`aria-current="page"`), en grupos con su título
 * (24-nov). Es un componente cliente porque además de `usePathname` necesita saber si la tira
 * horizontal sigue más allá del borde: en pantallas angostas el menú es una fila deslizable y sin
 * barra visible, y ahí los títulos no se ven (los grupos quedan separados por una línea). Los
 * enlaces, los grupos y los roles los decide `AdminShell`.
 */
export function AdminNav({ grupos, offlineEnabled = false }: { grupos: AdminNavGrupo[]; offlineEnabled?: boolean }) {
  const pathname = usePathname() ?? "";
  const [workerReady, setWorkerReady] = useState(false);
  // Una página con enlace propio (Caja) tiene prioridad sobre su sección (Contabilidad).
  const exacto = grupos.some(g => g.enlaces.some(e => !e.externo && e.href === pathname));
  const actual = (link: AdminNavLink) => {
    if (exacto) return link.href === pathname;
    const prefijos = link.activeFor?.length ? link.activeFor : [link.href];
    return prefijos.some((href) =>
      href === "/" ? false : href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`)
    );
  };

  const scroller = useRef<HTMLDivElement>(null);
  const [bordes, setBordes] = useState({ izquierda: false, derecha: false });

  const medir = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const maximo = el.scrollWidth - el.clientWidth;
    setBordes({
      izquierda: el.scrollLeft > 4,
      derecha: maximo > 4 && el.scrollLeft < maximo - 4,
    });
  }, []);

  useEffect(() => {
    medir();
    const el = scroller.current;
    if (!el) return;
    el.addEventListener("scroll", medir, { passive: true });
    window.addEventListener("resize", medir);
    return () => {
      el.removeEventListener("scroll", medir);
      window.removeEventListener("resize", medir);
    };
  }, [medir]);

  /** Centra el enlace en la tira horizontal y conserva la posición vertical de los enlaces con ancla. */
  useEffect(() => {
    const tira = scroller.current;
    const activo = tira?.querySelector('[aria-current="page"]');
    if (tira && activo && tira.scrollWidth > tira.clientWidth) {
      const enlace = activo.getBoundingClientRect();
      const centro = tira.getBoundingClientRect().left + tira.clientWidth / 2;
      tira.scrollBy({ left: enlace.left + enlace.width / 2 - centro });
    }
    medir();
  }, [pathname, medir]);

  const desplazar = (direccion: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: direccion * Math.round(el.clientWidth * 0.7), behavior: "smooth" });
  };

  return (
    <div className="admin-nav-row" data-local-ready={workerReady || undefined} data-izquierda={bordes.izquierda} data-derecha={bordes.derecha}>
      {offlineEnabled && <OfficeSync onReady={setWorkerReady} />}
      <div className="admin-nav-scroller" ref={scroller}>
        <nav aria-label="Administración">
          {grupos.map((grupo, indice) => (
            <div
              className="admin-nav-grupo"
              key={grupo.titulo ?? `grupo-${indice}`}
              role="group"
              aria-labelledby={grupo.titulo ? `admin-nav-${indice}` : undefined}
              data-pie={grupo.pie || undefined}
            >
              {grupo.titulo ? (
                <span className="admin-nav-titulo" id={`admin-nav-${indice}`}>{grupo.titulo}</span>
              ) : null}
              {grupo.enlaces.map((link) =>
                link.href === feedbackPath ? (
                  <FeedbackEntry key={`${link.href}:${pathname}`} label={link.label} active={actual(link)} />
                ) : link.externo ? (
                  <a href={link.href} key={link.href} target="_blank" rel="noopener" className="admin-nav-externo">
                    {link.label} <span aria-hidden="true">↗</span>
                    <span className="sr-only"> (se abre en otra pestaña)</span>
                  </a>
                ) : workerReady && (link.href === OFFLINE_ADMIN_PATH || Object.hasOwn(offlineRoutes, link.href)) ? (
                  <a href={link.href} key={link.href} aria-current={actual(link) ? "page" : undefined}>{link.label}</a>
                ) : (
                  <Link href={link.href} key={link.href} aria-current={actual(link) ? "page" : undefined}>
                    {link.label}
                  </Link>
                )
              )}
            </div>
          ))}
        </nav>
      </div>
      {bordes.izquierda ? (
        <button type="button" className="admin-nav-step" data-dir="atras" aria-label="Ver las secciones anteriores" onClick={() => desplazar(-1)}>
          <span aria-hidden="true">‹</span>
        </button>
      ) : null}
      {bordes.derecha ? (
        <button type="button" className="admin-nav-step" data-dir="adelante" aria-label="Ver más secciones" onClick={() => desplazar(1)}>
          <span aria-hidden="true">›</span>
        </button>
      ) : null}
    </div>
  );
}
