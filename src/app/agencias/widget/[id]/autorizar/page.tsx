import { notFound } from "next/navigation";
import { getAppUserFromToken } from "@/lib/auth/service";
import { isGoogleLoginConfigured } from "@/lib/auth/google";
import { prisma } from "@/lib/db/prisma";
import { LoginForm } from "@/app/login/login-form";
import { AuthorizeWidget } from "./authorize";
import styles from "../widget.module.css";

export default async function AuthorizePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [agency, user] = await Promise.all([
    prisma.agencyIntegration.findUnique({ where: { id }, select: { agencyName: true } }), getAppUserFromToken()
  ]);
  if (!agency) notFound();
  const membership = user?.isActive && await prisma.agencyWidgetMember.findUnique({
    where: { integrationId_userId: { integrationId: id, userId: user.id } }, select: { id: true }
  });
  return <main className={styles.panel}>
    <header><p className="eyebrow">La Araucana</p><h1>Acceso a {agency.agencyName}</h1></header>
    {!user ? <LoginForm googleLoginEnabled={isGoogleLoginConfigured()} widgetId={id} /> : membership ? <>
      <p>Con tu cuenta <strong>{user.email}</strong> podés crear viajes y gestionar pasajeros de {agency.agencyName}.</p>
      <AuthorizeWidget id={id} />
    </> : <p role="alert">Tu cuenta {user.email} necesita autorización de Administración para usar el widget de esta agencia.</p>}
  </main>;
}
