"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Fragment, useContext, useEffect, useEffectEvent, useRef, useState, useTransition, type ReactNode } from "react";

type Carga = { destino: string; pagina: number; desde: number };
type Estado = { carga: Carga | null; guardar: (carga: Carga) => void };
const Contexto = createContext<Estado | null>(null);

export function ScrollContinuo({ children }: { children: ReactNode }) {
  const [carga, guardar] = useState<Carga | null>(null);
  // Cada solicitud sirve para una sola respuesta del servidor. Si la pantalla
  // se vuelve a renderizar por una edición o un enlace manual, se descarta.
  const [vista, confirmar] = useState({ children, carga });
  if (vista.children !== children) {
    confirmar({ children, carga });
    if (vista.carga === carga && carga) guardar(null);
  }
  return <Contexto.Provider value={{ carga, guardar }}>{children}</Contexto.Provider>;
}

function useCarga(pagina: number) {
  const contexto = useContext(Contexto);
  const ruta = usePathname();
  const query = useSearchParams().toString();
  const url = ruta + (query ? "?" + query : "");
  const carga = contexto?.carga;
  return carga?.destino === url && carga.pagina === pagina ? carga : null;
}

// No se agrega ningún nodo al DOM: también sirve dentro de tbody, ul y grids.
// Una búsqueda, un cambio de orden o un salto manual inician una lista nueva.
export function FilasContinuas({ pagina, children }: { pagina: number; children: ReactNode }) {
  const carga = useCarga(pagina);
  const [estado, guardar] = useState({ pagina, carga, filas: [children] });
  if (estado.pagina !== pagina || estado.carga !== carga || estado.filas.at(-1) !== children) {
    const anexar = carga && estado.pagina + 1 === pagina && estado.carga !== carga;
    guardar({ pagina, carga, filas: anexar ? [...estado.filas, children] : [children] });
  }
  return estado.filas.map((filas, i) =>
    <Fragment key={pagina - estado.filas.length + i + 1}>{filas}</Fragment>);
}

export function useInicioContinuo(pagina: number, desde: number) {
  return useCarga(pagina)?.desde ?? desde;
}

export function RangoContinuo({ pagina, desde, hasta }: { pagina: number; desde: number; hasta: number }) {
  return <>{useInicioContinuo(pagina, desde)}–{hasta}</>;
}

// Desconectar antes de avanzar evita pedir dos veces el mismo lote en un scroll rápido.
// Se vuelve a observar al cambiar el destino, incluso si el listado aún no llena la pantalla.
export function useFinDeLista(destino: string | number | undefined, cargar: () => void) {
  const fin = useRef<HTMLSpanElement>(null);
  const avanzar = useEffectEvent(cargar);
  useEffect(() => {
    const elemento = fin.current;
    if (!destino || !elemento || typeof IntersectionObserver === "undefined") return;
    const navegacion = elemento.closest("nav");
    let temporizador: number | undefined;
    let activo = true;
    function cancelar() {
      window.clearTimeout(temporizador);
    }
    const observer = new IntersectionObserver(([entrada]) => {
      cancelar();
      if (!activo || !entrada.isIntersecting) return;
      // Dar prioridad al enlace manual si el usuario llega al pie para hacer clic.
      temporizador = window.setTimeout(() => {
        if (!activo || !elemento.isConnected) return;
        activo = false;
        observer.disconnect();
        avanzar();
      }, 120);
    }, { rootMargin: "0px 0px 320px 0px" });
    observer.observe(elemento);
    navegacion?.addEventListener("click", cancelar);
    return () => {
      activo = false;
      cancelar();
      observer.disconnect();
      navegacion?.removeEventListener("click", cancelar);
    };
  }, [destino]);
  return fin;
}

export function FinDeLista({ siguiente, pagina, paginas, desde, hasta, total }: {
  siguiente?: string; pagina: number; paginas: number; desde: number; hasta: number; total: number;
}) {
  const contexto = useContext(Contexto);
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const inicio = useInicioContinuo(pagina, desde);
  const fin = useFinDeLista(siguiente, () => {
    if (!siguiente || !contexto || pendiente || !navigator.onLine) return;
    const url = new URL(siguiente, location.href);
    const query = url.searchParams.toString();
    // Los enlaces manuales pueden tener un ancla para volver arriba de la tabla.
    const destino = url.pathname + (query ? "?" + query : "");
    // La carga y la navegación se confirman juntas. Los links manuales no pasan por acá.
    iniciar(() => {
      contexto.guardar({ destino, pagina: pagina + 1, desde: inicio });
      router.replace(destino, { scroll: false });
    });
  });
  return <span ref={fin} className="pagination-status" role="status" aria-atomic="true">
    {siguiente && pendiente ? "Cargando más…" :
      `Mostrando ${inicio}–${hasta} de ${total} · página ${pagina} de ${paginas}`}
  </span>;
}
