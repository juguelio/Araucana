import { redirect } from "next/navigation";
import { isGoogleLoginConfigured } from "@/lib/auth/google";
import { getDefaultPathForRole } from "@/lib/auth/roles";
import { getAppUserFromToken } from "@/lib/auth/service";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const user = await getAppUserFromToken();
  if (user) {
    redirect(user.isActive ? getDefaultPathForRole(user.role) : "/acceso-pendiente");
  }
  return (
    <main className="page-shell section">
      <div className="split">
        <div>
          <h1 className="section-title">Entrar a La Araucana</h1>
          <p className="lead">Consultá tus reservas y boletos con el correo que usaste al reservar. Si sos del equipo, ingresá con tu cuenta de trabajo para abrir tu panel.</p>
        </div>
        <div>
          <LoginForm googleLoginEnabled={isGoogleLoginConfigured()} />
          <p><a href="/mis-viajes">Ayuda para consultar mis viajes</a></p>
        </div>
      </div>
    </main>
  );
}
