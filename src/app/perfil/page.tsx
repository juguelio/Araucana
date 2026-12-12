import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/app/admin/logout-button";
import { AccountAvatar } from "@/components/account-avatar";
import { AdminShell } from "@/components/admin-shell";
import { getProfilePhotoVersion } from "@/lib/auth/profile-photo";
import { getDefaultPathForRole, isAccountingRole, isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { EMPLOYEE_REPORT_PATH } from "@/lib/admin/employee-calendar";
import { PasswordForm, ProfileForm, ProfilePhotoForm } from "./profile-forms";
import "./profile.css";

export const metadata: Metadata = {
  title: "Mi perfil | La Araucana",
  robots: { index: false, follow: false }
};

export default async function ProfilePage() {
  const user = await getAppUserFromToken();
  if (!user) redirect("/login");

  const [account, photoVersion] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true, googleSub: true, employee: { select: { id: true } } }
    }),
    getProfilePhotoVersion(user.id)
  ]);
  if (!account) redirect("/login");

  const panelPath = user.isActive ? getDefaultPathForRole(user.role) : "/acceso-pendiente";
  const showAdminPanel = user.isActive && (isOfficeRole(user.role) || isAccountingRole(user.role));
  const name = user.name?.trim() || user.email;
  const logout = <LogoutButton label="Cerrar sesión" />;
  const content = (
    <div className="profile-content">
      <div className="profile-forms">
        <div className="profile-details">
          <ProfilePhotoForm hasPhoto={Boolean(photoVersion)} avatar={<AccountAvatar name={name} photoVersion={photoVersion} size={64} />} />
          <ProfileForm name={user.name ?? ""} email={user.email} />
        </div>
        {account.passwordHash ? (
          <PasswordForm />
        ) : (
          <section className="form-panel">
            <h2>Contraseña</h2>
            <p className="muted">
              {account.googleSub
                ? "Ingresás con Google. Podés gestionar tu contraseña desde tu cuenta de Google."
                : "Tu cuenta todavía no tiene una contraseña de Araucana."}
            </p>
          </section>
        )}
      </div>
      <div className="profile-actions">
        <Link className="ghost-button" href="/mis-viajes">Mis viajes y boletos</Link>
        {user.isActive && account.employee && <Link className="ghost-button" href={EMPLOYEE_REPORT_PATH}>Mis jornadas</Link>}
        {panelPath !== "/" ? (
          <Link className="button" href={panelPath}>{user.isActive ? "Ir al panel" : "Ver estado de acceso"}</Link>
        ) : null}
        {!showAdminPanel && logout}
      </div>
    </div>
  );

  if (showAdminPanel) {
    return (
      <AdminShell title="Mi perfil" eyebrow="Cuenta" role={user.role} profileActive action={<div>{logout}</div>}>
        {content}
      </AdminShell>
    );
  }

  return (
    <main className="page-shell section profile-page">
      <h1 className="section-title">Mi perfil</h1>
      {content}
    </main>
  );
}
