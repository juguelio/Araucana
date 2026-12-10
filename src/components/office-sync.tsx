"use client";

import { useEffect } from "react";
import { useOfflineAdmin } from "@/app/admin/operacion-local/use-offline-admin";
import offlineRoutes from "../../public/admin-offline-routes.json";
import { OFFLINE_ADMIN_PATH } from "@/lib/admin-offline/session";

export default function OfficeSync({ onReady }: { onReady: (ready: boolean) => void }) {
  const { ready, snapshot, operations } = useOfflineAdmin();
  const prepared = ready && Boolean(snapshot);
  useEffect(() => {
    const serviceWorker = navigator.serviceWorker;
    const update = () => onReady(prepared && Boolean(serviceWorker?.controller));
    update();
    serviceWorker?.addEventListener("controllerchange", update);

    function openFromCopy(event: MouseEvent) {
      if (!prepared || navigator.onLine || !serviceWorker?.controller || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || !Object.hasOwn(offlineRoutes, url.pathname.replace(/\/$/, ""))) return;
      event.preventDefault();
      location.assign(url);
    }
    document.addEventListener("click", openFromCopy, true);
    return () => {
      serviceWorker?.removeEventListener("controllerchange", update);
      document.removeEventListener("click", openFromCopy, true);
    };
  }, [onReady, prepared]);

  const needsReview = operations.some(row => row.state === "review" || row.attachment?.error ||
    row.result?.records?.some(record => record.review));
  return needsReview ? <a className="ghost-button" href={`${OFFLINE_ADMIN_PATH}#sincronizacion`}>Cambios para revisar</a> : null;
}
