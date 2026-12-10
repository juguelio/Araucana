import type { OfflineOperation, OfflineResult } from "./contracts";
import { OFFLINE_ADMIN_COOKIE } from "./session";
import type { OfflineSnapshot } from "./snapshot";

export type DeviceOperation = {
  operation: OfflineOperation;
  state: "pending" | "review" | "synced" | "resolved";
  result?: OfflineResult;
  error?: string;
  attachment?: { file: File; prepared: boolean; error?: string };
  attachmentUploaded?: boolean;
  reflectedInSnapshot?: boolean;
};

const database = "araucana-operacion-local";
const snapshots = "snapshots";
const operations = "operations";
let opened: Promise<IDBDatabase> | undefined;

function openDatabase() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(snapshots, { keyPath: "actor.id" });
      db.createObjectStore(operations, { keyPath: "operation.id" }).createIndex("actor", "operation.actorId");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        opened = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      opened = undefined;
      reject(request.error);
    };
  });
  return opened;
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("No se escribió en el equipo."));
    transaction.onerror = () => reject(transaction.error);
  });
}

export function deviceActor() {
  const cookie = document.cookie.split("; ").find(item => item.startsWith(`${OFFLINE_ADMIN_COOKIE}=`));
  return cookie?.slice(OFFLINE_ADMIN_COOKIE.length + 1) || null;
}

export async function readDevice(actor: string) {
  const db = await openDatabase();
  const tx = db.transaction([snapshots, operations], "readonly");
  const [snapshot, queue] = await Promise.all([
    result<OfflineSnapshot | undefined>(tx.objectStore(snapshots).get(actor)),
    result<DeviceOperation[]>(tx.objectStore(operations).index("actor").getAll(actor))
  ]);
  return {
    snapshot: snapshot && Date.parse(snapshot.expiresAt) > Date.now() ? snapshot : undefined,
    queue: queue.sort((a, b) => a.operation.occurredAt.localeCompare(b.operation.occurredAt))
  };
}

export async function rememberSnapshot(snapshot: OfflineSnapshot, reflected: readonly string[] = []) {
  const db = await openDatabase();
  const tx = db.transaction([snapshots, operations], "readwrite");
  const done = committed(tx);
  const target = tx.objectStore(snapshots);
  const read = target.get(snapshot.actor.id);
  read.onsuccess = () => {
    const cached = read.result as OfflineSnapshot | undefined;
    if (!cached || cached.savedAt <= snapshot.savedAt) target.put(snapshot);
    const queue = tx.objectStore(operations);
    for (const id of reflected) {
      const operation = queue.get(id);
      operation.onsuccess = () => {
        const row = operation.result as DeviceOperation | undefined;
        if (row?.state === "synced" && row.operation.actorId === snapshot.actor.id) {
          queue.put({ ...row, reflectedInSnapshot: true });
        }
      };
    }
  };
  await done;
}

export async function enqueue(operation: OfflineOperation, file?: File) {
  if (deviceActor() !== operation.actorId) throw new Error("Cambió la cuenta del equipo. Volvé a abrir el panel.");
  const db = await openDatabase();
  const transaction = db.transaction(operations, "readwrite", { durability: "strict" });
  const done = committed(transaction);
  transaction.objectStore(operations).add({ operation, state: "pending",
    ...(file && { attachment: { file, prepared: false } }) } satisfies DeviceOperation);
  await done;
}

export async function updateDeviceOperation(row: DeviceOperation) {
  const db = await openDatabase();
  const transaction = db.transaction(operations, "readwrite", { durability: "strict" });
  const done = committed(transaction);
  const table = transaction.objectStore(operations);
  const request = table.get(row.operation.id);
  request.onsuccess = () => {
    const previous = request.result as DeviceOperation | undefined;
    if (!previous || previous.operation.actorId !== row.operation.actorId) return;
    if (previous.state === "synced" && row.state !== "synced") return;
    if (previous.state === "resolved" && row.state !== "synced") return;
    table.put({
      ...row,
      ...(previous.reflectedInSnapshot && { reflectedInSnapshot: true }),
      ...(previous.attachmentUploaded && { attachment: undefined, attachmentUploaded: true })
    });
  };
  await done;
}
