import type { Metadata } from "next";
import { OfflineAdmin } from "./offline-admin";
import "./operacion-local.css";

export const metadata: Metadata = { title: "Administración · Araucana", robots: { index: false, follow: false } };

export default function OfflineAdminPage() {
  return <OfflineAdmin />;
}
