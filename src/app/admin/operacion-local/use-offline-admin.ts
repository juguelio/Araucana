"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { freshOperation, offlineOperation, type OfflineCommand, type OfflineResult } from "@/lib/admin-offline/contracts";
import { deviceActor, enqueue, readDevice, rememberSnapshot, updateDeviceOperation, type DeviceOperation } from "@/lib/admin-offline/device";
import { prepareReceiptFile, ReceiptPreparationError } from "@/lib/payments/receipt-client";
import { validateReceiptFile } from "@/lib/payments/receipt-validation";
import { OFFLINE_ADMIN_SCOPE } from "@/lib/admin-offline/session";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";

const endpoint = "/api/v1/admin/offline";
const localError = "No se pudo guardar en este equipo. Revisá el espacio del navegador antes de volver a cargar.";

type State = { snapshot?: OfflineSnapshot; queue: DeviceOperation[] };

export function useOfflineAdmin() {
  const [data, setData] = useState<State>({ queue: [] });
  const [ready, setReady] = useState(false);
  const [network, setNetwork] = useState<"checking" | "online" | "local" | "signed-out">("checking");
  const [error, setError] = useState("");
  const channel = useRef<BroadcastChannel | undefined>(undefined);
  const busy = useRef(false);
  const running = useRef(false);
  const retry = useRef<number | undefined>(undefined);
  const retryDelay = useRef(1_500);
  const moreWork = useRef(false);

  const loadLocal = useCallback(async () => {
    const actor = deviceActor();
    const cached = actor ? await readDevice(actor) : { queue: [] };
    if (deviceActor() === actor) setData(cached);
  }, []);

  const sync = useCallback(async (force = false): Promise<void> => {
    if (!running.current) return;
    if (busy.current) {
      moreWork.current ||= force;
      return;
    }
    busy.current = true;
    window.clearTimeout(retry.current);
    const send = async () => {
      const actor = deviceActor();
      const cached = actor ? await readDevice(actor) : undefined;
      const pending = cached?.queue.filter(item => item.state === "pending") ?? [];
      const reflected = cached?.queue.filter(item => item.state === "synced" && !item.reflectedInSnapshot)
        .map(item => item.operation.id) ?? [];
      let contactedServer = false;
      let sessionLost = false;
      if (pending.length && actor) {
        // Una operación espera a su reserva. Un conflicto en una salida no paraliza Caja ni las
        // otras reservas, y el servidor es quien decide si el registro original ya existe.
        for (const row of pending) {
          if (deviceActor() !== actor) break;
          const response = await fetch(`${endpoint}/operations`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row.operation),
            signal: AbortSignal.timeout(18_000)
          });
          if (response.status === 401) {
            sessionLost = true;
            break;
          }
          const body = await response.json() as OfflineResult & { error?: string };
          contactedServer ||= response.ok;
          if (response.ok) {
            await updateDeviceOperation({ ...row, state: "synced", result: body });
            reflected.push(row.operation.id);
          } else if ([403, 409, 422].includes(response.status)) {
            await updateDeviceOperation({ ...row, state: "review", error: body.error ?? "Revisá la operación." });
          } else {
            throw new Error("El servidor todavía no respondió al guardar.");
          }
          channel.current?.postMessage("changed");
          await loadLocal();
        }
      }
      const uploads = actor && !sessionLost ? (await readDevice(actor)).queue.filter(item =>
        item.state === "synced" && item.attachment && !item.attachment.error) : [];
      for (const row of uploads) {
        const attachment = row.attachment!;
        if (!actor || deviceActor() !== actor) break;
        let file: File;
        try {
          file = attachment.prepared ? attachment.file : await prepareReceiptFile(attachment.file);
        } catch (error) {
          if (!(error instanceof ReceiptPreparationError)) throw error;
          await updateDeviceOperation({ ...row, attachment: { ...attachment, error: error.message } });
          continue;
        }
        if (!attachment.prepared) await updateDeviceOperation({ ...row, attachment: { file, prepared: true } });
        const form = new FormData();
        form.set("id", row.operation.id);
        form.set("receipt", file);
        const response = await fetch(`${endpoint}/attachments`, {
          method: "POST", body: form, signal: AbortSignal.timeout(24_000)
        });
        if (response.ok) {
          await updateDeviceOperation({ ...row, attachment: undefined, attachmentUploaded: true });
        } else if ([403, 409, 413, 422].includes(response.status)) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          await updateDeviceOperation({ ...row, attachment: { file, prepared: true, error: body.error ?? "Revisá el comprobante." } });
        } else {
          throw new Error("El comprobante queda guardado para reintentar.");
        }
        channel.current?.postMessage("changed");
        await loadLocal();
      }
      if (!cached?.snapshot || reflected.length || force || sessionLost ||
          Date.now() - Date.parse(cached.snapshot.savedAt) > 120_000) {
        const response = await fetch(`${endpoint}/snapshot`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
        if (response.status === 401 || response.status === 403) {
          await loadLocal();
          setNetwork("signed-out");
          return;
        }
        if (!response.ok) throw new Error("No se pudo refrescar la copia.");
        const snapshot = await response.json() as OfflineSnapshot;
        if (deviceActor() === snapshot.actor.id) {
          await rememberSnapshot(snapshot, reflected);
          channel.current?.postMessage("changed");
        }
        contactedServer = true;
        await loadLocal();
      }
      if (contactedServer) {
        navigator.serviceWorker?.controller?.postMessage("prepare");
        setNetwork("online");
      } else if (!navigator.onLine) {
        setNetwork("local");
      }
    };
    let failed = false;
    try {
      await loadLocal();
      if (navigator.locks) {
        await navigator.locks.request("araucana-office-sync", { ifAvailable: true }, lock => lock ? send() : undefined);
      } else {
        await send();
      }
      retryDelay.current = 1_500;
    } catch {
      failed = true;
      setNetwork("local");
      if (navigator.onLine && running.current) {
        retry.current = window.setTimeout(() => void sync(true), retryDelay.current);
        retryDelay.current = Math.min(retryDelay.current * 2, 15_000);
      }
    } finally {
      busy.current = false;
      if (moreWork.current) {
        moreWork.current = false;
        if (!failed) void sync(true);
      }
    }
  }, [loadLocal]);

  const queue = useCallback(async (command: OfflineCommand, attachment?: File) => {
    const actor = deviceActor();
    if (!actor || actor !== data.snapshot?.actor.id || Date.parse(data.snapshot.expiresAt) <= Date.now()) {
      throw new Error("Prepará de nuevo el panel con tu cuenta para guardar en este equipo.");
    }
    const operation = freshOperation(actor, command);
    const checked = offlineOperation.safeParse(operation);
    if (!checked.success) throw new Error(checked.error.issues[0]?.message || "Revisá los datos antes de guardar.");
    if (attachment) {
      const invalid = validateReceiptFile(attachment);
      if (invalid) throw new Error(invalid);
    }
    try {
      await enqueue(operation, attachment);
    } catch {
      throw new Error(localError);
    }
    channel.current?.postMessage("changed");
    await loadLocal();
    void sync(true);
    return operation.id;
  }, [data.snapshot, loadLocal, sync]);

  useEffect(() => {
    let mounted = true;
    running.current = true;
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/admin-offline-sw.js", { scope: OFFLINE_ADMIN_SCOPE, updateViaCache: "none" })
        .then(async registration => {
          if (!registration.active) await navigator.serviceWorker.ready;
          if (!mounted) return;
          setReady(true);
          void navigator.storage?.persist?.().catch(() => false);
        })
        .catch(() => { if (mounted) setError("El navegador todavía no pudo preparar la apertura sin internet."); });
    } else {
      setError("Este navegador no permite preparar la apertura sin internet.");
    }
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("araucana-operacion-local");
      channel.current.onmessage = () => { void loadLocal().catch(() => setError(localError)); };
    }
    const reconnect = () => { void sync(true); };
    const goOffline = () => setNetwork("local");
    const revisit = () => { if (document.visibilityState === "visible") void sync(); };
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", goOffline);
    window.addEventListener("focus", revisit);
    document.addEventListener("visibilitychange", revisit);
    const timer = window.setInterval(() => void sync(), 15_000);
    void sync();
    return () => {
      mounted = false;
      running.current = false;
      window.clearTimeout(retry.current);
      channel.current?.close();
      channel.current = undefined;
      window.clearInterval(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("focus", revisit);
      document.removeEventListener("visibilitychange", revisit);
    };
  }, [loadLocal, sync]);

  async function changeReview(row: DeviceOperation, state: "pending" | "resolved") {
    if (deviceActor() !== row.operation.actorId) return;
    await updateDeviceOperation({ ...row, state, error: undefined });
    await loadLocal();
    channel.current?.postMessage("changed");
    if (state === "pending") void sync(true);
  }

  async function retryAttachment(row: DeviceOperation) {
    if (deviceActor() !== row.operation.actorId || !row.attachment) return;
    await updateDeviceOperation({ ...row, attachment: { ...row.attachment, error: undefined } });
    await loadLocal();
    void sync();
  }

  return { snapshot: data.snapshot, operations: data.queue, ready, error, network, queue, sync, changeReview, retryAttachment };
}
